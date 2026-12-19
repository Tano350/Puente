// node --test api/_puente/mis-calendarios.test.ts
import assert from 'node:assert/strict'
import { createCipheriv, createHmac, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { POST } from '../google-personal.ts'

const secret = 's'.repeat(64)
const request = (signature: string, timestamp: string) => new Request('https://example.invalid/api/google-personal', {
  method: 'POST',
  headers: { 'X-Puente-Personal-Worker': signature, 'X-Puente-Personal-Timestamp': timestamp },
})
const sign = (ts: string) => createHmac('sha256', secret).update(ts + '.puente-google-personal-export').digest('hex')
test('programador opcional y autenticado: rechaza firmas inválidas y antiguas sin leer bases ni tokens', async () => {
  const env = process.env.GOOGLE_PERSONAL_CRON_SECRET
  const client = process.env.GOOGLE_PERSONAL_CLIENT_ID
  const now = Math.floor(Date.now() / 1000)
  const timestamp = String(now)
  try {
    delete process.env.GOOGLE_PERSONAL_CRON_SECRET
    assert.equal((await POST(request(sign(timestamp), timestamp))).status, 404)
    process.env.GOOGLE_PERSONAL_CRON_SECRET = secret
    delete process.env.GOOGLE_PERSONAL_CLIENT_ID
    assert.equal((await POST(request('f'.repeat(64), timestamp))).status, 401)
    const old = String(now - 125)
    assert.equal((await POST(request(sign(old), old))).status, 401)
    assert.equal((await POST(request(sign(timestamp), timestamp))).status, 503) // Firma válida; aún no hay Google.
    assert.equal((await POST(new Request('https://example.invalid/api/google-personal', { method: 'POST' }))).status, 401)
  } finally {
    if (env === undefined) delete process.env.GOOGLE_PERSONAL_CRON_SECRET
    else process.env.GOOGLE_PERSONAL_CRON_SECRET = env
    if (client === undefined) delete process.env.GOOGLE_PERSONAL_CLIENT_ID
    else process.env.GOOGLE_PERSONAL_CLIENT_ID = client
  }
})

// ---------- Quién puede pedir lo suyo, y desconectar ----------
const llave = randomBytes(32)
const PERSONA = '11111111-1111-4111-8111-111111111111'
const LEER = ['calendar.calendarlist.readonly', 'calendar.events.readonly'].map((p) => 'https://www.googleapis.com/auth/' + p)
// Igual que en google-personal.ts: así queda guardado el permiso de cada uno
function cifrado(valor: string) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', llave, iv)
  c.setAAD(Buffer.from('refresh-token:' + PERSONA))
  return Buffer.concat([iv, c.update(valor, 'utf8'), c.final(), c.getAuthTag()]).toString('base64url')
}

// Pide una acción con la base y Google de mentira. Devuelve la respuesta y a qué direcciones se llamó.
async function pedir(accion: string, { ia = false, sin = [], ...datos }: { ia?: boolean; sin?: string[]; write?: boolean; state?: string; code?: string } = {}) {
  const entorno = {
    SUPABASE_URL: 'https://base.example', SUPABASE_PUBLISHABLE_KEY: 'publica', SUPABASE_SERVICE_ROLE_KEY: 'servicio',
    GOOGLE_PERSONAL_CLIENT_ID: 'cliente', GOOGLE_PERSONAL_CLIENT_SECRET: 'secreto',
    GOOGLE_PERSONAL_REDIRECT_URI: 'https://puente.example/api/google-personal', GOOGLE_PERSONAL_ENCRYPTION_KEY: llave.toString('base64'),
  }
  const antes = Object.fromEntries(Object.keys(entorno).map((k) => [k, process.env[k]]))
  const fetchDeVerdad = globalThis.fetch
  const llamadas: { a: string; metodo: string; cuerpo: string }[] = []
  Object.assign(process.env, entorno)
  for (const k of sin) delete process.env[k]
  globalThis.fetch = async (entrada, opciones) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada))
    llamadas.push({ a: url.origin + url.pathname, metodo: opciones?.method ?? 'GET', cuerpo: String(opciones?.body ?? '') })
    if (url.href === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'acceso', refresh_token: 'permiso-nuevo', scope: LEER.join(' ') })
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'usuario-1', aud: 'authenticated', email: 'a@example.com' })
    if (url.pathname === '/rest/v1/rpc/desde_ia') return Response.json(ia)
    if (url.pathname === '/rest/v1/personas') return Response.json([{ id: PERSONA }])
    if (url.pathname === '/rest/v1/google_personal_connections') {
      const fila = { encrypted_refresh_token: cifrado('permiso-de-google'), visible_calendars: ['cal-a'], write_enabled: false, destination: null }
      const uno = new Headers(opciones?.headers).get('Accept')?.includes('object')
      return Response.json(uno ? fila : [fila])
    }
    return new Response('{}', { status: 404 })
  }
  try {
    const respuesta = await POST(new Request('https://puente.example/api/google-personal', {
      method: 'POST', headers: { Authorization: 'Bearer pase' }, body: JSON.stringify({ action: accion, nonce: PERSONA, ...datos }),
    }))
    return { estado: respuesta.status, cuerpo: await respuesta.json() as Record<string, unknown>, llamadas }
  } finally {
    globalThis.fetch = fetchDeVerdad
    for (const [k, v] of Object.entries(antes)) if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
}

test('desde la app, cada uno ve cómo está lo suyo, sin el permiso guardado', async () => {
  const { estado, cuerpo } = await pedir('status')
  assert.equal(estado, 200)
  assert.deepEqual(cuerpo, { configured: true, connected: true, selected: ['cal-a'], writeEnabled: false, destination: null })
})

test('mientras falte alguna llave dice que no está disponible, y no llama a Google ni lee permisos', async () => {
  const llaves = ['GOOGLE_PERSONAL_CLIENT_ID', 'GOOGLE_PERSONAL_CLIENT_SECRET', 'GOOGLE_PERSONAL_REDIRECT_URI', 'GOOGLE_PERSONAL_ENCRYPTION_KEY', 'SUPABASE_SERVICE_ROLE_KEY']
  for (const sin of [llaves, ...llaves.map((k) => [k])]) {
    for (const accion of ['status', 'start', 'sync']) {
      const { estado, cuerpo, llamadas } = await pedir(accion, { sin })
      assert.equal(estado, 200, sin.join())
      assert.deepEqual(cuerpo, { configured: false, connected: false })
      assert.ok(!llamadas.some((l) => l.a.includes('google')), sin.join())
    }
  }
})

test('el pase de Claude o ChatGPT no llega a lo de Google', async () => {
  for (const accion of ['status', 'start', 'list', 'events', 'sync', 'disconnect']) {
    const { estado, cuerpo, llamadas } = await pedir(accion, { ia: true })
    assert.equal(estado, 403, accion)
    assert.deepEqual(cuerpo, { error: 'session' })
    assert.ok(llamadas.every((l) => l.a.startsWith('https://base.example/') && !l.a.includes('google_personal')), accion + ' leyó la conexión o llamó a Google')
  }
})

test('desconectar borra el permiso y no lo revoca en Google, que cortaría también la sincronización del viaje', async () => {
  const { estado, cuerpo, llamadas } = await pedir('disconnect')
  assert.equal(estado, 200)
  assert.deepEqual(cuerpo, { connected: false })
  assert.ok(llamadas.some((l) => l.metodo === 'DELETE' && l.a.endsWith('/google_personal_connections')))
  assert.ok(llamadas.every((l) => l.a.startsWith('https://base.example/')))
})

test('a Google se le pide solo lo que hace falta: leer, y escribir aparte', async () => {
  for (const write of [false, true]) {
    const url = new URL(String((await pedir('start', { write })).cuerpo.url))
    assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
    assert.deepEqual(url.searchParams.get('scope')!.split(' '), [...LEER, ...(write ? ['https://www.googleapis.com/auth/calendar.events.owned'] : [])])
    assert.equal(url.searchParams.has('include_granted_scopes'), false)
  }
})

test('conectar de nuevo guarda el permiso cifrado y no borra los calendarios elegidos', async () => {
  const state = new URL(String((await pedir('start')).cuerpo.url)).searchParams.get('state')!
  const { estado, cuerpo, llamadas } = await pedir('finish', { state, code: 'codigo' })
  assert.equal(estado, 200)
  assert.deepEqual(cuerpo, { connected: true })
  const guardado = llamadas.find((l) => l.metodo === 'POST' && l.a.endsWith('/google_personal_connections'))!
  const fila = JSON.parse(guardado.cuerpo) as Record<string, unknown>
  assert.deepEqual(Object.keys(fila).sort(), ['destination', 'encrypted_refresh_token', 'persona', 'write_enabled'])
  assert.ok(!guardado.cuerpo.includes('permiso-nuevo'), 'el permiso quedó sin cifrar')
  // Un estado cambiado o de otra persona no sirve
  assert.equal((await pedir('finish', { state: state.slice(0, -2) + (state.endsWith('AA') ? 'BB' : 'AA'), code: 'codigo' })).estado, 400)
})
