// node --test api/_puente/mcp.test.ts (está aquí y no junto a mcp.ts: en api/, todo archivo sin _ es una función de Vercel)
// El protocolo de /mcp sin conectarse a nada: metadatos, 401 sin pase o con uno vencido, initialize, la lista de
// herramientas (con sus anotaciones) y una llamada de ida y vuelta.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { baseFalsa, contextoFalso, personaDePrueba } from './falso.ts'
import { paseDe, type Pase } from './pase.ts'
import { HERRAMIENTAS } from '../_herramientas/index.ts'
import { crearManejador } from '../mcp.ts'

const ORIGEN = 'https://puente-2027.vercel.app'
const EMISOR = 'https://ejemplo.supabase.co/auth/v1'
const PASE: Pase = { token: 'bueno', usuario: 'u-yo', app: 'claude', vence: 2_000_000_000 }

function manejador() {
  const { base, llamadas } = baseFalsa((l) => (l.tipo === 'tabla' && l.nombre === 'personas' ? [personaDePrueba()] : []))
  const manejar = crearManejador({
    revisarPase: async (token) => (token === 'bueno' ? PASE : null),
    contexto: () => contextoFalso(base),
    emisor: () => EMISOR,
  })
  return { manejar, llamadas }
}

function pedido(cuerpo: unknown, token: string | null = 'bueno') {
  return new Request(`${ORIGEN}/api/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(cuerpo),
  })
}

// La respuesta como JSON sin tipo: en las pruebas se mira campo por campo
async function leer(r: Response): Promise<any> {
  return r.json()
}

const INICIO = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'prueba', version: '1' } } }

test('los metadatos dicen dónde se pide el pase, en las dos direcciones', async () => {
  const { manejar } = manejador()
  for (const direccion of [`${ORIGEN}/.well-known/oauth-protected-resource/mcp`, `${ORIGEN}/api/mcp?que=metadatos`]) {
    const r = await manejar(new Request(direccion))
    assert.equal(r.status, 200)
    const cuerpo = await leer(r)
    assert.equal(cuerpo.resource, `${ORIGEN}/mcp`)
    assert.deepEqual(cuerpo.authorization_servers, [EMISOR])
  }
})

test('sin pase responde 401 con la dirección de los metadatos', async () => {
  const { manejar } = manejador()
  const r = await manejar(pedido(INICIO, null))
  assert.equal(r.status, 401)
  const encabezado = r.headers.get('www-authenticate') ?? ''
  assert.match(encabezado, /^Bearer /)
  assert.match(encabezado, new RegExp(`resource_metadata="${ORIGEN}/\\.well-known/oauth-protected-resource/mcp"`))
  assert.doesNotMatch(encabezado, /invalid_token/)
  assert.equal(r.headers.get('access-control-expose-headers')?.includes('WWW-Authenticate'), true)
})

test('con un pase que no sirve responde 401 invalid_token, en ASCII', async () => {
  const { manejar } = manejador()
  const r = await manejar(pedido(INICIO, 'malo'))
  assert.equal(r.status, 401)
  const encabezado = r.headers.get('www-authenticate') ?? ''
  assert.match(encabezado, /error="invalid_token"/)
  assert.match(encabezado, /^[\x20-\x7e]+$/)
})

test('GET y DELETE con pase: 405 (no hay stream ni sesiones)', async () => {
  const { manejar } = manejador()
  for (const method of ['GET', 'DELETE']) {
    const r = await manejar(new Request(`${ORIGEN}/api/mcp`, { method, headers: { Authorization: 'Bearer bueno' } }))
    assert.equal(r.status, 405)
  }
})

test('initialize: servidor puente, con instrucciones y sin sesión', async () => {
  const { manejar } = manejador()
  const r = await manejar(pedido(INICIO))
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('mcp-session-id'), null)
  const { result } = await leer(r)
  assert.equal(result.serverInfo.name, 'puente')
  assert.match(result.instructions, /California/)
  assert.ok(result.capabilities.tools)
})

test('tools/list: nombres únicos en snake_case, con título, descripción y anotaciones', async () => {
  const { manejar } = manejador()
  const r = await manejar(pedido({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }))
  const { result } = await leer(r)
  assert.equal(result.tools.length, HERRAMIENTAS.length)
  const nombres = new Set<string>()
  for (const t of result.tools) {
    assert.match(t.name, /^[a-z][a-z0-9_]{2,63}$/, t.name)
    assert.ok(!nombres.has(t.name), `repetida: ${t.name}`)
    nombres.add(t.name)
    assert.ok(t.title && t.description, t.name)
    assert.equal(typeof t.annotations.readOnlyHint, 'boolean', t.name)
    assert.equal(typeof t.annotations.destructiveHint, 'boolean', t.name)
    assert.equal(t.inputSchema.type, 'object', t.name)
    if (t.annotations.readOnlyHint) assert.equal(t.annotations.destructiveHint, false, t.name)
  }
})

test('tools/call: ver_mi_perfil devuelve el perfil, sin correo ni foto', async () => {
  const { manejar } = manejador()
  const r = await manejar(pedido({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ver_mi_perfil', arguments: {} } }))
  const { result } = await leer(r)
  assert.equal(result.isError, undefined)
  const texto: string = result.content[0].text
  const perfil = JSON.parse(texto)
  assert.equal(perfil.nombre, 'Josefa Pérez')
  assert.doesNotMatch(texto, /example\.com|correo|foto/)
})

test('paseDe exige el emisor de la base, el rol y client_id', () => {
  const bueno = { iss: EMISOR, aud: 'authenticated', role: 'authenticated', sub: 'u1', client_id: 'c1', exp: Math.floor(Date.now() / 1000) + 60 }
  assert.deepEqual(paseDe('t', bueno, EMISOR), { token: 't', usuario: 'u1', app: 'c1', vence: bueno.exp })
  assert.equal(paseDe('t', { ...bueno, iss: 'https://otra.supabase.co/auth/v1' }, EMISOR), null)
  assert.equal(paseDe('t', { ...bueno, role: 'anon' }, EMISOR), null)
  assert.equal(paseDe('t', { ...bueno, client_id: undefined }, EMISOR), null, 'los pases de la app no sirven aquí')
  assert.equal(paseDe('t', { ...bueno, exp: Math.floor(Date.now() / 1000) - 1 }, EMISOR), null)
  assert.ok(paseDe('t', { ...bueno, aud: ['authenticated', 'otra'] }, EMISOR))
})
