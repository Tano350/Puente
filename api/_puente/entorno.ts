// La base de Puente: la misma dirección y la misma llave pública que usa la app (las VITE_… de Vercel también llegan
// a las funciones). La llave pública no da permisos: lo que se puede hacer lo decide el pase de cada persona.

function leer(...nombres: string[]): string {
  for (const nombre of nombres) {
    const valor = process.env[nombre]?.trim()
    if (valor) return valor
  }
  throw new Error(`Falta ${nombres.join(' o ')}`)
}

export function direccionDeLaBase(): string {
  return leer('SUPABASE_URL', 'VITE_SUPABASE_URL').replace(/\/+$/, '')
}

export function llavePublica(): string {
  return leer('SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_PUBLISHABLE_KEY')
}

// Quién entrega los pases: el servidor OAuth de Supabase de esta base
export function emisorDePases(): string {
  return `${direccionDeLaBase()}/auth/v1`
}
