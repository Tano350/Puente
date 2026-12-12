// Las apps que se pueden conectar a Puente (/conectar y el servidor MCP en /mcp): Claude y ChatGPT. Se reconocen por
// la dirección a la que vuelven después de «Permitir». Va aparte, sin el navegador, para probarlo con node.

export type App = 'Claude' | 'ChatGPT'

const APPS: Record<string, App> = {
  'claude.ai': 'Claude',
  'claude.com': 'Claude',
  'chatgpt.com': 'ChatGPT',
}

// La app según la dirección a la que vuelve; null si no es Claude ni ChatGPT (o no es https)
export function appDe(direccion: string): App | null {
  try {
    const url = new URL(direccion)
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
    return APPS[url.hostname.toLowerCase()] ?? null
  } catch {
    return null
  }
}
