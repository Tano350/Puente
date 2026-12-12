import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { direccionDeLaBase, emisorDePases, llavePublica } from './entorno.ts'

// El pase con que Claude o ChatGPT entran: un JWT de Supabase entregado por su servidor OAuth cuando la persona tocó
// «Permitir» en /conectar. Trae client_id (la app conectada); los pases de la app no lo traen, y aquí no sirven: así
// nadie entra al MCP con poderes de administrar (en la base, administro() también los niega con client_id).
export type Pase = {
  token: string
  // auth.uid() de la persona (personas.usuario)
  usuario: string
  // La app conectada (client_id del servidor OAuth)
  app: string
  // Segundos desde 1970 en que vence
  vence?: number
}

let verificador: SupabaseClient | undefined

function cliente(): SupabaseClient {
  verificador ??= createClient(direccionDeLaBase(), llavePublica(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return verificador
}

// Revisa la firma (con las llaves públicas de la base) y que el pase sea de una app conectada a esta base.
// null si no sirve: vencido, falso, de otra base o de la app.
export async function revisarPase(token: string): Promise<Pase | null> {
  try {
    const { data, error } = await cliente().auth.getClaims(token)
    if (error || !data) return null
    const revision = revisarClaims(token, data.claims as Record<string, unknown>)
    // Firmado por la base pero con otra forma: se anota por qué (sin datos de la persona), para ver en Vercel si el
    // servidor OAuth de Supabase cambió sus pases
    if ('motivo' in revision) console.warn(`Pase rechazado: ${revision.motivo}`)
    return 'pase' in revision ? revision.pase : null
  } catch {
    return null
  }
}

// Lo que se exige a un pase ya firmado: aparte, para probarlo sin firmas
export function revisarClaims(token: string, claims: Record<string, unknown>, emisor = emisorDePases()): { pase: Pase } | { motivo: string } {
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
  if (claims.iss !== emisor) return { motivo: `emisor ${JSON.stringify(claims.iss)}` }
  if (!aud.includes('authenticated')) return { motivo: `audiencia ${JSON.stringify(claims.aud)}` }
  if (claims.role !== 'authenticated') return { motivo: `rol ${JSON.stringify(claims.role)}` }
  if (typeof claims.sub !== 'string' || !claims.sub) return { motivo: 'sin sub' }
  if (typeof claims.client_id !== 'string' || !claims.client_id) return { motivo: 'sin client_id (es un pase de la app)' }
  if (typeof claims.exp === 'number' && claims.exp * 1000 <= Date.now()) return { motivo: 'vencido' }
  return { pase: { token, usuario: claims.sub, app: claims.client_id, vence: typeof claims.exp === 'number' ? claims.exp : undefined } }
}

export function paseDe(token: string, claims: Record<string, unknown>, emisor = emisorDePases()): Pase | null {
  const revision = revisarClaims(token, claims, emisor)
  return 'pase' in revision ? revision.pase : null
}
