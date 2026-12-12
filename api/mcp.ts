import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { crearBase, crearContexto, type Contexto } from './_puente/contexto.ts'
import { emisorDePases } from './_puente/entorno.ts'
import { revisarPase, type Pase } from './_puente/pase.ts'
import { crearServidor } from './_puente/servidor.ts'

// El servidor MCP de Puente, en /mcp: Claude y ChatGPT se conectan aquí como la persona que tocó «Permitir» en
// /conectar. vercel.json manda /mcp y /.well-known/oauth-protected-resource… a esta función.
// Sin estado: cada pedido trae su pase, arma su servidor con las herramientas y responde en JSON (sin SSE).
// Sin pase (o con uno vencido) responde 401 con la dirección de los metadatos, y el cliente parte la conexión
// con el servidor OAuth de Supabase (RFC 9728).

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version',
}

export type Dependencias = {
  revisarPase: (token: string) => Promise<Pase | null>
  contexto: (pase: Pase) => Contexto
  emisor: () => string
}

function json(cuerpo: unknown, status: number, encabezados: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json', ...CORS, ...encabezados } })
}

function conCors(respuesta: Response): Response {
  const encabezados = new Headers(respuesta.headers)
  for (const [clave, valor] of Object.entries(CORS)) encabezados.set(clave, valor)
  return new Response(respuesta.body, { status: respuesta.status, statusText: respuesta.statusText, headers: encabezados })
}

export function esMetadatos(url: URL): boolean {
  return url.pathname.startsWith('/.well-known/oauth-protected-resource') || url.searchParams.get('que') === 'metadatos'
}

// RFC 9728: dónde está el servidor OAuth que entrega los pases para /mcp
export function metadatos(origen: string, emisor: string) {
  return {
    resource: `${origen}/mcp`,
    authorization_servers: [emisor],
    bearer_methods_supported: ['header'],
    resource_name: 'Puente',
    resource_documentation: `${origen}/acerca`,
  }
}

// 401: el cliente lee resource_metadata y parte (o renueva) la conexión. El encabezado va en ASCII (RFC 6750).
function sinPase(origen: string, vencido = false): Response {
  const datos = [`resource_metadata="${origen}/.well-known/oauth-protected-resource/mcp"`]
  if (vencido) datos.unshift('error="invalid_token"', 'error_description="The access token expired or is not valid for Puente"')
  return json(
    { error: vencido ? 'invalid_token' : 'unauthorized', error_description: vencido ? 'El pase venció o no es de Puente.' : 'Conecta Puente desde Claude o ChatGPT.' },
    401,
    { 'WWW-Authenticate': `Bearer ${datos.join(', ')}` },
  )
}

function metodoNoPermitido(permitido: string): Response {
  return json({ jsonrpc: '2.0', error: { code: -32000, message: 'Método no permitido' }, id: null }, 405, { Allow: permitido })
}

export function crearManejador(deps: Dependencias) {
  return async function manejar(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const origen = url.origin
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
    if (esMetadatos(url)) {
      if (request.method !== 'GET') return metodoNoPermitido('GET')
      return json(metadatos(origen, deps.emisor()), 200, { 'Cache-Control': 'public, max-age=3600' })
    }
    const token = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get('authorization') ?? '')?.[1]
    if (!token) return sinPase(origen)
    const pase = await deps.revisarPase(token)
    if (!pase) return sinPase(origen, true)
    // Sin estado: no hay stream por GET ni sesiones que cerrar con DELETE
    if (request.method !== 'POST') return metodoNoPermitido('POST')
    try {
      const transporte = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
      const servidor = crearServidor(deps.contexto(pase), origen)
      await servidor.connect(transporte)
      const respuesta = await transporte.handleRequest(request, {
        authInfo: { token: pase.token, clientId: pase.app, scopes: [], expiresAt: pase.vence, extra: { usuario: pase.usuario } },
      })
      return conCors(respuesta)
    } catch (e) {
      console.error('Error en /mcp:', e)
      return json({ jsonrpc: '2.0', error: { code: -32603, message: 'Error interno de Puente' }, id: null }, 500)
    }
  }
}

const manejar = crearManejador({
  revisarPase,
  contexto: (pase) => crearContexto(pase.usuario, crearBase(pase)),
  emisor: emisorDePases,
})

export const GET = manejar
export const POST = manejar
export const DELETE = manejar
export const OPTIONS = manejar
