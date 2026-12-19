// node --test api/_herramientas/eventos.test.ts
// Las herramientas de la Agenda con una base de mentira: qué le piden a la base (la misma función o tabla que la app),
// qué devuelven, las horas de California y de Chile y los errores de validación.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { z } from 'zod'
import { baseFalsa, contextoFalso, personaDePrueba, type Llamada, type Responder } from '../_puente/falso.ts'
import { ejecutar, type Herramienta } from '../_puente/herramienta.ts'
import { eventos } from './eventos.ts'

const YO = '00000000-0000-4000-8000-000000000001'
const ANA = '00000000-0000-4000-8000-000000000002'
const BETO = '00000000-0000-4000-8000-000000000003'
const FUERA = '00000000-0000-4000-8000-000000000009'
const E1 = '11111111-1111-4111-8111-111111111111'
const E2 = '22222222-2222-4222-8222-222222222222'
const NUEVO = '33333333-3333-4333-8333-333333333333'
const TEMA = '44444444-4444-4444-8444-444444444444'
const RATO = '55555555-5555-4555-8555-555555555555'
const CONTACTO = '66666666-6666-4666-8666-666666666666'

// 12 de enero de 2027, 10:00 en California (18:00 UTC)
const AHORA = new Date('2027-01-12T18:00:00Z')

const yo = personaDePrueba({ id: YO, usuario: 'u-yo', nombre: 'Josefa Pérez', llega: '2027-01-05', vuelve: '2027-02-20', correo: 'josefa@example.com', foto: 'https://fotos.example.com/yo.png' })
const ana = personaDePrueba({ id: ANA, usuario: 'u-ana', nombre: 'Ana Soto', correo: 'ana@example.com', foto: 'https://fotos.example.com/ana.png' })
const beto = personaDePrueba({ id: BETO, usuario: 'u-beto', nombre: 'Beto Díaz', correo: 'beto@example.com' })
const personas = [yo, ana, beto]

function herramientaDe(nombre: string): Herramienta {
  const h = eventos.find((x) => x.nombre === nombre)
  assert.ok(h, `no existe la herramienta ${nombre}`)
  return h
}

// Una fila de eventos: el martes 12 de enero de 2027, de 18:30 a 20:00 en California (02:30 a 04:00 UTC del 13)
const evento = (cambios: Record<string, unknown> = {}) => ({
  id: E1,
  titulo: 'Visita a Stripe',
  tipo: 'visita',
  lugar: 'Stripe',
  direccion: '354 Oyster Point Blvd, South San Francisco',
  inicio: '2027-01-13T02:30:00+00:00',
  fin: '2027-01-13T04:00:00+00:00',
  modo: 'con_cupo',
  cupos: 2,
  organizador: ANA,
  notas: 'Llevar credencial',
  contacto: null,
  google_id: null,
  desde_google: false,
  creado_por: ANA,
  creado_en: '2027-01-01T12:00:00+00:00',
  cambiado_en: '2027-01-01T12:00:00+00:00',
  cancelado_en: null,
  tema: null,
  abierto_en: null,
  ...cambios,
})

const metodo = (l: Llamada) => l.pasos[0]?.[0]

// Corre una herramienta por el mismo camino que el servidor y devuelve lo que ve Claude
async function llamar(nombre: string, args: Record<string, unknown>, responder: Responder, opciones: { yo?: typeof yo; ahora?: Date } = {}) {
  const { base, llamadas } = baseFalsa(responder)
  const ctx = contextoFalso(base, { yo: opciones.yo ?? yo, personas, ahora: opciones.ahora ?? AHORA })
  const r = await ejecutar(herramientaDe(nombre), args, ctx)
  const texto = (r.content[0] as { text: string }).text
  // Lo que sale nunca lleva correos ni fotos
  assert.doesNotMatch(texto, /@|correo|foto/i, `${nombre} dejó salir datos privados`)
  return { error: Boolean(r.isError), texto, valor: r.isError ? undefined : JSON.parse(texto), llamadas }
}

const delTipo = (llamadas: Llamada[], nombre: string) => llamadas.filter((l) => l.nombre === nombre)

// ---------- La lista ----------

test('las herramientas: nombres únicos en snake_case, con título, descripción y el tipo que corresponde', () => {
  const nombres = new Set<string>()
  for (const h of eventos) {
    assert.match(h.nombre, /^[a-z][a-z0-9_]{2,63}$/, h.nombre)
    assert.ok(!nombres.has(h.nombre), `repetida: ${h.nombre}`)
    nombres.add(h.nombre)
    assert.ok(h.titulo && h.descripcion, h.nombre)
  }
  const tipos = Object.fromEntries(eventos.map((h) => [h.nombre, h.tipo]))
  assert.deepEqual(tipos, {
    ver_agenda: 'leer',
    ir_a_evento: 'cambiar',
    esperar_evento: 'cambiar',
    no_ir_a_evento: 'borrar',
    crear_evento: 'cambiar',
    cambiar_evento: 'cambiar',
    abrir_evento_a_todos: 'cambiar',
    cancelar_evento: 'borrar',
    sumar_a_evento: 'cambiar',
    sacar_de_evento: 'borrar',
    crear_rato_ocupado: 'cambiar',
    marcar_rato_privado: 'cambiar',
    borrar_rato_ocupado: 'borrar',
    escribir_nota_de_reunion: 'cambiar',
  })
})

test('la entrada rechaza cupos fuera de 1 a 14 y zonas que no existen', () => {
  const crear = z.object(herramientaDe('crear_evento').entrada)
  const base = { titulo: 'Cena', inicio: '2027-01-12 19:00', fin: '2027-01-12 21:00' }
  assert.ok(crear.safeParse({ ...base, modo: 'con_cupo', cupos: 14 }).success)
  assert.ok(!crear.safeParse({ ...base, modo: 'con_cupo', cupos: 0 }).success)
  assert.ok(!crear.safeParse({ ...base, modo: 'con_cupo', cupos: 15 }).success)
  assert.ok(!crear.safeParse({ ...base, zona: 'peru' }).success)
})

// ---------- ver_agenda ----------

// Lo que da agendas(): lo de Ana (un rato con título y otro privado), un evento de Google que no debe salir y lo mío
const deLosDemas = [
  { persona: ANA, origen: 'rato', id: null, inicio: '2027-01-13T19:00:00+00:00', fin: '2027-01-13T20:00:00+00:00', titulo: 'Clase de inglés', privado: false, cambiable: false },
  { persona: ANA, origen: 'rato', id: null, inicio: '2027-01-14T19:00:00+00:00', fin: '2027-01-14T20:00:00+00:00', titulo: null, privado: false, cambiable: false },
  { persona: BETO, origen: 'google', id: null, inicio: '2027-01-13T21:00:00+00:00', fin: '2027-01-13T22:00:00+00:00', titulo: 'Dentista', privado: false, cambiable: false },
  { persona: YO, origen: 'rato', id: RATO, inicio: '2027-01-13T17:00:00+00:00', fin: '2027-01-13T18:00:00+00:00', titulo: 'Llamada con mi familia', privado: true, cambiable: true },
]

function agendaDe(): Responder {
  return (l) => {
    if (l.tipo === 'rpc') return l.nombre === 'agendas' ? deLosDemas : []
    if (l.nombre === 'eventos') {
      return [
        evento({ tema: TEMA, contacto: CONTACTO }),
        evento({ id: E2, titulo: 'Almuerzo', tipo: 'comida', lugar: null, direccion: null, notas: null, modo: 'para_todos', cupos: null, inicio: '2027-01-10T19:00:00+00:00', fin: '2027-01-10T20:00:00+00:00', organizador: YO }),
      ]
    }
    if (l.nombre === 'asistentes') {
      return [
        { evento: E1, persona: BETO, estado: 'va', desde: '2027-01-02T10:00:00+00:00' },
        { evento: E1, persona: ANA, estado: 'va', desde: '2027-01-01T12:00:00+00:00' },
        { evento: E1, persona: YO, estado: 'espera', desde: '2027-01-03T10:00:00+00:00' },
        { evento: E2, persona: YO, estado: 'va', desde: '2027-01-02T10:00:00+00:00' },
      ]
    }
    if (l.nombre === 'notas_reunion') return [{ evento: E2, autor: YO, aprendi: 'Hablar con Ana', sigue: null, escrita_en: '2027-01-10T21:00:00+00:00' }]
    if (l.nombre === 'ocupados') return [{ id: RATO, persona: YO, titulo: 'Llamada con mi familia', privado: true, inicio: '2027-01-13T17:00:00+00:00', fin: '2027-01-13T18:00:00+00:00' }]
    if (l.nombre === 'contactos') return [{ id: CONTACTO, nombre: 'Marta Ruiz', organizacion: 'Stripe' }]
    if (l.nombre === 'temas') return [{ id: TEMA, nombre: 'Fintech' }]
    return []
  }
}

test('ver_agenda: pide los eventos, quiénes van, las notas, los contactos, los temas y tus ratos ocupados del rango', async () => {
  const { valor, llamadas } = await llamar('ver_agenda', { desde: '2027-01-08', hasta: '2027-01-14' }, agendaDe())
  // Los días son de California: 8 de enero 00:00 = 08:00 UTC; el 14 incluido llega hasta el 15 a las 08:00 UTC
  const desde = '2027-01-08T08:00:00.000Z'
  const hasta = '2027-01-15T08:00:00.000Z'
  assert.deepEqual(
    llamadas.map((l) => [l.tipo, l.nombre]),
    [
      ['tabla', 'eventos'],
      ['tabla', 'ocupados'],
      ['rpc', 'agendas'],
      ['tabla', 'asistentes'],
      ['tabla', 'notas_reunion'],
      ['tabla', 'contactos'],
      ['tabla', 'temas'],
    ],
  )
  const [eventosL, ocupadosL, agendasL, asistentesL, notasL, contactosL, temasL] = llamadas
  assert.deepEqual(agendasL.args, { desde, hasta })
  assert.deepEqual(eventosL.pasos, [['select', ['*']], ['is', ['cancelado_en', null]], ['lt', ['inicio', hasta]], ['gt', ['fin', desde]], ['order', ['inicio']]])
  assert.deepEqual(ocupadosL.pasos, [['select', ['*']], ['eq', ['persona', YO]], ['lt', ['inicio', hasta]], ['gt', ['fin', desde]], ['order', ['inicio']]])
  assert.deepEqual(asistentesL.pasos, [['select', ['*']], ['in', ['evento', [E1, E2]]], ['order', ['desde']]])
  // Solo los eventos que ya pasaron tienen notas de reunión
  assert.deepEqual(notasL.pasos, [['select', ['*']], ['in', ['evento', [E2]]]])
  assert.deepEqual(contactosL.pasos, [['select', ['id, nombre, organizacion']], ['in', ['id', [CONTACTO]]]])
  assert.deepEqual(temasL.pasos, [['select', ['id, nombre']], ['in', ['id', [TEMA]]]])

  assert.equal(valor.zona, 'california')
  assert.equal(valor.hoy_en_california, 'martes, 12 de enero de 2027')
  assert.deepEqual([valor.desde, valor.hasta], ['2027-01-08', '2027-01-14'])
  const [stripe, almuerzo] = valor.eventos
  assert.deepEqual(stripe, {
    id: E1,
    titulo: 'Visita a Stripe',
    tipo: 'visita',
    dia: 'martes, 12 de enero de 2027',
    empieza: '2027-01-12 18:30',
    termina: '2027-01-12 20:00',
    lugar: 'Stripe',
    direccion: '354 Oyster Point Blvd, South San Francisco',
    notas: 'Llevar credencial',
    modo: 'con_cupo',
    cupos: 2,
    grupo: { id: TEMA, nombre: 'Fintech', solo_para_ese_grupo: true },
    solo_para_ese_grupo: true,
    organiza: { id: ANA, nombre: 'Ana Soto' },
    cupos_libres: 0,
    // En orden de llegada, no en el de la base
    van: [
      { id: ANA, nombre: 'Ana Soto' },
      { id: BETO, nombre: 'Beto Díaz' },
    ],
    en_espera: [{ id: YO, nombre: 'Josefa Pérez' }],
    yo: 'en_espera',
    mi_puesto_en_la_espera: 1,
    estas_alla_ese_dia: true,
    contacto: { id: CONTACTO, nombre: 'Marta Ruiz', organizacion: 'Stripe' },
  })
  // El que ya pasó y organicé: con mi nota, sin lugar ni cupos
  assert.equal(almuerzo.id, E2)
  assert.equal(almuerzo.yo, 'va')
  assert.equal(almuerzo.ya_paso, true)
  assert.equal(almuerzo.puedes_cambiarlo, true)
  assert.equal(almuerzo.lugar, undefined)
  assert.equal(almuerzo.cupos_libres, undefined)
  assert.deepEqual(almuerzo.notas_de_reunion, [{ autor: { id: YO, nombre: 'Josefa Pérez' }, es_mia: true, aprendi: 'Hablar con Ana', escrita: '2027-01-10 13:00' }])
  assert.deepEqual(valor.ratos_ocupados, [{ id: RATO, titulo: 'Llamada con mi familia', privado: true, empieza: '2027-01-13 09:00', termina: '2027-01-13 10:00' }])
  // De los demás solo ratos ocupados: con título o «Ocupado»; ni lo de Google ni lo mío
  assert.deepEqual(valor.ratos_ocupados_de_los_demas, [
    { persona: { id: ANA, nombre: 'Ana Soto' }, titulo: 'Clase de inglés', empieza: '2027-01-13 11:00', termina: '2027-01-13 12:00' },
    { persona: { id: ANA, nombre: 'Ana Soto' }, titulo: 'Ocupado', empieza: '2027-01-14 11:00', termina: '2027-01-14 12:00' },
  ])
  assert.equal(valor.ratos_de_los_demas_hasta, undefined)
})

test('ver_agenda: los ratos de los demás se piden como mucho a 45 días y dice hasta dónde llegan', async () => {
  // El rango por omisión (4 semanas) cabe; uno de 60 días se recorta a 45 desde el primero
  const corto = await llamar('ver_agenda', {}, () => [])
  assert.equal(corto.valor.ratos_de_los_demas_hasta, undefined)
  const largo = await llamar('ver_agenda', { desde: '2027-01-12', hasta: '2027-03-12' }, () => [])
  const args = delTipo(largo.llamadas, 'agendas')[0].args as { desde: string; hasta: string }
  assert.equal(args.desde, '2027-01-12T08:00:00.000Z')
  assert.equal(args.hasta, '2027-02-26T08:00:00.000Z')
  assert.ok(Date.parse(args.hasta) - Date.parse(args.desde) <= 45 * 24 * 3600 * 1000)
  assert.equal(largo.valor.ratos_de_los_demas_hasta, '2027-02-26')
  // Los eventos y los tuyos siguen mirando todo el rango
  assert.equal(delTipo(largo.llamadas, 'eventos')[0].pasos[2][1][1], '2027-03-13T08:00:00.000Z')
})

test('ver_agenda en zona de Chile: las mismas horas, tres horas antes del día siguiente en enero (verano en Chile)', async () => {
  const { valor, llamadas } = await llamar('ver_agenda', { desde: '2027-01-12', hasta: '2027-01-12', zona: 'chile' }, agendaDe())
  // El 12 de enero en Chile empieza a las 03:00 UTC (UTC-3); en California a las 08:00 UTC (UTC-8)
  assert.deepEqual(llamadas[0].pasos.slice(2, 4), [['lt', ['inicio', '2027-01-13T03:00:00.000Z']], ['gt', ['fin', '2027-01-12T03:00:00.000Z']]])
  assert.equal(valor.zona, 'chile')
  // 02:30 UTC del 13: 18:30 en California del 12, 23:30 en Chile del 12
  assert.equal(valor.eventos[0].empieza, '2027-01-12 23:30')
  assert.equal(valor.eventos[0].termina, '2027-01-13 01:00')
  assert.equal(valor.eventos[0].dia, 'martes, 12 de enero de 2027')
})

test('ver_agenda sin fechas: desde hoy en California, cuatro semanas, y no pregunta por lo que no hay', async () => {
  const { valor, llamadas } = await llamar('ver_agenda', {}, () => [])
  assert.deepEqual([valor.desde, valor.hasta], ['2027-01-12', '2027-02-08'])
  assert.deepEqual(llamadas.map((l) => l.nombre), ['eventos', 'ocupados', 'agendas'])
  assert.deepEqual(valor.eventos, [])
  assert.deepEqual(valor.ratos_ocupados, [])
  assert.deepEqual(valor.ratos_ocupados_de_los_demas, [])
  // Para el que no está allá ese día, lo dice
  const { valor: otro } = await llamar('ver_agenda', {}, (l) => (l.nombre === 'eventos' ? [evento()] : []), { yo: personaDePrueba({ ...yo, id: YO, llega: '2027-02-01', vuelve: '2027-02-20' }) })
  assert.equal(otro.eventos[0].yo, 'no')
  assert.equal(otro.eventos[0].estas_alla_ese_dia, false)
})

test('ver_agenda: días mal escritos, al revés o de más', async () => {
  const mal = await llamar('ver_agenda', { desde: '12/01/2027' }, () => [])
  assert.equal(mal.error, true)
  assert.match(mal.texto, /día como 2027-01-12/)
  const alReves = await llamar('ver_agenda', { desde: '2027-01-12', hasta: '2027-01-10' }, () => [])
  assert.match(alReves.texto, /antes del primero/)
  const largo = await llamar('ver_agenda', { desde: '2027-01-01', hasta: '2027-06-01' }, () => [])
  assert.match(largo.texto, /como mucho 92 días/)
  assert.equal(mal.llamadas.length + alReves.llamadas.length + largo.llamadas.length, 0)
})

// ---------- ir, esperar y no ir ----------

test('ir_a_evento llama a la función ir de la base, igual que la app', async () => {
  const { valor, llamadas } = await llamar('ir_a_evento', { evento: E1 }, () => 'va')
  assert.deepEqual(llamadas.map((l) => [l.tipo, l.nombre, l.args]), [['rpc', 'ir', { evento: E1 }]])
  assert.deepEqual(valor, { listo: true, evento: E1, yo: 'va' })
})

test('ir_a_evento cuenta por qué no se pudo, con las palabras de la base', async () => {
  const lleno = await llamar('ir_a_evento', { evento: E1 }, () => ({ error: { code: '22023', message: 'Ya no quedan cupos.', hint: 'lleno' } }))
  assert.equal(lleno.error, true)
  assert.equal(lleno.texto, 'Ya no quedan cupos.')
  const cerrado = await llamar('ir_a_evento', { evento: E1 }, () => ({ error: { code: '42501', message: 'Solo van los que suma quien organiza.' } }))
  assert.equal(cerrado.texto, 'Solo van los que suma quien organiza.')
  const noEsta = await llamar('ir_a_evento', { evento: E1 }, () => ({ error: { code: 'P0002', message: 'Ese evento ya no está.' } }))
  assert.equal(noEsta.texto, 'Ese evento ya no está.')
  const malId = await llamar('ir_a_evento', { evento: 'e1' }, () => 'va')
  assert.match(malId.texto, /«e1» no es un id de un evento de Puente.*ver_agenda/)
  assert.equal(malId.llamadas.length, 0)
})

test('esperar_evento llama a esperar y devuelve el puesto', async () => {
  const { valor, llamadas } = await llamar('esperar_evento', { evento: E1 }, () => 3)
  assert.deepEqual(llamadas.map((l) => [l.tipo, l.nombre, l.args]), [['rpc', 'esperar', { evento: E1 }]])
  assert.deepEqual(valor, { listo: true, evento: E1, yo: 'en_espera', puesto: 3 })
  const sinLista = await llamar('esperar_evento', { evento: E1 }, () => ({ error: { code: '22023', message: 'Este evento no tiene lista de espera.' } }))
  assert.equal(sinLista.texto, 'Este evento no tiene lista de espera.')
})

test('no_ir_a_evento llama a no_ir', async () => {
  const { valor, llamadas } = await llamar('no_ir_a_evento', { evento: E1 }, () => null)
  assert.deepEqual(llamadas.map((l) => [l.tipo, l.nombre, l.args]), [['rpc', 'no_ir', { evento: E1 }]])
  assert.deepEqual(valor, { listo: true, evento: E1, yo: 'no' })
})

// ---------- crear_evento ----------

const creando: Responder = (l) => {
  if (l.tipo === 'tabla' && l.nombre === 'eventos') return [evento({ id: NUEVO, organizador: YO, creado_por: YO, titulo: 'Cena del grupo', tipo: 'comida', lugar: null, direccion: null, notas: null, modo: 'para_todos', cupos: null, inicio: '2027-01-13T03:30:00.000Z', fin: '2027-01-13T05:00:00.000Z' })]
  return []
}

test('crear_evento: inserta como la app (organizas y creas tú) con las horas de California en UTC', async () => {
  const { valor, llamadas } = await llamar('crear_evento', { titulo: '  Cena del grupo ', tipo: 'comida', inicio: '2027-01-12 19:30', fin: '2027-01-12 21:00' }, creando)
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].nombre, 'eventos')
  assert.deepEqual(llamadas[0].pasos, [
    [
      'insert',
      [
        {
          titulo: 'Cena del grupo',
          tipo: 'comida',
          lugar: null,
          direccion: null,
          // Enero en California es UTC-8
          inicio: '2027-01-13T03:30:00.000Z',
          fin: '2027-01-13T05:00:00.000Z',
          modo: 'para_todos',
          cupos: null,
          tema: null,
          notas: null,
          contacto: null,
          organizador: YO,
          creado_por: YO,
        },
      ],
    ],
    ['select', ['*']],
    ['single', []],
  ])
  assert.equal(valor.listo, true)
  assert.equal(valor.evento.id, NUEVO)
  assert.equal(valor.evento.empieza, '2027-01-12 19:30')
  assert.deepEqual(valor.evento.organiza, { id: YO, nombre: 'Josefa Pérez' })
  assert.equal(valor.sumados, undefined)
})

test('crear_evento con horas de Chile: en enero Chile va a UTC-3 y California a UTC-8', async () => {
  const chile = await llamar('crear_evento', { titulo: 'Reunión', inicio: '2027-01-12 19:30', fin: '2027-01-12 21:00', zona: 'chile' }, creando)
  const california = await llamar('crear_evento', { titulo: 'Reunión', inicio: '2027-01-12 19:30', fin: '2027-01-12 21:00', zona: 'california' }, creando)
  const datos = (l: Llamada) => (l.pasos[0][1] as [{ inicio: string; fin: string }])[0]
  assert.deepEqual([datos(chile.llamadas[0]).inicio, datos(chile.llamadas[0]).fin], ['2027-01-12T22:30:00.000Z', '2027-01-13T00:00:00.000Z'])
  assert.deepEqual([datos(california.llamadas[0]).inicio, datos(california.llamadas[0]).fin], ['2027-01-13T03:30:00.000Z', '2027-01-13T05:00:00.000Z'])
  // Una hora con zona escrita se respeta, sin importar la zona pedida
  const conZona = await llamar('crear_evento', { titulo: 'Reunión', inicio: '2027-01-12T19:30:00-03:00', fin: '2027-01-12T21:00:00-03:00', zona: 'california' }, creando)
  assert.equal(datos(conZona.llamadas[0]).inicio, '2027-01-12T22:30:00.000Z')
})

test('crear_evento con cupo, grupo, lugar y notas, y sumando gente (que no sea tú)', async () => {
  const { valor, llamadas } = await llamar(
    'crear_evento',
    { titulo: 'Demo', tipo: 'reunion', inicio: '2027-01-12 10:00', fin: '2027-01-12 11:00', lugar: ' Plug and Play ', direccion: '440 N Wolfe Rd, Sunnyvale', modo: 'con_cupo', cupos: 4, grupo: TEMA, notas: 'Traer notebook', sumar: [ANA, ANA, YO, BETO] },
    creando,
  )
  const insert = (llamadas[0].pasos[0][1] as [Record<string, unknown>])[0]
  assert.equal(insert.modo, 'con_cupo')
  assert.equal(insert.cupos, 4)
  assert.equal(insert.tema, TEMA)
  assert.equal(insert.lugar, 'Plug and Play')
  assert.equal(insert.notas, 'Traer notebook')
  // Una vez cada uno, sin sumarte a ti: sumar_a_evento como en la app (sin el tercer argumento)
  assert.deepEqual(
    delTipo(llamadas, 'sumar_a_evento').map((l) => [l.tipo, l.args]),
    [
      ['rpc', { evento: NUEVO, persona: ANA }],
      ['rpc', { evento: NUEVO, persona: BETO }],
    ],
  )
  assert.deepEqual(valor.sumados, [
    { id: ANA, nombre: 'Ana Soto' },
    { id: BETO, nombre: 'Beto Díaz' },
  ])
})

// Un contacto que respondió, a cargo de quien crea la reunión (o de otra persona)
const contactoDe = (cambios: Record<string, unknown> = {}) => ({
  id: CONTACTO,
  nombre: 'Ana Rojas',
  organizacion: 'Fondo Andino',
  canal: 'linkedin',
  dato: 'linkedin.com/in/ana',
  etapa: 'respondio',
  etapa_en: '2027-01-10T12:00:00+00:00',
  responsable: YO,
  asignado_por: null,
  personal: false,
  creado_por: ANA,
  creado_en: '2027-01-01T12:00:00+00:00',
  ...cambios,
})

test('crear_evento con contacto: como «Agendar reunión», Reunión con cupo para 4 y el contacto pasa a reunion_agendada', async () => {
  const { valor, llamadas } = await llamar('crear_evento', { titulo: 'Reunión con Ana Rojas', inicio: '2027-01-14 10:00', fin: '2027-01-14 11:00', contacto: CONTACTO }, (l) => {
    if (l.tipo === 'tabla' && l.nombre === 'contactos') return metodo(l) === 'update' ? [{ etapa: 'reunion_agendada' }] : [contactoDe()]
    return creando(l)
  })
  const insert = (delTipo(llamadas, 'eventos')[0].pasos[0][1] as [Record<string, unknown>])[0]
  assert.equal(insert.contacto, CONTACTO)
  assert.equal(insert.tipo, 'reunion')
  assert.equal(insert.modo, 'con_cupo')
  assert.equal(insert.cupos, 4)
  // Primero se crea el evento y después se mueve el contacto, como en la app
  const actualizacion = delTipo(llamadas, 'contactos').find((l) => metodo(l) === 'update')
  assert.ok(actualizacion)
  assert.deepEqual(actualizacion.pasos[0], ['update', [{ etapa: 'reunion_agendada' }]])
  assert.ok(llamadas.indexOf(delTipo(llamadas, 'eventos')[0]) < llamadas.indexOf(actualizacion))
  assert.deepEqual(valor.contacto, { id: CONTACTO, nombre: 'Ana Rojas', etapa: 'reunion_agendada' })
})

test('crear_evento con contacto ajeno o ya agendado: el evento queda ligado, pero el contacto no se mueve', async () => {
  for (const contacto of [contactoDe({ responsable: ANA }), contactoDe({ etapa: 'reunion_hecha' })]) {
    const { valor, llamadas } = await llamar('crear_evento', { titulo: 'Reunión', inicio: '2027-01-14 10:00', fin: '2027-01-14 11:00', contacto: CONTACTO, modo: 'para_todos' }, (l) =>
      l.tipo === 'tabla' && l.nombre === 'contactos' ? [contacto] : creando(l),
    )
    assert.equal((delTipo(llamadas, 'eventos')[0].pasos[0][1] as [Record<string, unknown>])[0].cupos, null)
    assert.ok(!delTipo(llamadas, 'contactos').some((l) => metodo(l) === 'update'))
    assert.equal(valor.contacto.etapa, contacto.etapa)
  }
})

test('crear_evento con contacto: si el contacto no se pudo mover, el evento igual quedó y se cuenta', async () => {
  const { valor, error } = await llamar('crear_evento', { titulo: 'Reunión', inicio: '2027-01-14 10:00', fin: '2027-01-14 11:00', contacto: CONTACTO }, (l) => {
    if (l.tipo === 'tabla' && l.nombre === 'contactos') return metodo(l) === 'update' ? { error: { code: '42501', message: 'new row violates row-level security policy' } } : [contactoDe()]
    return creando(l)
  })
  assert.equal(error, false)
  assert.equal(valor.evento.id, NUEVO)
  assert.equal(valor.contacto.etapa, 'respondio')
  assert.match(valor.contacto.no_se_movio, /permiso/)
})

test('crear_evento con un contacto que no está: no crea nada', async () => {
  const { error, texto, llamadas } = await llamar('crear_evento', { titulo: 'Reunión', inicio: '2027-01-14 10:00', fin: '2027-01-14 11:00', contacto: CONTACTO }, (l) =>
    l.tipo === 'tabla' && l.nombre === 'contactos' ? [] : creando(l),
  )
  assert.equal(error, true)
  assert.match(texto, /ver_contactos/)
  assert.equal(delTipo(llamadas, 'eventos').length, 0)
})

test('crear_evento: si no se pudo sumar a alguien, el evento queda y se dice quién y por qué', async () => {
  const { valor } = await llamar('crear_evento', { titulo: 'Cena', inicio: '2027-01-12 19:30', fin: '2027-01-12 21:00', modo: 'cerrado', sumar: [ANA, BETO] }, (l) => {
    if (l.tipo === 'rpc' && (l.args as { persona: string }).persona === BETO) return { error: { code: '42501', message: 'Solo quien organiza puede sumar gente.' } }
    return creando(l)
  })
  assert.equal(valor.listo, true)
  assert.deepEqual(valor.sumados, [{ id: ANA, nombre: 'Ana Soto' }])
  assert.deepEqual(valor.no_sumados, [{ id: BETO, nombre: 'Beto Díaz', motivo: 'Solo quien organiza puede sumar gente.' }])
})

test('crear_evento: valida antes de tocar la base', async () => {
  const base = { titulo: 'Cena', inicio: '2027-01-12 19:30', fin: '2027-01-12 21:00' }
  const casos: [Record<string, unknown>, RegExp][] = [
    [{ ...base, titulo: '   ' }, /necesita un nombre/],
    [{ ...base, fin: '2027-01-12 19:30' }, /término tiene que ser después del inicio/],
    [{ ...base, fin: '2027-01-12 18:00' }, /término tiene que ser después del inicio/],
    [{ ...base, inicio: '12 de enero 19:30' }, /el inicio tiene que ser un día y una hora como 2027-01-12 18:30/i],
    [{ ...base, inicio: '2027-01-12 25:00' }, /no es una hora válida/],
    [{ ...base, inicio: '2027-02-30 10:00' }, /tiene que ser un día/],
    [{ ...base, modo: 'con_cupo' }, /necesita cupos, de 1 a 14/],
    [{ ...base, cupos: 5 }, /Solo un evento con modo con_cupo lleva cupos/],
    [{ ...base, modo: 'cerrado', grupo: TEMA }, /cerrado no puede ir primero/],
    [{ ...base, grupo: 'fintech' }, /no es un id de un grupo.*ver_grupos/],
    [{ ...base, sumar: [FUERA] }, /Esa persona no está en Puente/],
    [{ ...base, sumar: ['ana'] }, /no es un id de una persona.*ver_personas/],
  ]
  for (const [args, mensaje] of casos) {
    const r = await llamar('crear_evento', args, creando)
    assert.equal(r.error, true, JSON.stringify(args))
    assert.match(r.texto, mensaje, JSON.stringify(args))
    assert.equal(r.llamadas.length, 0, `no debería llamar a la base: ${JSON.stringify(args)}`)
  }
})

// ---------- cambiar_evento ----------

// Responde el evento que se lee y devuelve lo que se escribe, con los cambios aplicados
function editando(original: Record<string, unknown>): Responder {
  return (l) => {
    if (l.tipo !== 'tabla' || l.nombre !== 'eventos') return []
    if (metodo(l) === 'update') return [{ ...original, ...(l.pasos[0][1] as [Record<string, unknown>])[0] }]
    return [original]
  }
}

test('cambiar_evento manda solo lo que cambió, como la app', async () => {
  const { valor, llamadas } = await llamar('cambiar_evento', { evento: E1, titulo: 'Visita a Stripe HQ', lugar: '', notas: 'Llevar credencial', cupos: 5, tipo: 'visita' }, editando(evento()))
  assert.deepEqual(llamadas.map((l) => [l.nombre, metodo(l)]), [['eventos', 'select'], ['eventos', 'update']])
  assert.deepEqual(llamadas[0].pasos, [['select', ['*']], ['eq', ['id', E1]], ['maybeSingle', []]])
  assert.deepEqual(llamadas[1].pasos, [['update', [{ titulo: 'Visita a Stripe HQ', lugar: null, cupos: 5 }]], ['eq', ['id', E1]], ['select', ['*']], ['single', []]])
  assert.equal(valor.evento.titulo, 'Visita a Stripe HQ')
  assert.equal(valor.evento.cupos, 5)
  assert.equal(valor.evento.lugar, undefined)
})

test('cambiar_evento: si solo cambias el inicio, el término se corre con él (en California o en Chile)', async () => {
  // Dura 1 h 30: de 18:30 a 20:00 pasa a 19:00 a 20:30
  const california = await llamar('cambiar_evento', { evento: E1, inicio: '2027-01-12 19:00' }, editando(evento()))
  assert.deepEqual(california.llamadas[1].pasos[0], ['update', [{ inicio: '2027-01-13T03:00:00.000Z', fin: '2027-01-13T04:30:00.000Z' }]])
  assert.equal(california.valor.evento.empieza, '2027-01-12 19:00')
  // 19:00 de Chile en enero (UTC-3) es 22:00 UTC
  const chile = await llamar('cambiar_evento', { evento: E1, inicio: '2027-01-12 19:00', fin: '2027-01-12 20:00', zona: 'chile' }, editando(evento()))
  assert.deepEqual(chile.llamadas[1].pasos[0], ['update', [{ inicio: '2027-01-12T22:00:00.000Z', fin: '2027-01-12T23:00:00.000Z' }]])
  assert.equal(chile.valor.evento.empieza, '2027-01-12 19:00')
  // Las mismas horas que ya tenía no se mandan
  const igual = await llamar('cambiar_evento', { evento: E1, inicio: '2027-01-12 18:30', fin: '2027-01-12 20:00', titulo: 'Visita a Stripe' }, editando(evento()))
  assert.equal(igual.valor.sin_cambios, true)
  assert.equal(igual.llamadas.length, 1)
})

test('cambiar_evento: cupos y modo van juntos, y cerrar quita la lista de espera y el tema (lo hace la base)', async () => {
  const aParaTodos = await llamar('cambiar_evento', { evento: E1, modo: 'para_todos' }, editando(evento()))
  assert.deepEqual(aParaTodos.llamadas[1].pasos[0], ['update', [{ modo: 'para_todos', cupos: null }]])
  const aCupo = await llamar('cambiar_evento', { evento: E1, modo: 'con_cupo', cupos: 6 }, editando(evento({ modo: 'para_todos', cupos: null })))
  assert.deepEqual(aCupo.llamadas[1].pasos[0], ['update', [{ modo: 'con_cupo', cupos: 6 }]])
  const aCerrado = await llamar('cambiar_evento', { evento: E1, modo: 'cerrado' }, editando(evento({ tema: TEMA })))
  assert.deepEqual(aCerrado.llamadas[1].pasos[0], ['update', [{ modo: 'cerrado', cupos: null, tema: null }]])
})

test('cambiar_evento: el grupo solo se cambia mientras el evento es solo para ese grupo', async () => {
  const otro = '77777777-7777-4777-8777-777777777777'
  const cambia = await llamar('cambiar_evento', { evento: E1, primero_para: otro }, editando(evento({ tema: TEMA })))
  assert.deepEqual(cambia.llamadas[1].pasos[0], ['update', [{ tema: otro }]])
  const igual = await llamar('cambiar_evento', { evento: E1, primero_para: TEMA }, editando(evento({ tema: TEMA })))
  assert.equal(igual.valor.sin_cambios, true)
  const yaAbierto = await llamar('cambiar_evento', { evento: E1, primero_para: otro }, editando(evento({ tema: TEMA, abierto_en: '2027-01-11T10:00:00+00:00' })))
  assert.match(yaAbierto.texto, /ya es para todos o no tiene grupo/)
  const sinTema = await llamar('cambiar_evento', { evento: E1, primero_para: otro }, editando(evento()))
  assert.match(sinTema.texto, /ya es para todos o no tiene grupo/)
  const cerrado = await llamar('cambiar_evento', { evento: E1, modo: 'cerrado', primero_para: otro }, editando(evento({ tema: TEMA })))
  assert.match(cerrado.texto, /cerrado no puede ir primero/)
})

test('cambiar_evento: valida y cuenta lo que no se puede', async () => {
  const casos: [Record<string, unknown>, Record<string, unknown>, RegExp][] = [
    [{}, evento(), /No llegó nada que cambiar/],
    [{ titulo: ' ' }, evento(), /necesita un nombre/],
    [{ fin: '2027-01-12 18:00' }, evento(), /término tiene que ser después del inicio/],
    [{ inicio: '2027-01-12 21:00', fin: '2027-01-12 20:00' }, evento(), /término tiene que ser después del inicio/],
    [{ cupos: 3 }, evento({ modo: 'para_todos', cupos: null }), /Solo un evento con modo con_cupo lleva cupos/],
    [{ modo: 'con_cupo' }, evento({ modo: 'para_todos', cupos: null }), /necesita cupos, de 1 a 14/],
    [{ titulo: 'Nuevo' }, evento({ cancelado_en: '2027-01-11T10:00:00+00:00' }), /está cancelado/],
  ]
  for (const [args, original, mensaje] of casos) {
    const r = await llamar('cambiar_evento', { evento: E1, ...args }, editando(original))
    assert.equal(r.error, true, JSON.stringify(args))
    assert.match(r.texto, mensaje, JSON.stringify(args))
    assert.equal(delTipo(r.llamadas, 'eventos').filter((l) => metodo(l) === 'update').length, 0)
  }
  const noEsta = await llamar('cambiar_evento', { evento: E1, titulo: 'X' }, () => [])
  assert.match(noEsta.texto, /Ese evento no está en Puente/)
  // Quien no organiza: la base no deja cambiarlo (el update no toca ninguna fila)
  const ajeno = await llamar('cambiar_evento', { evento: E1, titulo: 'X' }, (l) => (l.tipo === 'tabla' && metodo(l) === 'select' ? [evento()] : []))
  assert.equal(ajeno.texto, 'Eso no está en Puente, o no lo puedes cambiar.')
})

// ---------- abrir_evento_a_todos ----------

test('abrir_evento_a_todos pone abierto_en, como abrirATodos en la app', async () => {
  const { valor, llamadas } = await llamar('abrir_evento_a_todos', { evento: E1 }, editando(evento({ tema: TEMA })))
  assert.deepEqual(llamadas[1].pasos, [['update', [{ abierto_en: AHORA.toISOString() }]], ['eq', ['id', E1]], ['select', ['*']], ['single', []]])
  assert.equal(valor.evento.id, E1)
  assert.equal(valor.evento.solo_para_ese_grupo, undefined)
  const yaAbierto = await llamar('abrir_evento_a_todos', { evento: E1 }, editando(evento({ tema: TEMA, abierto_en: '2027-01-11T10:00:00+00:00' })))
  assert.equal(yaAbierto.texto, 'Ese evento ya es para todos.')
  const sinTema = await llamar('abrir_evento_a_todos', { evento: E1 }, editando(evento()))
  assert.equal(sinTema.texto, 'Ese evento ya es para todos.')
})

// ---------- cancelar_evento ----------

test('cancelar_evento marca cancelado_en (no borra la fila), como la app', async () => {
  const { valor, llamadas } = await llamar('cancelar_evento', { evento: E1 }, editando(evento()))
  assert.deepEqual(llamadas[1].pasos, [['update', [{ cancelado_en: AHORA.toISOString() }]], ['eq', ['id', E1]], ['select', ['id']], ['single', []]])
  assert.equal(
    llamadas.some((l) => l.pasos.some(([m]) => m === 'delete')),
    false,
  )
  assert.deepEqual(valor, { listo: true, cancelado: { id: E1, titulo: 'Visita a Stripe' } })
})

test('cancelar_evento: no cancela lo que ya terminó ni lo que ya estaba cancelado', async () => {
  const paso = await llamar('cancelar_evento', { evento: E1 }, editando(evento({ inicio: '2027-01-10T19:00:00+00:00', fin: '2027-01-10T20:00:00+00:00' })))
  assert.equal(paso.texto, 'Ese evento ya terminó: no se cancela.')
  const cancelado = await llamar('cancelar_evento', { evento: E1 }, editando(evento({ cancelado_en: '2027-01-11T10:00:00+00:00' })))
  assert.equal(cancelado.texto, 'Ese evento ya estaba cancelado.')
  assert.equal(paso.llamadas.length + cancelado.llamadas.length, 2)
})

// ---------- sumar y sacar ----------

test('sumar_a_evento llama a sumar_a_evento con evento y persona, como la app', async () => {
  const { valor, llamadas } = await llamar('sumar_a_evento', { evento: E1, persona: BETO }, (l) => (l.tipo === 'tabla' ? [] : null))
  assert.deepEqual(llamadas[0].pasos, [['select', ['estado']], ['eq', ['evento', E1]], ['eq', ['persona', BETO]], ['maybeSingle', []]])
  assert.deepEqual(llamadas[1], { tipo: 'rpc', nombre: 'sumar_a_evento', args: { evento: E1, persona: BETO }, pasos: [] })
  assert.deepEqual(valor, { listo: true, evento: E1, persona: { id: BETO, nombre: 'Beto Díaz' }, estado: 'va' })
})

test('sumar_a_evento: quien ya va no se vuelve a sumar; quien espera sí', async () => {
  const yaVa = await llamar('sumar_a_evento', { evento: E1, persona: BETO }, (l) => (l.tipo === 'tabla' ? [{ estado: 'va' }] : null))
  assert.deepEqual(yaVa.valor, { listo: true, ya_iba: true, persona: { id: BETO, nombre: 'Beto Díaz' } })
  assert.equal(yaVa.llamadas.length, 1)
  const espera = await llamar('sumar_a_evento', { evento: E1, persona: BETO }, (l) => (l.tipo === 'tabla' ? [{ estado: 'espera' }] : null))
  assert.equal(delTipo(espera.llamadas, 'sumar_a_evento').length, 1)
})

test('sumar_a_evento y sacar_de_evento: quien no organiza lo oye de la base; la persona tiene que seguir en Puente', async () => {
  const noOrganiza = await llamar('sumar_a_evento', { evento: E1, persona: BETO }, (l) => (l.tipo === 'rpc' ? { error: { code: '42501', message: 'Solo quien organiza puede sumar gente.' } } : []))
  assert.equal(noOrganiza.texto, 'Solo quien organiza puede sumar gente.')
  const sacarNo = await llamar('sacar_de_evento', { evento: E1, persona: BETO }, () => ({ error: { code: '42501', message: 'Solo quien organiza puede sacar gente.' } }))
  assert.equal(sacarNo.texto, 'Solo quien organiza puede sacar gente.')
  for (const nombre of ['sumar_a_evento', 'sacar_de_evento']) {
    const fuera = await llamar(nombre, { evento: E1, persona: FUERA }, () => [])
    assert.match(fuera.texto, /Esa persona no está en Puente/)
    assert.equal(fuera.llamadas.length, 0)
  }
})

test('sacar_de_evento llama a sacar_de_evento', async () => {
  const { valor, llamadas } = await llamar('sacar_de_evento', { evento: E1, persona: BETO }, () => null)
  assert.deepEqual(llamadas, [{ tipo: 'rpc', nombre: 'sacar_de_evento', args: { evento: E1, persona: BETO }, pasos: [] }])
  assert.deepEqual(valor, { listo: true, evento: E1, persona: { id: BETO, nombre: 'Beto Díaz' } })
})

// ---------- ratos ocupados ----------

test('crear_rato_ocupado inserta titulo, inicio y fin (la base pone a la persona), con las horas en UTC', async () => {
  const responder: Responder = (l) => (l.nombre === 'ocupados' ? [{ id: RATO, persona: YO, titulo: 'Llamada', privado: false, inicio: '2027-01-13T17:00:00.000Z', fin: '2027-01-13T18:00:00.000Z' }] : [])
  const california = await llamar('crear_rato_ocupado', { titulo: ' Llamada ', inicio: '2027-01-13 09:00', fin: '2027-01-13 10:00' }, responder)
  assert.deepEqual(california.llamadas[0].pasos, [['insert', [{ titulo: 'Llamada', inicio: '2027-01-13T17:00:00.000Z', fin: '2027-01-13T18:00:00.000Z', privado: false }]], ['select', ['*']], ['single', []]])
  assert.deepEqual(california.valor, { listo: true, rato_ocupado: { id: RATO, titulo: 'Llamada', privado: false, empieza: '2027-01-13 09:00', termina: '2027-01-13 10:00' } })
  // En Chile, en enero: 09:00 es 12:00 UTC
  const chile = await llamar('crear_rato_ocupado', { titulo: 'Llamada', inicio: '2027-01-13 09:00', fin: '2027-01-13 10:00', zona: 'chile' }, responder)
  assert.deepEqual((chile.llamadas[0].pasos[0][1] as [{ inicio: string; fin: string }])[0], { titulo: 'Llamada', inicio: '2027-01-13T12:00:00.000Z', fin: '2027-01-13T13:00:00.000Z', privado: false })
})

test('crear_rato_ocupado con privado manda privado a la base y lo devuelve; la descripción dice qué ve el grupo', async () => {
  const { valor, llamadas } = await llamar('crear_rato_ocupado', { titulo: 'Terapia', inicio: '2027-01-13 09:00', fin: '2027-01-13 10:00', privado: true }, (l) =>
    l.nombre === 'ocupados' ? [{ id: RATO, persona: YO, titulo: 'Terapia', privado: true, inicio: '2027-01-13T17:00:00.000Z', fin: '2027-01-13T18:00:00.000Z' }] : [],
  )
  assert.equal((llamadas[0].pasos[0][1] as [{ privado: boolean }])[0].privado, true)
  assert.equal(valor.rato_ocupado.privado, true)
  const { descripcion } = herramientaDe('crear_rato_ocupado')
  assert.match(descripcion, /«Ocupado»/)
  assert.match(descripcion, /Entendido/)
  assert.ok(z.object(herramientaDe('crear_rato_ocupado').entrada).safeParse({ titulo: 'x', inicio: 'a', fin: 'b', privado: 'sí' }).success === false)
})

test('marcar_rato_privado cambia ocupados.privado de un rato tuyo (la política de la base deja solo los tuyos)', async () => {
  const { valor, llamadas } = await llamar('marcar_rato_privado', { rato: RATO, privado: true }, () => [{ id: RATO }])
  assert.deepEqual(llamadas[0].pasos, [['update', [{ privado: true }]], ['eq', ['id', RATO]], ['select', ['id']]])
  assert.deepEqual(valor, { listo: true, rato: RATO, privado: true })
  const quita = await llamar('marcar_rato_privado', { rato: RATO, privado: false }, () => [{ id: RATO }])
  assert.deepEqual(quita.llamadas[0].pasos[0], ['update', [{ privado: false }]])
  const ajeno = await llamar('marcar_rato_privado', { rato: RATO, privado: true }, () => [])
  assert.equal(ajeno.texto, 'No encontré ese rato ocupado entre los tuyos.')
  const malId = await llamar('marcar_rato_privado', { rato: 'abc', privado: true }, () => [])
  assert.match(malId.texto, /no es un id de un rato ocupado/)
  assert.equal(malId.llamadas.length, 0)
})

test('el encabezado sigue siendo verdad: ninguna herramienta de eventos toca Google Calendar', async () => {
  const fuente = (await import('node:fs')).readFileSync(new URL('./eventos.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(fuente, /ocupados_google|calendarios|privados_google|marcar_privado_google/)
})

test('crear_rato_ocupado: valida el título y las horas', async () => {
  const sinTitulo = await llamar('crear_rato_ocupado', { titulo: ' ', inicio: '2027-01-13 09:00', fin: '2027-01-13 10:00' }, () => [])
  assert.match(sinTitulo.texto, /qué haces en ese rato/)
  const alReves = await llamar('crear_rato_ocupado', { titulo: 'x', inicio: '2027-01-13 10:00', fin: '2027-01-13 09:00' }, () => [])
  assert.match(alReves.texto, /término tiene que ser después del inicio/)
  const malaHora = await llamar('crear_rato_ocupado', { titulo: 'x', inicio: 'mañana', fin: '2027-01-13 09:00' }, () => [])
  assert.match(malaHora.texto, /día y una hora como 2027-01-12 18:30/)
  assert.equal(sinTitulo.llamadas.length + alReves.llamadas.length + malaHora.llamadas.length, 0)
})

test('borrar_rato_ocupado borra por id; si no es tuyo o no existe, lo dice', async () => {
  const { valor, llamadas } = await llamar('borrar_rato_ocupado', { rato: RATO }, () => [{ id: RATO }])
  assert.deepEqual(llamadas[0].pasos, [['delete', []], ['eq', ['id', RATO]], ['select', ['id']]])
  assert.deepEqual(valor, { listo: true, rato: RATO })
  const noEsta = await llamar('borrar_rato_ocupado', { rato: RATO }, () => [])
  assert.equal(noEsta.texto, 'No encontré ese rato ocupado entre los tuyos.')
  const malId = await llamar('borrar_rato_ocupado', { rato: 'abc' }, () => [])
  assert.match(malId.texto, /no es un id de un rato ocupado/)
})

// ---------- notas de reunión ----------

const PASADO = evento({ id: E2, titulo: 'Almuerzo', inicio: '2027-01-10T19:00:00+00:00', fin: '2027-01-10T20:00:00+00:00', modo: 'para_todos', cupos: null })

function conNota(opciones: { fui?: boolean; antes?: Record<string, unknown> | null; filasAlCambiar?: unknown[]; insertar?: unknown }): Responder {
  return (l) => {
    if (l.nombre === 'eventos') return [PASADO]
    if (l.nombre === 'asistentes') return opciones.fui === false ? [] : [{ estado: 'va' }]
    if (l.nombre === 'notas_reunion') {
      if (metodo(l) === 'select') return opciones.antes ? [opciones.antes] : []
      if (metodo(l) === 'update') return opciones.filasAlCambiar ?? []
      return opciones.insertar ?? null
    }
    return []
  }
}

test('escribir_nota_de_reunion: primero cambia la tuya y, si no había, la crea (como la app)', async () => {
  const { valor, llamadas } = await llamar('escribir_nota_de_reunion', { evento: E2, aprendi: ' Hay que hablar con Ana ', sigue: 'Mandar el resumen' }, conNota({}))
  const nota = { aprendi: 'Hay que hablar con Ana', sigue: 'Mandar el resumen', escrita_en: AHORA.toISOString() }
  const deNotas = llamadas.filter((l) => l.nombre === 'notas_reunion')
  assert.deepEqual(deNotas.map(metodo), ['select', 'update', 'insert'])
  assert.deepEqual(deNotas[0].pasos, [['select', ['*']], ['eq', ['evento', E2]], ['eq', ['autor', YO]], ['maybeSingle', []]])
  assert.deepEqual(deNotas[1].pasos, [['update', [nota]], ['eq', ['evento', E2]], ['eq', ['autor', YO]], ['select', ['evento']]])
  assert.deepEqual(deNotas[2].pasos, [['insert', [{ evento: E2, autor: YO, ...nota }]]])
  assert.deepEqual(valor, { listo: true, evento: { id: E2, titulo: 'Almuerzo' }, nota: { aprendi: 'Hay que hablar con Ana', sigue: 'Mandar el resumen' } })
})

test('escribir_nota_de_reunion: si ya había una, la cambia sin crear otra y conserva lo que no mandas', async () => {
  const antes = { evento: E2, autor: YO, aprendi: 'Lo de antes', sigue: 'Seguir con Marta', escrita_en: '2027-01-10T21:00:00+00:00' }
  const { valor, llamadas } = await llamar('escribir_nota_de_reunion', { evento: E2, aprendi: 'Lo nuevo' }, conNota({ antes, filasAlCambiar: [{ evento: E2 }] }))
  const deNotas = llamadas.filter((l) => l.nombre === 'notas_reunion')
  assert.deepEqual(deNotas.map(metodo), ['select', 'update'])
  assert.deepEqual(deNotas[1].pasos[0], ['update', [{ aprendi: 'Lo nuevo', sigue: 'Seguir con Marta', escrita_en: AHORA.toISOString() }]])
  assert.deepEqual(valor.nota, { aprendi: 'Lo nuevo', sigue: 'Seguir con Marta' })
  // Un texto vacío borra ese campo
  const borra = await llamar('escribir_nota_de_reunion', { evento: E2, sigue: '' }, conNota({ antes, filasAlCambiar: [{ evento: E2 }] }))
  assert.deepEqual(borra.valor.nota, { aprendi: 'Lo de antes' })
})

test('escribir_nota_de_reunion: si justo otro intento la creó (23505), cambia la que quedó', async () => {
  let intentos = 0
  const { valor, llamadas } = await llamar('escribir_nota_de_reunion', { evento: E2, aprendi: 'Algo' }, (l) => {
    if (l.nombre === 'notas_reunion' && metodo(l) === 'update') return ++intentos === 1 ? [] : [{ evento: E2 }]
    if (l.nombre === 'notas_reunion' && metodo(l) === 'insert') return { error: { code: '23505', message: 'duplicate key' } }
    return conNota({})(l)
  })
  assert.equal(valor.listo, true)
  assert.deepEqual(llamadas.filter((l) => l.nombre === 'notas_reunion').map(metodo), ['select', 'update', 'insert', 'update'])
})

test('escribir_nota_de_reunion: solo después del evento y solo si fuiste, y no vacía', async () => {
  const futuro = await llamar('escribir_nota_de_reunion', { evento: E1, aprendi: 'x' }, (l) => (l.nombre === 'eventos' ? [evento()] : []))
  assert.match(futuro.texto, /todavía no termina/)
  const noFui = await llamar('escribir_nota_de_reunion', { evento: E2, aprendi: 'x' }, conNota({ fui: false }))
  assert.match(noFui.texto, /Solo escribe nota de reunión quien fue/)
  const vacia = await llamar('escribir_nota_de_reunion', { evento: E2, aprendi: '  ' }, conNota({}))
  assert.equal(vacia.texto, 'La nota no puede quedar vacía.')
  const nada = await llamar('escribir_nota_de_reunion', { evento: E2 }, conNota({}))
  assert.match(nada.texto, /qué aprendiste o qué sigue/)
  const cancelado = await llamar('escribir_nota_de_reunion', { evento: E2, aprendi: 'x' }, (l) => (l.nombre === 'eventos' ? [{ ...PASADO, cancelado_en: '2027-01-09T10:00:00+00:00' }] : []))
  assert.match(cancelado.texto, /está cancelado/)
  for (const r of [futuro, noFui, vacia, cancelado]) assert.equal(r.llamadas.filter((l) => l.nombre === 'notas_reunion' && ['update', 'insert'].includes(metodo(l) ?? '')).length, 0)
})
