// Pruebas de una vuelta de index.ts con Deno, la base y Google de mentira. Lo más importante: con la sincronización
// apagada, Puente no lee ni escribe en el calendario de nadie, y nunca se guarda el título de algo privado. Corren con:
// node --test "supabase/functions/calendario/*.test.ts"
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

type Fila = Record<string, unknown>
type Escritura = { sql: string; valores: unknown[] }

// La base de mentira: responde las lecturas de index.ts y anota cada escritura
const base = {
  acceso: '1//permiso' as string | null,
  activa: false,
  calendarios: [] as Fila[],
  eventos: [] as Fila[],
  van: [] as Fila[],
  ocupados: [] as Fila[],
  privados: [] as Fila[],
  escrituras: [] as Escritura[],
}
// La cuenta de Google de mentira: anota cada pedido
const cuenta = {
  lista: [] as Fila[],
  aceptaPermiso: true,
  listaFalla: false,
  eventos: {} as Record<string, Fila[]>, // lo que tiene cada calendario
  patch: {} as Record<string, number>, // el estado con que responde Google al cambiar lo privado de cada evento (si no, 200)
  freeBusy: { estado: 200, busy: [] as Fila[] },
  pedidos: [] as string[],
  cuerpos: [] as unknown[], // lo enviado en cada PATCH
}

function responder(sql: string, valores: unknown[]): Fila[] {
  if (sql.startsWith('select decrypted_secret')) return base.acceso ? [{ decrypted_secret: base.acceso }] : []
  if (sql.startsWith('select google_id, nombre, permiso, persona')) return base.calendarios
  if (sql.startsWith('select google_id, permiso from')) return base.calendarios.map(({ google_id, permiso }) => ({ google_id, permiso }))
  if (sql.startsWith('select activa')) return [{ activa: base.activa }]
  if (sql.startsWith('select id, titulo')) return base.eventos
  if (sql.startsWith('select a.evento')) return base.van
  if (sql.startsWith('select persona, google_id')) return base.calendarios.filter((c) => c.persona)
  if (sql.startsWith('select persona, inicio, fin')) return base.ocupados
  if (sql.startsWith('select calendario, evento, privado')) return base.privados
  if (sql.startsWith('select to_char(min(llega)')) return [{ llega: null, vuelve: null }]
  assert.ok(!sql.startsWith('select'), `lectura inesperada: ${sql}`)
  base.escrituras.push({ sql, valores })
  return []
}

// Lo que arma tx.json: un valor que postgres.js manda como jsonb
class Json {
  json: unknown
  constructor(json: unknown) {
    this.json = json
  }
}

// Como postgres.js 3.4.9 (src/types.js): la base describe el tipo de cada valor por el cast que lo sigue, y postgres.js
// lo convierte con el conversor de ese tipo. Lo que va a jsonb pasa por JSON.stringify (un texto ya convertido llega como
// un texto suelto) y lo que va a timestamptz pasa por Date (pierde los microsegundos): así falló la versión 6 de la
// función. Los valores sin cast no se imitan.
function comoPostgres(partes: readonly string[], valores: unknown[]): unknown[] {
  return valores.map((valor, i) => {
    const cast = /^::(\w+)/.exec(partes[i + 1] ?? '')?.[1]
    if (valor instanceof Json || cast === 'jsonb' || cast === 'json') {
      const texto = JSON.stringify(valor instanceof Json ? valor.json : valor)
      if (partes[i].trimEnd().endsWith('jsonb_to_recordset(') && !Array.isArray(JSON.parse(texto))) {
        throw new Error('cannot call jsonb_to_recordset on a non-array')
      }
      return texto
    }
    if ((cast === 'timestamptz' || cast === 'timestamp' || cast === 'date') && valor !== null) {
      return (valor instanceof Date ? valor : new Date(String(valor))).toISOString()
    }
    return valor
  })
}

function postgresDeMentira() {
  const sql = (partes: unknown, ...valores: unknown[]): unknown =>
    Array.isArray(partes) && 'raw' in partes
      ? Promise.resolve().then(() => responder(partes.join('?').replace(/\s+/g, ' ').trim(), comoPostgres(partes as string[], valores)))
      : { ayudante: partes }
  return Object.assign(sql, {
    begin: async (cuerpo: (tx: typeof sql) => Promise<unknown>) => cuerpo(sql),
    end: async () => {},
    json: (valor: unknown) => new Json(valor),
  })
}

const json = (estado: number, datos: unknown) => new Response(JSON.stringify(datos), { status: estado })
async function googleDeMentira(url: string | URL | Request, opciones: RequestInit = {}): Promise<Response> {
  const u = new URL(String(url))
  const metodo = opciones.method ?? 'GET'
  cuenta.pedidos.push(`${metodo} ${u.pathname}`)
  if (u.hostname === 'oauth2.googleapis.com') return cuenta.aceptaPermiso ? json(200, { access_token: 'ya29.de-prueba' }) : json(400, { error: 'invalid_grant' })
  if (u.pathname.endsWith('/calendarList')) return cuenta.listaFalla ? json(503, { error: { message: 'Backend Error' } }) : json(200, { items: cuenta.lista })
  if (u.pathname.endsWith('/freeBusy')) {
    const { items } = JSON.parse(String(opciones.body)) as { items: { id: string }[] }
    const { estado, busy } = cuenta.freeBusy
    return estado === 200 ? json(200, { calendars: { [items[0].id]: { busy } } }) : json(estado, { error: { code: estado, message: 'Insufficient Permission' } })
  }
  // /calendar/v3/calendars/<calendario>/events/<evento>
  const [calendario, , evento] = u.pathname.replace('/calendar/v3/calendars/', '').split('/').map(decodeURIComponent)
  if (metodo === 'PATCH') {
    cuenta.cuerpos.push(JSON.parse(String(opciones.body)))
    const estado = cuenta.patch[evento] ?? 200
    // Las series responden con su regla de repetición
    const datos = evento.startsWith('serie') ? { id: evento, recurrence: ['RRULE:FREQ=WEEKLY'] } : { id: evento }
    return estado === 200 ? json(200, datos) : json(estado, { error: { code: estado, message: 'No' } })
  }
  if (metodo === 'GET') return json(200, { items: cuenta.eventos[calendario] ?? [] })
  return json(200, { id: 'nueva' })
}

const entorno: Record<string, string> = {
  CALENDARIO_CLAVE: 'clave-de-prueba',
  GOOGLE_CLIENT_ID: 'cliente.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'secreto-del-cliente',
  SUPABASE_DB_URL: 'postgres://base-de-mentira',
}
let manejar: (pedido: Request) => Promise<Response> = async () => assert.fail('index.ts no llamó a Deno.serve')
registerHooks({
  resolve: (especificador, contexto, siguiente) =>
    especificador === 'npm:postgres@3.4.9'
      ? { url: 'data:text/javascript,export default () => globalThis.postgresDeMentira()', format: 'module', shortCircuit: true }
      : siguiente(especificador, contexto),
})
Object.assign(globalThis, {
  postgresDeMentira,
  fetch: googleDeMentira,
  Deno: { serve: (h: typeof manejar) => (manejar = h), env: { get: (nombre: string) => entorno[nombre] } },
})
console.log = () => {}
console.error = () => {}
await import('./index.ts')

async function correr(cuerpo?: unknown) {
  base.escrituras = []
  cuenta.pedidos = []
  cuenta.cuerpos = []
  const respuesta = await manejar(
    new Request('https://ref.supabase.co/functions/v1/calendario', {
      method: 'POST',
      headers: { 'x-puente-clave': 'clave-de-prueba' },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    }),
  )
  return { estado: respuesta.status, cuerpo: await respuesta.json() }
}

function preparar(activa: boolean) {
  Object.assign(base, {
    acceso: '1//permiso',
    activa,
    calendarios: [
      { google_id: 'cal-martina', nombre: 'Martina: The Bridge', permiso: 'writer', persona: 'martina' },
      { google_id: 'cal-viejo', nombre: 'Viejo: The Bridge', permiso: 'reader', persona: null },
    ],
    eventos: [{ id: 'p1', titulo: 'Visita a Google', lugar: null, direccion: null, notas: null, inicio: new Date('2027-01-12T18:00:00Z'), fin: new Date('2027-01-12T19:30:00Z') }],
    van: [{ evento: 'p1', persona: 'martina' }],
    ocupados: [],
    privados: [],
  })
  Object.assign(cuenta, {
    aceptaPermiso: true,
    listaFalla: false,
    eventos: {},
    patch: {},
    freeBusy: { estado: 200, busy: [] },
    lista: [
      { id: 'cal-martina', summary: 'Martina: The Bridge', accessRole: 'writer' },
      { id: 'cal-ignacio', summary: 'Ignacio: The bridge', accessRole: 'reader' },
      { id: 'vicente@example.com', summary: 'vicente@example.com', accessRole: 'owner', primary: true },
    ],
  })
}
const sqlDe = (escrituras: Escritura[]) => escrituras.map((e) => e.sql.split(' ').slice(0, 3).join(' '))
// Las filas que se insertan en ocupados_google (van como JSON)
const insertadas = () =>
  base.escrituras
    .filter((e) => e.sql.startsWith('insert into public.ocupados_google'))
    .flatMap((e) => JSON.parse(e.valores.find((v) => typeof v === 'string' && v.startsWith('[')) as string) as Fila[])
// Algo propio en un calendario: de 9:00 a 10:00 en California el 12 de enero
const propio = (id: string, cambios: Fila = {}): Fila => ({
  id,
  status: 'confirmed',
  summary: 'Clase online',
  start: { dateTime: '2027-01-12T09:00:00-08:00' },
  end: { dateTime: '2027-01-12T10:00:00-08:00' },
  ...cambios,
})
// Cinco tramos de freeBusy cubren DESDE–HASTA (121 días)
const FREEBUSY = Array(5).fill('POST /calendar/v3/freeBusy')

test('Apagada: anota los calendarios del viaje y la cuenta, pero no lee eventos ni escribe en Google ni en ocupados', async () => {
  preparar(false)
  base.privados = [{ calendario: 'cal-martina', evento: 'e1', privado: true, solo_puente: false, pedido: '2026-12-12 10:00:00.123456+00' }]
  assert.deepEqual(await correr(), {
    estado: 200,
    cuerpo: { calendarios: 2, activa: false, crear: 0, actualizar: 0, borrar: 0, ocupados: 0, errores: 0 },
  })
  assert.deepEqual(cuenta.pedidos, ['POST /token', 'GET /calendar/v3/users/me/calendarList'])
  assert.deepEqual(sqlDe(base.escrituras), [
    'insert into public.calendarios', // el de Ignacio, sin dueño
    'update public.calendarios set', // los vistos, vistos ahora
    'delete from public.calendarios', // el viejo, que no apareció y no tiene dueño
    'update public.sincronizacion set',
  ])
  assert.deepEqual(base.escrituras[0].valores, [{ ayudante: [{ google_id: 'cal-ignacio', nombre: 'Ignacio: The bridge', permiso: 'reader' }] }])
  assert.deepEqual(base.escrituras[1].valores, [{ ayudante: ['cal-martina', 'cal-ignacio'] }])
  assert.deepEqual(base.escrituras[2].valores, [{ ayudante: ['cal-viejo'] }])
  // Los errores y el correo de la cuenta conectada (el id del calendario principal)
  assert.deepEqual(base.escrituras[3].valores, [0, 'vicente@example.com'])
  assert.ok(base.escrituras[3].sql.includes('cuenta = coalesce(?, cuenta)'))
})

test('Encendida: además lee los calendarios asignados y escribe las copias', async () => {
  preparar(true)
  assert.deepEqual(await correr(), {
    estado: 200,
    cuerpo: { calendarios: 2, activa: true, crear: 1, actualizar: 0, borrar: 0, ocupados: 0, errores: 0 },
  })
  assert.deepEqual(cuenta.pedidos, [
    'POST /token',
    'GET /calendar/v3/users/me/calendarList',
    'GET /calendar/v3/calendars/cal-martina/events',
    'POST /calendar/v3/calendars/cal-martina/events',
  ])
  assert.ok(!base.escrituras.some((e) => e.sql.includes('ocupados_google')), 'no había ratos ocupados que cambiar')
})

test('Encendida: los de "solo libre u ocupado" se preguntan a freeBusy; no escribe en los "solo para ver"; nada de eso es error', async () => {
  preparar(true)
  base.calendarios = [
    { google_id: 'cal-martina', nombre: 'Martina: The Bridge', permiso: 'writer', persona: 'martina' },
    { google_id: 'cal-beto', nombre: 'Beto: The Bridge', permiso: 'reader', persona: 'beto' },
    { google_id: 'cal-ceci', nombre: 'Ceci: The Bridge', permiso: 'freeBusyReader', persona: 'ceci' },
  ]
  base.van = ['martina', 'beto', 'ceci'].map((persona) => ({ evento: 'p1', persona }))
  cuenta.lista = base.calendarios.map((c) => ({ id: c.google_id, summary: c.nombre, accessRole: c.permiso }))
  assert.deepEqual(await correr(), {
    estado: 200,
    cuerpo: { calendarios: 3, activa: true, crear: 1, actualizar: 0, borrar: 0, ocupados: 0, errores: 0 },
  })
  assert.deepEqual(cuenta.pedidos, [
    'POST /token',
    'GET /calendar/v3/users/me/calendarList',
    'GET /calendar/v3/calendars/cal-martina/events',
    'GET /calendar/v3/calendars/cal-beto/events',
    ...FREEBUSY,
    'POST /calendar/v3/calendars/cal-martina/events',
  ])
  // Sin cuenta principal en la lista, queda la de antes
  assert.deepEqual(base.escrituras.at(-1)?.valores, [0, null])
})

test('freeBusy: guarda bloques sin evento, sin título y como privados; si Google no deja (403), se salta sin error', async () => {
  preparar(true)
  base.calendarios = [{ google_id: 'cal-ceci', nombre: 'Ceci: The Bridge', permiso: 'freeBusyReader', persona: 'ceci' }]
  cuenta.lista = [{ id: 'cal-ceci', summary: 'Ceci: The Bridge', accessRole: 'freeBusyReader' }]
  cuenta.freeBusy = { estado: 200, busy: [{ start: '2027-01-12T17:00:00Z', end: '2027-01-12T18:00:00Z' }] }
  assert.deepEqual((await correr()).cuerpo, { calendarios: 1, activa: true, crear: 0, actualizar: 0, borrar: 0, ocupados: 1, errores: 0 })
  assert.deepEqual(insertadas(), [{ inicio: '2027-01-12T17:00:00Z', fin: '2027-01-12T18:00:00Z', evento: null, serie: null, titulo: null, privado_en_google: true }])

  // Con freeBusy no permitido: como antes, sin ratos de Google y sin contarlo como error
  base.ocupados = [{ persona: 'ceci', inicio: new Date('2027-01-12T17:00:00Z'), fin: new Date('2027-01-12T18:00:00Z'), evento: null, serie: null, titulo: null, privado_en_google: true }]
  cuenta.freeBusy = { estado: 403, busy: [] }
  assert.deepEqual(await correr(), { estado: 200, cuerpo: { calendarios: 1, activa: true, crear: 0, actualizar: 0, borrar: 0, ocupados: 1, errores: 0 } })
  assert.deepEqual(cuenta.pedidos.filter((p) => p.endsWith('/freeBusy')).length, 1)
  assert.deepEqual(sqlDe(base.escrituras), ['update public.calendarios set', 'delete from public.ocupados_google', 'update public.sincronizacion set'])

  // Otro error de freeBusy: queda como estaba y cuenta como error
  cuenta.freeBusy = { estado: 500, busy: [] }
  const otra = await correr()
  assert.equal(otra.estado, 500)
  assert.equal(otra.cuerpo.errores, 1)
  assert.ok(!base.escrituras.some((e) => e.sql.includes('ocupados_google')))
})

// Las marcas de la prueba de abajo: una de cada caso
const PEDIDO = '2026-12-12 10:00:00.123456+00'
const marca = (calendario: string, evento: string, privado: boolean, solo_puente = false) => ({ calendario, evento, privado, solo_puente, pedido: PEDIDO })

test('Marcas: se pasan a Google antes de leer; bien se borra (una serie queda también en Puente), 403 queda solo en Puente, 404 se borra, otro error queda', async () => {
  preparar(true)
  base.calendarios = [
    { google_id: 'cal-martina', nombre: 'Martina: The Bridge', permiso: 'writer', persona: 'martina' },
    { google_id: 'cal-beto', nombre: 'Beto: The Bridge', permiso: 'reader', persona: 'beto' },
  ]
  base.van = []
  cuenta.lista = base.calendarios.map((c) => ({ id: c.google_id, summary: c.nombre, accessRole: c.permiso }))
  base.privados = [
    marca('cal-martina', 'serie1', true), // la serie: bien, y queda marcada en Puente por las veces cambiadas aparte
    marca('cal-martina', 'e1', true), // un evento suelto: bien, se borra
    marca('cal-martina', 'e403', true), // Google no deja: queda solo en Puente
    marca('cal-martina', 'e403b', false), // Google no deja quitarlo: se borra
    marca('cal-martina', 'e404', true), // ya no está: se borra
    marca('cal-martina', 'e410', false), // ya no está: se borra
    marca('cal-martina', 'e500', true), // otro error: queda para la próxima
    marca('cal-beto', 'b1', true), // solo para ver: queda solo en Puente
    marca('cal-beto', 'b2', false), // solo para ver: se borra
    marca('cal-ido', 'z1', true), // el calendario ya no está: queda solo en Puente
    marca('cal-martina', 'ya', true, true), // ya era solo de Puente: no se toca
  ]
  cuenta.patch = { e403: 403, e403b: 403, e404: 404, e410: 410, e500: 500 }
  cuenta.eventos = {
    // Google todavía no refleja lo que se acaba de marcar en la serie
    'cal-martina': [
      propio('serie1_20270112', { recurringEventId: 'serie1', summary: 'Terapia' }),
      propio('e403', { summary: 'Médico' }),
      propio('e500', { summary: 'Abogado' }),
      propio('ya', { summary: 'Cumpleaños sorpresa' }),
      propio('priv', { visibility: 'private', summary: 'Secreto' }),
      propio('e2', { summary: 'Almuerzo' }),
    ],
    'cal-beto': [propio('b1', { summary: 'Dentista' }), propio('b2', { summary: 'Gimnasio' })],
  }
  const { estado, cuerpo } = await correr()
  assert.equal(estado, 500)
  assert.deepEqual(cuerpo, { error: 'Algunas operaciones fallaron.', calendarios: 2, activa: true, crear: 0, actualizar: 0, borrar: 0, ocupados: 2, errores: 1 })

  // Solo en el calendario con permiso para hacer cambios, y antes de leer los eventos
  assert.deepEqual(cuenta.pedidos.slice(0, 9), [
    'POST /token',
    'GET /calendar/v3/users/me/calendarList',
    ...['serie1', 'e1', 'e403', 'e403b', 'e404', 'e410', 'e500'].map((e) => `PATCH /calendar/v3/calendars/cal-martina/events/${e}`),
  ])
  assert.deepEqual(cuenta.pedidos.slice(9), ['GET /calendar/v3/calendars/cal-martina/events', 'GET /calendar/v3/calendars/cal-beto/events'])
  assert.deepEqual(cuenta.cuerpos, [true, true, true, false, true, false, true].map((p) => ({ visibility: p ? 'private' : 'default' })))

  // Qué pasó con cada marca: solo si nadie la volvió a marcar (mismo pedido_en)
  const marcas = base.escrituras.filter((e) => e.sql.includes('privados_google') && !e.sql.startsWith('insert'))
  assert.deepEqual(
    marcas.map((e) => [e.sql.startsWith('delete') ? 'borrar' : 'solo_puente', e.valores[1]]),
    [['solo_puente', 'serie1'], ['borrar', 'e1'], ['solo_puente', 'e403'], ['borrar', 'e403b'], ['borrar', 'e404'], ['borrar', 'e410'], ['solo_puente', 'b1'], ['borrar', 'b2'], ['solo_puente', 'z1']],
  )
  for (const e of marcas) {
    assert.ok(e.sql.includes('pedido_en = ?::text::timestamptz'))
    assert.equal(e.valores.at(-1), PEDIDO)
  }

  // Lo guardado: con título solo lo que no es privado en ningún lado
  const porEvento = Object.fromEntries(insertadas().map((r) => [r.evento, [r.titulo, r.privado_en_google]]))
  assert.deepEqual(porEvento, {
    serie1_20270112: [null, false], // recién marcado: privado aunque Google no lo diga todavía
    e403: [null, false],
    e500: [null, false],
    ya: [null, false],
    priv: [null, true],
    e2: ['Almuerzo', false],
    b1: [null, false],
    b2: ['Gimnasio', false],
  })
  for (const secreto of ['Terapia', 'Médico', 'Abogado', 'Cumpleaños', 'Secreto', 'Dentista']) {
    assert.ok(!JSON.stringify(base.escrituras).includes(secreto), `se escribió ${secreto}`)
  }
})

test('Al guardar, el mismo INSERT tapa el título si hay una marca privada (aunque haya llegado durante la vuelta)', async () => {
  preparar(true)
  base.van = []
  cuenta.eventos = { 'cal-martina': [propio('e1', { summary: 'Almuerzo' })] }
  await correr()
  const [insert] = base.escrituras.filter((e) => e.sql.startsWith('insert into public.ocupados_google'))
  assert.ok(insert, 'debió reemplazar las filas de Martina')
  assert.ok(insert.sql.includes('case when r.privado_en_google or exists ( select 1 from public.privados_google m'))
  assert.ok(insert.sql.includes('m.calendario = ? and m.privado and m.evento = coalesce(r.serie, r.evento)'))
  assert.ok(insert.sql.includes(') then null else r.titulo end'))
  assert.deepEqual(insert.valores.filter((v) => v === 'cal-martina' || v === 'martina'), ['martina', 'cal-martina'])
  // El delete y el insert van juntos y en ese orden
  const i = base.escrituras.indexOf(insert)
  assert.equal(base.escrituras[i - 1].sql, 'delete from public.ocupados_google where persona = ?')
})

test('Un cambio de título reemplaza las filas; si nada cambió, no se tocan', async () => {
  preparar(true)
  base.van = []
  cuenta.eventos = { 'cal-martina': [propio('e1', { summary: 'Almuerzo' })] }
  const fila = { persona: 'martina', inicio: new Date('2027-01-12T17:00:00Z'), fin: new Date('2027-01-12T18:00:00Z'), evento: 'e1', serie: null, titulo: 'Almuerzo', privado_en_google: false }
  base.ocupados = [fila]
  assert.equal((await correr()).cuerpo.ocupados, 0)
  base.ocupados = [{ ...fila, titulo: 'Almuerzo viejo' }]
  assert.equal((await correr()).cuerpo.ocupados, 1)
  base.ocupados = [{ ...fila, titulo: null, privado_en_google: true }]
  assert.equal((await correr()).cuerpo.ocupados, 1)
})

test('Vuelta corta: solo las marcas y releer ese calendario; ni copias, ni lista de calendarios, ni la vuelta anotada', async () => {
  preparar(true)
  base.calendarios = [
    { google_id: 'cal-martina', nombre: 'Martina: The Bridge', permiso: 'writer', persona: 'martina' },
    { google_id: 'cal-beto', nombre: 'Beto: The Bridge', permiso: 'reader', persona: 'beto' },
  ]
  base.van = [{ evento: 'p1', persona: 'martina' }] // le falta la copia, pero la vuelta corta no la crea
  base.ocupados = [{ persona: 'beto', inicio: new Date('2027-01-02T17:00:00Z'), fin: new Date('2027-01-02T18:00:00Z'), evento: 'viejo', serie: null, titulo: 'Viejo', privado_en_google: false }]
  base.privados = [marca('cal-martina', 'e1', true)]
  cuenta.eventos = { 'cal-martina': [propio('e1', { summary: 'Médico' }), propio('e2', { summary: 'Almuerzo' })], 'cal-beto': [propio('b1')] }
  assert.deepEqual(await correr({ solo: 'privados', calendario: 'cal-martina' }), {
    estado: 200,
    cuerpo: { solo: 'privados', activa: true, ocupados: 1, errores: 0 },
  })
  assert.deepEqual(cuenta.pedidos, ['POST /token', 'PATCH /calendar/v3/calendars/cal-martina/events/e1', 'GET /calendar/v3/calendars/cal-martina/events'])
  assert.deepEqual(sqlDe(base.escrituras), ['delete from public.privados_google', 'delete from public.ocupados_google', 'insert into public.ocupados_google'])
  assert.deepEqual(base.escrituras[1].valores, ['martina'])
  assert.deepEqual(
    insertadas().map((r) => [r.evento, r.titulo]),
    [['e1', null], ['e2', 'Almuerzo']],
  )

  // Un calendario de solo lectura: la marca queda solo en Puente, sin pedirle nada a Google más que la lista
  base.privados = [marca('cal-beto', 'b1', true)]
  assert.deepEqual((await correr({ solo: 'privados', calendario: 'cal-beto' })).cuerpo, { solo: 'privados', activa: true, ocupados: 1, errores: 0 })
  assert.deepEqual(cuenta.pedidos, ['POST /token', 'GET /calendar/v3/calendars/cal-beto/events'])
  assert.deepEqual(sqlDe(base.escrituras), ['update public.privados_google set', 'delete from public.ocupados_google', 'insert into public.ocupados_google'])
  assert.deepEqual(insertadas().map((r) => r.titulo), [null])
})

test('Vuelta corta apagada: no hace nada; sin calendario, se rechaza; con {} es la vuelta completa', async () => {
  preparar(false)
  base.privados = [marca('cal-martina', 'e1', true)]
  assert.deepEqual(await correr({ solo: 'privados', calendario: 'cal-martina' }), { estado: 200, cuerpo: { solo: 'privados', activa: false, ocupados: 0, errores: 0 } })
  assert.deepEqual([cuenta.pedidos, base.escrituras], [[], []])
  assert.deepEqual(await correr({ solo: 'privados' }), { estado: 400, cuerpo: { error: 'Falta el calendario.' } })
  assert.deepEqual([cuenta.pedidos, base.escrituras], [[], []])
  assert.equal((await correr({})).cuerpo.calendarios, 2)
  assert.deepEqual(cuenta.pedidos, ['POST /token', 'GET /calendar/v3/users/me/calendarList'])
})

test('Sin el permiso de Google, o si Google ya no lo acepta, no escribe nada (ni el estado)', async () => {
  preparar(true)
  base.acceso = null
  assert.deepEqual(await correr(), { estado: 500, cuerpo: { error: 'Hay que volver a conectar Google Calendar.' } })
  assert.deepEqual([cuenta.pedidos, base.escrituras], [[], []])
  preparar(true)
  cuenta.aceptaPermiso = false
  assert.deepEqual(await correr(), { estado: 500, cuerpo: { error: 'Hay que volver a conectar Google Calendar.' } })
  assert.deepEqual([cuenta.pedidos, base.escrituras], [['POST /token'], []])
})

test('Si la lista de calendarios no se puede leer, la tabla queda como estaba y el error queda anotado (la cuenta también)', async () => {
  preparar(false)
  cuenta.listaFalla = true
  const { estado, cuerpo } = await correr()
  assert.equal(estado, 500)
  assert.deepEqual(cuerpo, { error: 'Algunas operaciones fallaron.', calendarios: 0, activa: false, crear: 0, actualizar: 0, borrar: 0, ocupados: 0, errores: 1 })
  assert.deepEqual(sqlDe(base.escrituras), ['update public.sincronizacion set'])
  assert.deepEqual(base.escrituras[0].valores, [1, null])
})
