import { appDe, type App } from './appsConectadas.ts'
import { esErrorDeRed } from './enEspera.ts'
import { modoMaqueta } from './maqueta.ts'
import { supabase } from './supabase.ts'

// «Permitir» (/conectar): Claude o ChatGPT piden entrar a Puente como esta persona. El servidor OAuth de Supabase
// trae a la persona aquí con ?authorization_id=… (su "ruta de autorización"); al tocar Permitir o Cancelar,
// Supabase dice adónde volver (a Claude o ChatGPT, con el permiso o sin él). El servidor MCP está en /mcp.
//
// Solo se conectan Claude y ChatGPT (appsConectadas.ts). Cualquier otra app, o un enlace vencido o ya usado, ve
// «Este enlace no sirve» y no vuelve a ninguna parte.

export type { App }

export type Conexion =
  // Preguntar «¿Conectar Claude a tu cuenta?»
  | { tipo: 'preguntar'; id: string; app: App }
  // Ya la había permitido: Supabase devuelve a la app sin preguntar
  | { tipo: 'volver'; app: App; url: string }
  // Vencido, ya usado o de otra app
  | { tipo: 'noSirve' }

// El id llega en la dirección. Se guarda en esta pestaña para no perderlo si hay que entrar con Google primero.
const PENDIENTE = 'puente.conectar'

export function idDeConexion(buscar: string): string | null {
  const id = new URLSearchParams(buscar).get('authorization_id')
  try {
    if (id) sessionStorage.setItem(PENDIENTE, id)
    return id ?? sessionStorage.getItem(PENDIENTE)
  } catch {
    return id
  }
}

export function olvidarConexion() {
  try {
    sessionStorage.removeItem(PENDIENTE)
  } catch {
    // Sin almacenamiento no había nada guardado
  }
}

// En la maqueta (solo en desarrollo), ?conectar= elige el caso: claude (por defecto), chatgpt, lista (ya permitida),
// otra (otra app) o vencida. Volver no sale de la página: queda anotado en window.puenteVolvioA para las pruebas.
function conexionDeMaqueta(id: string): Conexion {
  const caso = new URLSearchParams(window.location.search).get('conectar') ?? 'claude'
  if (caso === 'chatgpt') return { tipo: 'preguntar', id, app: 'ChatGPT' }
  if (caso === 'lista') return { tipo: 'volver', app: 'Claude', url: 'https://claude.ai/api/mcp/auth_callback?code=maqueta' }
  if (caso === 'otra' || caso === 'vencida') return { tipo: 'noSirve' }
  return { tipo: 'preguntar', id, app: 'Claude' }
}

// Qué pide este enlace. Lanza el error si no hay señal (para reintentar); si Supabase no lo reconoce, no sirve.
export async function revisarConexion(id: string): Promise<Conexion> {
  if (import.meta.env.DEV && modoMaqueta) return conexionDeMaqueta(id)
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id)
  if (error) {
    if (esErrorDeRed(error)) throw error
    return { tipo: 'noSirve' }
  }
  if (!data) return { tipo: 'noSirve' }
  if ('authorization_id' in data) {
    const app = appDe(data.redirect_uri)
    return app ? { tipo: 'preguntar', id: data.authorization_id, app } : { tipo: 'noSirve' }
  }
  const app = appDe(data.redirect_url)
  return app ? { tipo: 'volver', app, url: data.redirect_url } : { tipo: 'noSirve' }
}

// Permitir o Cancelar: devuelve adónde volver (a la misma app que pidió), o null si el enlace dejó de servir mientras
// la persona decidía (venció o ya se usó). Lanza el error si no hay señal, para volver a tocar.
export async function responderConexion(id: string, app: App, permitir: boolean): Promise<string | null> {
  if (import.meta.env.DEV && modoMaqueta) {
    return `https://${app === 'Claude' ? 'claude.ai/api/mcp/auth_callback' : 'chatgpt.com/connector_platform_oauth_redirect'}?${permitir ? 'code=maqueta' : 'error=access_denied'}`
  }
  const { data, error } = permitir
    ? await supabase.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
    : await supabase.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true })
  if (error) {
    if (esErrorDeRed(error)) throw error
    return null
  }
  return appDe(data.redirect_url) === app ? data.redirect_url : null
}

// Vuelve a Claude o ChatGPT. En la maqueta solo lo anota.
export function volverA(url: string) {
  olvidarConexion()
  if (import.meta.env.DEV && modoMaqueta) {
    ;(window as unknown as { puenteVolvioA?: string }).puenteVolvioA = url
    return
  }
  window.location.assign(url)
}
