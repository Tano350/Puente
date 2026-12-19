// node --test api/_herramientas/gastos.test.ts
// Las herramientas de Gastos con una base de mentira: qué le piden a la base (la misma función o tabla que la app,
// con los mismos argumentos), qué devuelven y qué revisan antes de llamar. Nunca salen correos, fotos ni boletas.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Tables } from '../../src/datos/base.ts'
import { baseFalsa, contextoFalso, personaDePrueba, type Llamada } from '../_puente/falso.ts'
import type { Persona } from '../_puente/contexto.ts'
import { categoriaDe, comoSaldar, gastos, repartirIguales, saldos } from './gastos.ts'

type Gasto = Tables<'gastos'>
type Parte = Tables<'partes'>
type Pago = Tables<'pagos'>

// El grupo, en el orden de la app: tú, los que entraron por nombre (Ana, Diego) y al final quien no ha entrado.
// Ana llega después del 12 de enero; Zeta no puso fechas.
const YO = personaDePrueba()
const DIEGO = personaDePrueba({ id: 'p-diego', usuario: 'u-diego', correo: 'diego.soto@example.com', nombre: 'Diego Soto' })
const ANA = personaDePrueba({ id: 'p-ana', usuario: 'u-ana', correo: 'ana@example.com', nombre: 'Ana Ruiz', llega: '2027-01-20', vuelve: '2027-02-10' })
const ZETA = personaDePrueba({ id: 'p-zeta', usuario: null, correo: 'zeta.lopez@example.com', nombre: null, entro_en: null, bienvenida_en: null, llega: null, vuelve: null })
const GRUPO = [DIEGO, ZETA, YO, ANA]

const G1 = '11111111-1111-4111-8111-111111111111'
const G2 = '22222222-2222-4222-8222-222222222222'
const G3 = '33333333-3333-4333-8333-333333333333'

function gasto(cambios: Partial<Gasto>): Gasto {
  return {
    id: G1,
    titulo: 'Cena en Palo Alto',
    categoria: 'comida',
    monto: 9000,
    fecha: '2027-01-11',
    pagado_por: 'p-diego',
    division: 'iguales',
    boleta: null,
    boleta_por: null,
    creado_por: 'p-diego',
    creado_en: '2027-01-11T20:00:00.123456+00:00',
    cambiado_en: '2027-01-11T20:00:00.123456+00:00',
    borrado_en: null,
    pesos: null,
    dolar: null,
    dolar_a_mano: false,
    tema: null,
    ...cambios,
  }
}

const parte = (gasto: string, persona: string, monto: number, pesos: number | null = null): Parte => ({ gasto, persona, monto, pesos })

function pago(cambios: Partial<Pago>): Pago {
  return { id: 'pago-1', de: 'p-ana', a: 'p-diego', monto: 1000, marcado_por: 'p-ana', creado_en: '2027-01-12T10:00:00.654321+00:00', borrado_en: null, ...cambios }
}

type Datos = { temas?: { id: string; nombre: string; borrado_en: string | null }[]; gastos?: Gasto[]; partes?: Parte[]; pagos?: Pago[]; rendiciones?: Tables<'rendiciones'>[]; rpc?: Record<string, unknown> }

// Las tablas responden como la base: con los filtros eq/is/gte/in de la cadena aplicados
function base(datos: Datos = {}) {
  const tablas: Record<string, Record<string, unknown>[]> = { gastos: datos.gastos ?? [], partes: datos.partes ?? [], pagos: datos.pagos ?? [], rendiciones: datos.rendiciones ?? [], temas: datos.temas ?? [] }
  return baseFalsa((l: Llamada) => {
    if (l.tipo === 'rpc') return datos.rpc?.[l.nombre] ?? null
    let filas = tablas[l.nombre] ?? []
    for (const [metodo, args] of l.pasos) {
      const [col, valor] = args as [string, unknown]
      if (metodo === 'eq') filas = filas.filter((f) => f[col] === valor)
      if (metodo === 'is') filas = filas.filter((f) => f[col] === valor)
      if (metodo === 'gte') filas = filas.filter((f) => Date.parse(String(f[col])) >= Date.parse(String(valor)))
      if (metodo === 'in') filas = filas.filter((f) => (valor as unknown[]).includes(f[col]))
    }
    return filas
  })
}

// Lo que devuelve, como llega a Claude o ChatGPT: en JSON (lo undefined no viaja)
async function correr(nombre: string, args: Record<string, unknown>, b: ReturnType<typeof base>, yo: Persona = YO): Promise<any> {
  const h = gastos.find((t) => t.nombre === nombre)
  assert.ok(h, `falta la herramienta ${nombre}`)
  const valor = await h.correr(args as never, contextoFalso(b.base, { yo, personas: GRUPO }))
  return JSON.parse(JSON.stringify(valor))
}

// Lo que nunca sale: correos, fotos ni rutas de boletas
function sinPrivado(valor: unknown) {
  const texto = JSON.stringify(valor)
  assert.doesNotMatch(texto, /@|correo|foto|\.jpg|boletas\//i)
}

const rpcs = (llamadas: Llamada[]) => llamadas.filter((l) => l.tipo === 'rpc')
const tablas = (llamadas: Llamada[], nombre: string) => llamadas.filter((l) => l.tipo === 'tabla' && l.nombre === nombre)

// ---------- Las cuentas copiadas de la app ----------

test('repartirIguales: los centavos que sobran van a los primeros y la suma da exacta', () => {
  const partes = repartirIguales(10000, ['a', 'b', 'c'])
  assert.deepEqual(partes, [
    { persona: 'a', monto: 3334 },
    { persona: 'b', monto: 3333 },
    { persona: 'c', monto: 3333 },
  ])
  for (const [monto, n] of [[1, 3], [10001, 7], [99999, 14]]) {
    const suma = repartirIguales(monto, Array.from({ length: n }, (_, i) => `p${i}`)).reduce((s, p) => s + p.monto, 0)
    assert.equal(suma, monto)
  }
})

test('categoriaDe adivina como la app, sin fijarse en tildes', () => {
  assert.equal(categoriaDe('Uber al aeropuerto'), 'auto')
  assert.equal(categoriaDe('Café en Philz'), 'cafe')
  assert.equal(categoriaDe('Airbnb en SF'), 'alojamiento')
  assert.equal(categoriaDe('Regalo'), 'otro')
})

test('saldos y comoSaldar: lo que pagó menos su parte, con los pagos; los «solo» no cuentan', () => {
  const g = [gasto({}), gasto({ id: G2, division: 'solo', pagado_por: 'p-yo', creado_por: 'p-yo', monto: 500 })]
  const p = [parte(G1, 'p-yo', 3000), parte(G1, 'p-diego', 3000), parte(G1, 'p-ana', 3000), parte(G2, 'p-yo', 500)]
  const saldo = saldos(g, p, [pago({})], ['p-yo', 'p-diego', 'p-ana', 'p-zeta'])
  assert.deepEqual(saldo, { 'p-yo': -3000, 'p-diego': 5000, 'p-ana': -2000, 'p-zeta': 0 })
  const t = comoSaldar(saldo)
  assert.equal(t.reduce((s, x) => s + x.monto, 0), 5000)
  assert.deepEqual(comoSaldar({ a: 100, b: -50 }), [], 'si no cuadra, todavía no hay transferencias')
})

// ---------- Leer ----------

const LISTA: Datos = {
  gastos: [
    gasto({ boleta: `${G1}/aaaa.jpg`, boleta_por: 'p-diego' }),
    gasto({ id: G2, titulo: 'Café', categoria: 'cafe', monto: 500, fecha: '2027-01-10', division: 'solo', pagado_por: 'p-yo', creado_por: 'p-yo' }),
    gasto({ id: G3, titulo: 'Uber', categoria: 'auto', monto: 2000, fecha: '2027-01-10', pagado_por: 'p-diego', creado_por: 'p-diego' }),
  ],
  partes: [parte(G1, 'p-yo', 3000), parte(G1, 'p-diego', 3000), parte(G1, 'p-ana', 3000), parte(G2, 'p-yo', 500), parte(G3, 'p-diego', 1000), parte(G3, 'p-ana', 1000)],
  rendiciones: [{ gasto: G1, persona: 'p-yo', marcado_en: '2027-01-12T00:00:00Z' }],
}

test('ver_gastos: pide lo mismo que la app y devuelve cada gasto compacto, sin la boleta', async () => {
  const b = base(LISTA)
  const r = await correr('ver_gastos', { desde: '2027-01-01', hasta: '2027-01-31' }, b)
  assert.deepEqual(tablas(b.llamadas, 'gastos')[0].pasos, [
    ['select', ['*']],
    ['is', ['borrado_en', null]],
    ['gte', ['fecha', '2027-01-01']],
    ['lte', ['fecha', '2027-01-31']],
    ['order', ['fecha', { ascending: false }]],
    ['order', ['creado_en', { ascending: false }]],
  ])
  assert.deepEqual(tablas(b.llamadas, 'partes')[0].pasos, [['select', ['*']]])
  assert.deepEqual(tablas(b.llamadas, 'rendiciones')[0].pasos, [['select', ['*']]])
  assert.equal(r.cuantos, 3)
  const [cena, cafe, uber] = r.gastos
  assert.deepEqual(cena, {
    id: G1,
    titulo: 'Cena en Palo Alto',
    categoria: 'comida',
    fecha: '2027-01-11',
    monto_usd: 90,
    division: 'iguales',
    pagado_por: { id: 'p-diego', nombre: 'Diego Soto' },
    anotado_por: { id: 'p-diego', nombre: 'Diego Soto' },
    partes: [
      { id: 'p-yo', nombre: 'Josefa Pérez', monto_usd: 30 },
      { id: 'p-diego', nombre: 'Diego Soto', monto_usd: 30 },
      { id: 'p-ana', nombre: 'Ana Ruiz', monto_usd: 30 },
    ],
    mi_parte_usd: 30,
    conmigo: 'te_prestaron',
    conmigo_usd: 30,
    rendido: true,
    tiene_boleta: true,
    puedo_cambiar: false,
  })
  assert.equal(cafe.conmigo, 'solo_tuyo')
  assert.equal(cafe.partes, undefined)
  assert.equal(cafe.puedo_cambiar, true)
  assert.equal(uber.conmigo, 'no_participas')
  assert.deepEqual(r.totales, { gastaste_tu_usd: 35, gasto_el_grupo_usd: 110 })
  assert.deepEqual(r.vas_a_rendir, { gastos: 1, total_usd: 30, sin_boleta: 0 })
  sinPrivado(r)
})

const TEMAS = [
  { id: 'casa', nombre: 'Casa Palo Alto', borrado_en: null },
  { id: 'viejo', nombre: 'Uno borrado', borrado_en: '2027-01-11T00:00:00Z' },
]

test('ver_gastos: el grupo de cada gasto, y solo los de un grupo; uno borrado no se ve', async () => {
  const lista = [gasto({ tema: 'casa' }), gasto({ id: G2, titulo: 'Café', tema: 'viejo' }), gasto({ id: G3, titulo: 'Uber' })]
  const todos = await correr('ver_gastos', {}, base({ gastos: lista, temas: TEMAS }))
  assert.deepEqual(todos.gastos.map((g: any) => g.grupo), [{ id: 'casa', nombre: 'Casa Palo Alto' }, undefined, undefined])
  const deLaCasa = await correr('ver_gastos', { grupo: 'casa' }, base({ gastos: lista, temas: TEMAS }))
  assert.deepEqual(deLaCasa.gastos.map((g: any) => g.titulo), ['Cena en Palo Alto'])
  assert.deepEqual(deLaCasa.totales, { gastaste_tu_usd: 0, gasto_el_grupo_usd: 90 })
})

test('anotar_gasto y cambiar_gasto: el grupo va solo si llega, y vacío lo saca', async () => {
  const anotado = base({ temas: TEMAS, rpc: { anotar_gasto: gasto({ tema: 'casa', pagado_por: 'p-yo', creado_por: 'p-yo' }) } })
  const r = await correr('anotar_gasto', { titulo: 'Aseo', monto_usd: 90, entre: ['p-yo', 'p-diego'], grupo: 'casa' }, anotado)
  assert.equal((rpcs(anotado.llamadas)[0].args as any).grupo, 'casa')
  assert.deepEqual(r.gasto.grupo, { id: 'casa', nombre: 'Casa Palo Alto' })

  const antes = gasto({ tema: 'casa', creado_por: 'p-yo' })
  const partes = [parte(G1, 'p-yo', 4500), parte(G1, 'p-diego', 4500)]
  const manda = async (args: Record<string, unknown>) => {
    const b = base({ temas: TEMAS, gastos: [antes], partes, rpc: { cambiar_gasto: antes } })
    const valor = await correr('cambiar_gasto', { gasto: G1, ...args }, b)
    return { valor, args: rpcs(b.llamadas)[0]?.args as any }
  }
  // Otra cosa no toca el grupo; el mismo no cambia nada
  const titulo = await manda({ titulo: 'Cena de la casa' })
  assert.equal('grupo' in titulo.args || 'actualizar_grupo' in titulo.args, false)
  const mismo = await manda({ grupo: 'casa' })
  assert.equal(mismo.valor.sin_cambios, true)
  assert.equal(mismo.args, undefined)
  const otro = await manda({ grupo: 'fintech' })
  assert.deepEqual([otro.args.actualizar_grupo, otro.args.grupo], [true, 'fintech'])
  const ninguno = await manda({ grupo: '' })
  assert.deepEqual([ninguno.args.actualizar_grupo, 'grupo' in ninguno.args], [true, false])
})

test('ver_gastos: solo_conmigo, buscar sin tildes y límite', async () => {
  const conmigo = await correr('ver_gastos', { solo_conmigo: true }, base(LISTA))
  assert.deepEqual(
    conmigo.gastos.map((g: { id: string }) => g.id),
    [G1, G2],
  )
  const cafe = await correr('ver_gastos', { buscar: 'CAFE' }, base(LISTA))
  assert.deepEqual(
    cafe.gastos.map((g: { id: string }) => g.id),
    [G2],
  )
  const uno = await correr('ver_gastos', { limite: 1 }, base(LISTA))
  assert.equal(uno.cuantos, 3)
  assert.equal(uno.mostrados, 1)
  await assert.rejects(correr('ver_gastos', { desde: '2027-02-30' }, base(LISTA)), /2027-01-12/)
  await assert.rejects(correr('ver_gastos', { desde: '2027-02-01', hasta: '2027-01-01' }, base(LISTA)), /antes/)
})

const SALDOS: Datos = {
  gastos: [gasto({})],
  partes: [parte(G1, 'p-yo', 3000), parte(G1, 'p-diego', 3000), parte(G1, 'p-ana', 3000)],
  pagos: [pago({})],
}

test('ver_saldos: saldos, transferencias (las tuyas primero) y pagos marcados, como en Saldos', async () => {
  const b = base(SALDOS)
  const r = await correr('ver_saldos', {}, b)
  assert.deepEqual(tablas(b.llamadas, 'pagos')[0].pasos, [
    ['select', ['*']],
    ['is', ['borrado_en', null]],
    ['order', ['creado_en']],
  ])
  assert.deepEqual(tablas(b.llamadas, 'gastos')[0].pasos, [
    ['select', ['*']],
    ['is', ['borrado_en', null]],
    ['order', ['fecha', { ascending: false }]],
    ['order', ['creado_en', { ascending: false }]],
  ])
  assert.equal(r.mi_saldo_usd, -30)
  assert.equal(r.situacion, 'debes')
  assert.deepEqual(r.saldos, [
    { id: 'p-diego', nombre: 'Diego Soto', saldo_usd: 50 },
    { id: 'p-zeta', nombre: 'Zeta Lopez', saldo_usd: 0 },
    { id: 'p-ana', nombre: 'Ana Ruiz', saldo_usd: -20 },
    { id: 'p-yo', nombre: 'Josefa Pérez', saldo_usd: -30 },
  ])
  assert.deepEqual(r.por_saldar, [
    { de: { id: 'p-yo', nombre: 'Josefa Pérez' }, a: { id: 'p-diego', nombre: 'Diego Soto' }, monto_usd: 30, se_marca_con: 'marcar_pagado' },
    { de: { id: 'p-ana', nombre: 'Ana Ruiz' }, a: { id: 'p-diego', nombre: 'Diego Soto' }, monto_usd: 20 },
  ])
  assert.deepEqual(r.pagos_marcados, [
    {
      id: 'pago-1',
      de: { id: 'p-ana', nombre: 'Ana Ruiz' },
      a: { id: 'p-diego', nombre: 'Diego Soto' },
      monto_usd: 10,
      marcado_por: { id: 'p-ana', nombre: 'Ana Ruiz' },
      marcado_en: '2027-01-12 02:00',
      puedes_deshacer: false,
    },
  ])
  sinPrivado(r)
})

test('ver_saldos: a quien le deben le toca «Me pagó»', async () => {
  const r = await correr('ver_saldos', {}, base(SALDOS), DIEGO)
  assert.equal(r.situacion, 'te_deben')
  assert.deepEqual(
    r.por_saldar.map((x: { se_marca_con?: string }) => x.se_marca_con),
    ['marcar_recibido', 'marcar_recibido'],
  )
})

// ---------- Anotar ----------

const ANOTADO = gasto({ id: G3, titulo: 'Uber al aeropuerto', categoria: 'auto', monto: 10000, fecha: '2027-01-12', pagado_por: 'p-yo', creado_por: 'p-yo' })

test('anotar_gasto: como «Nuevo gasto», con id del dispositivo, entre los que están allá ese día y en partes iguales', async () => {
  const b = base({ rpc: { anotar_gasto: ANOTADO } })
  const r = await correr('anotar_gasto', { titulo: '  Uber al aeropuerto ', monto_usd: 100 }, b)
  const [llamada] = rpcs(b.llamadas)
  assert.equal(llamada.nombre, 'anotar_gasto')
  const { id, ...resto } = llamada.args as { id: string }
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  // Ana todavía no llega; Zeta no puso fechas, así que cuenta. Tú primero: te toca el centavo que sobra.
  assert.deepEqual(resto, {
    titulo: 'Uber al aeropuerto',
    categoria: 'auto',
    monto: 10000,
    fecha: '2027-01-12',
    pagado_por: 'p-yo',
    division: 'iguales',
    partes: [
      { persona: 'p-yo', monto: 3334 },
      { persona: 'p-diego', monto: 3333 },
      { persona: 'p-zeta', monto: 3333 },
    ],
  })
  assert.equal(r.listo, true)
  assert.equal(r.gasto.id, G3)
  assert.equal(r.gasto.conmigo, 'prestaste')
  assert.equal(r.gasto.conmigo_usd, 66.66)
  assert.equal(
    r.gasto.partes.reduce((s: number, p: { monto_usd: number }) => s + Math.round(p.monto_usd * 100), 0),
    10000,
  )
  sinPrivado(r)
})

test('anotar_gasto: entre quienes digas, en el orden de la lista, pagado por otro', async () => {
  const b = base({ rpc: { anotar_gasto: ANOTADO } })
  await correr('anotar_gasto', { titulo: 'Pizza', monto_usd: 10, fecha: '2027-01-11', pagado_por: 'p-diego', entre: ['p-ana', 'p-diego', 'p-yo'], categoria: 'otro' }, b)
  const args = rpcs(b.llamadas)[0].args as Record<string, unknown>
  assert.equal(args.categoria, 'otro')
  assert.equal(args.pagado_por, 'p-diego')
  assert.deepEqual(args.partes, [
    { persona: 'p-yo', monto: 334 },
    { persona: 'p-ana', monto: 333 },
    { persona: 'p-diego', monto: 333 },
  ])
})

test('anotar_gasto: montos exactos que suman el total; si no suman, no se anota', async () => {
  const b = base({ rpc: { anotar_gasto: ANOTADO } })
  await correr('anotar_gasto', { titulo: 'Super', monto_usd: 50.5, partes: [{ persona: 'p-diego', monto_usd: 20.25 }, { persona: 'p-yo', monto_usd: 30.25 }] }, b)
  const args = rpcs(b.llamadas)[0].args as Record<string, unknown>
  assert.equal(args.division, 'exactos')
  assert.equal(args.categoria, 'super')
  assert.deepEqual(args.partes, [
    { persona: 'p-yo', monto: 3025 },
    { persona: 'p-diego', monto: 2025 },
  ])

  const mal = base()
  await assert.rejects(
    correr('anotar_gasto', { titulo: 'Super', monto_usd: 50, division: 'exactos', partes: [{ persona: 'p-yo', monto_usd: 20 }] }, mal),
    /Las partes suman US\$ 20,00 y el gasto es de US\$ 50,00/,
  )
  await assert.rejects(correr('anotar_gasto', { titulo: 'Super', monto_usd: 50, division: 'exactos' }, mal), /partes/)
  await assert.rejects(correr('anotar_gasto', { titulo: 'Super', monto_usd: 50, division: 'iguales', partes: [{ persona: 'p-yo', monto_usd: 50 }] }, mal), /entre/)
  assert.equal(rpcs(mal.llamadas).length, 0)
})

test('anotar_gasto: más de US$ 1.000 pregunta por los pesos, hasta que lo confirman', async () => {
  const b = base({ rpc: { anotar_gasto: ANOTADO } })
  await assert.rejects(correr('anotar_gasto', { titulo: 'Airbnb', monto_usd: 1500, entre: ['p-yo', 'p-diego'] }, b), /pesos chilenos[\s\S]*monto_confirmado/)
  assert.equal(rpcs(b.llamadas).length, 0)
  await correr('anotar_gasto', { titulo: 'Airbnb', monto_usd: 1500, entre: ['p-yo', 'p-diego'], monto_confirmado: true }, b)
  assert.equal((rpcs(b.llamadas)[0].args as { monto: number }).monto, 150000)
  // US$ 1.000 justo no pregunta
  await correr('anotar_gasto', { titulo: 'Airbnb', monto_usd: 1000, entre: ['p-yo'] }, b)
  assert.equal(rpcs(b.llamadas).length, 2)
})

test('anotar_gasto: «solo mío» es entero tuyo y lo pagas tú', async () => {
  const b = base({ rpc: { anotar_gasto: gasto({ id: G2, division: 'solo', pagado_por: 'p-yo', creado_por: 'p-yo', monto: 450 }) } })
  const r = await correr('anotar_gasto', { titulo: 'Café', monto_usd: 4.5, division: 'solo', entre: ['p-diego'] }, b)
  const args = rpcs(b.llamadas)[0].args as Record<string, unknown>
  assert.equal(args.division, 'solo')
  assert.equal(args.pagado_por, 'p-yo')
  assert.deepEqual(args.partes, [{ persona: 'p-yo', monto: 450 }])
  assert.equal(r.gasto.conmigo, 'solo_tuyo')
  await assert.rejects(correr('anotar_gasto', { titulo: 'Café', monto_usd: 4.5, division: 'solo', pagado_por: 'p-diego' }, base()), /lo pagas tú/)
})

test('anotar_gasto: revisa la entrada antes de llamar a la base', async () => {
  const b = base()
  const casos: [Record<string, unknown>, RegExp][] = [
    [{ titulo: '   ', monto_usd: 10 }, /título/],
    [{ titulo: 'Taxi', monto_usd: 0 }, /mayor que cero/],
    [{ titulo: 'Taxi', monto_usd: 10.123 }, /dos decimales/],
    [{ titulo: 'Taxi', monto_usd: 30_000_000 }, /no cabe/],
    [{ titulo: 'Taxi', monto_usd: 10, fecha: '12-01-2027' }, /2027-01-12/],
    [{ titulo: 'Taxi', monto_usd: 10, entre: ['p-otro'] }, /p-otro no es nadie del grupo/],
    [{ titulo: 'Taxi', monto_usd: 10, entre: ['p-yo', 'p-yo'] }, /repetida/],
    [{ titulo: 'Taxi', monto_usd: 10, entre: [] }, /al menos una persona/],
    [{ titulo: 'Taxi', monto_usd: 10, pagado_por: 'p-otro' }, /Quien pagó/],
  ]
  for (const [args, error] of casos) await assert.rejects(correr('anotar_gasto', args, b), error, JSON.stringify(args))
  assert.equal(rpcs(b.llamadas).length, 0)
})

test('anotar_gasto: los errores de la base llegan tal cual', async () => {
  const b = base({ rpc: { anotar_gasto: { error: { code: '22023', message: 'Quien pagó no está en el grupo.' } } } })
  await assert.rejects(correr('anotar_gasto', { titulo: 'Taxi', monto_usd: 10, entre: ['p-yo'] }, b), (e: { code?: string }) => e.code === '22023')
})

// El mismo «Uber al aeropuerto» de arriba, anotado por ti hace 2 minutos («ahora» son las 18:00 en UTC)
const YA_ANOTADO: Datos = {
  gastos: [gasto({ id: G2, titulo: 'Uber al aeropuerto', categoria: 'auto', monto: 10000, fecha: '2027-01-12', pagado_por: 'p-yo', creado_por: 'p-yo', creado_en: '2027-01-12T17:58:00.000000+00:00' })],
  partes: [parte(G2, 'p-yo', 3334), parte(G2, 'p-diego', 3333), parte(G2, 'p-zeta', 3333)],
  rpc: { anotar_gasto: ANOTADO },
}

test('anotar_gasto: si Claude lo repite, no queda dos veces; con otro_igual: true, sí', async () => {
  const b = base(YA_ANOTADO)
  const r = await correr('anotar_gasto', { titulo: 'Uber al aeropuerto', monto_usd: 100 }, b)
  assert.equal(rpcs(b.llamadas).length, 0)
  assert.deepEqual(tablas(b.llamadas, 'gastos')[0].pasos, [
    ['select', ['*']],
    ['eq', ['creado_por', 'p-yo']],
    ['eq', ['monto', 10000]],
    ['eq', ['fecha', '2027-01-12']],
    ['is', ['borrado_en', null]],
    ['gte', ['creado_en', '2027-01-12T17:50:00.000Z']],
    ['order', ['creado_en', { ascending: false }]],
  ])
  assert.deepEqual(tablas(b.llamadas, 'partes')[0].pasos, [
    ['select', ['*']],
    ['in', ['gasto', [G2]]],
  ])
  assert.equal(r.listo, true)
  assert.equal(r.ya_estaba, true)
  assert.equal(r.gasto.id, G2)
  assert.equal(r.gasto.monto_usd, 100)
  assert.match(r.nota, /hace 2 minutos[\s\S]*otro_igual: true/)
  sinPrivado(r)

  const otra = base(YA_ANOTADO)
  const r2 = await correr('anotar_gasto', { titulo: 'Uber al aeropuerto', monto_usd: 100, otro_igual: true }, otra)
  assert.equal(rpcs(otra.llamadas).length, 1)
  assert.equal(tablas(otra.llamadas, 'gastos').length, 0)
  assert.equal(r2.gasto.id, G3)
  assert.equal(r2.ya_estaba, undefined)
})

test('anotar_gasto: no lo frena uno igual de hace más de 10 minutos, eliminado, anotado por otro o con otras partes', async () => {
  const [igual] = YA_ANOTADO.gastos ?? []
  const casos: [string, Datos][] = [
    ['de hace 11 minutos', { ...YA_ANOTADO, gastos: [{ ...igual, creado_en: '2027-01-12T17:49:00.000000+00:00' }] }],
    ['eliminado', { ...YA_ANOTADO, gastos: [{ ...igual, borrado_en: '2027-01-12T17:59:00.000000+00:00' }] }],
    ['anotado por Diego', { ...YA_ANOTADO, gastos: [{ ...igual, creado_por: 'p-diego' }] }],
    ['con otras partes', { ...YA_ANOTADO, partes: [parte(G2, 'p-yo', 5000), parte(G2, 'p-diego', 5000)] }],
  ]
  for (const [caso, datos] of casos) {
    const b = base(datos)
    const r = await correr('anotar_gasto', { titulo: 'Uber al aeropuerto', monto_usd: 100 }, b)
    assert.equal(rpcs(b.llamadas).length, 1, caso)
    assert.equal(r.gasto.id, G3, caso)
    assert.equal(r.ya_estaba, undefined, caso)
  }
})

// ---------- Cambiar ----------

// Una cena de US$ 100 entre tú, Diego y Zeta, donde el centavo que sobra quedó en Zeta
const CENA: Datos = {
  gastos: [gasto({ monto: 10000, pagado_por: 'p-yo', creado_por: 'p-yo' })],
  partes: [parte(G1, 'p-yo', 3333), parte(G1, 'p-diego', 3333), parte(G1, 'p-zeta', 3334)],
  rpc: { cambiar_gasto: gasto({ titulo: 'Almuerzo', monto: 10000, pagado_por: 'p-yo', creado_por: 'p-yo' }) },
}

test('cambiar_gasto: manda todo junto, como «Editar»; mismas personas y total conservan sus partes', async () => {
  const b = base(CENA)
  const r = await correr('cambiar_gasto', { gasto: G1, titulo: 'Almuerzo' }, b)
  assert.deepEqual(tablas(b.llamadas, 'gastos')[0].pasos, [
    ['select', ['*']],
    ['eq', ['id', G1]],
    ['maybeSingle', []],
  ])
  assert.deepEqual(tablas(b.llamadas, 'partes')[0].pasos, [
    ['select', ['*']],
    ['eq', ['gasto', G1]],
  ])
  const [llamada] = rpcs(b.llamadas)
  assert.equal(llamada.nombre, 'cambiar_gasto')
  // La categoría sigue al título (no la habían elegido a mano)
  assert.deepEqual(llamada.args, {
    gasto: G1,
    titulo: 'Almuerzo',
    categoria: 'comida',
    monto: 10000,
    fecha: '2027-01-11',
    pagado_por: 'p-yo',
    division: 'iguales',
    partes: [
      { persona: 'p-yo', monto: 3333 },
      { persona: 'p-diego', monto: 3333 },
      { persona: 'p-zeta', monto: 3334 },
    ],
  })
  assert.equal(r.gasto.titulo, 'Almuerzo')
  sinPrivado(r)
})

test('cambiar_gasto: otro monto en partes iguales se vuelve a dividir entre los mismos', async () => {
  const b = base(CENA)
  await correr('cambiar_gasto', { gasto: G1, monto_usd: 60.01 }, b)
  assert.deepEqual((rpcs(b.llamadas)[0].args as { partes: unknown }).partes, [
    { persona: 'p-yo', monto: 2001 },
    { persona: 'p-diego', monto: 2000 },
    { persona: 'p-zeta', monto: 2000 },
  ])
})

test('cambiar_gasto: sin cambios no llama a la base; la categoría elegida a mano se queda', async () => {
  const b = base(CENA)
  const r = await correr('cambiar_gasto', { gasto: G1, titulo: 'Cena en Palo Alto', monto_usd: 100 }, b)
  assert.equal(r.sin_cambios, true)
  assert.equal(rpcs(b.llamadas).length, 0)

  const aMano = base({ ...CENA, gastos: [gasto({ monto: 10000, categoria: 'entrada', pagado_por: 'p-yo', creado_por: 'p-yo' })] })
  await correr('cambiar_gasto', { gasto: G1, titulo: 'Pizza' }, aMano)
  assert.equal((rpcs(aMano.llamadas)[0].args as { categoria: string }).categoria, 'entrada')
})

test('cambiar_gasto: la pregunta por los pesos solo si el monto cambia', async () => {
  const caro = { ...CENA, gastos: [gasto({ monto: 150000, pagado_por: 'p-yo', creado_por: 'p-yo' })], partes: [parte(G1, 'p-yo', 75000), parte(G1, 'p-diego', 75000)] }
  const b = base(caro)
  await correr('cambiar_gasto', { gasto: G1, titulo: 'Hotel' }, b)
  assert.equal(rpcs(b.llamadas).length, 1, 'el monto no cambió: no pregunta')
  await assert.rejects(correr('cambiar_gasto', { gasto: G1, monto_usd: 1600 }, base(caro)), /pesos chilenos/)
  const confirmado = base(caro)
  await correr('cambiar_gasto', { gasto: G1, monto_usd: 1600, monto_confirmado: true }, confirmado)
  assert.equal((rpcs(confirmado.llamadas)[0].args as { monto: number }).monto, 160000)
})

test('cambiar_gasto: montos exactos tienen que sumar el total nuevo', async () => {
  const exactos = { ...CENA, gastos: [gasto({ monto: 5000, division: 'exactos', pagado_por: 'p-yo', creado_por: 'p-yo' })], partes: [parte(G1, 'p-yo', 1000), parte(G1, 'p-diego', 4000)] }
  const b = base(exactos)
  await assert.rejects(correr('cambiar_gasto', { gasto: G1, monto_usd: 60 }, b), /suman US\$ 50,00 y el gasto es de US\$ 60,00/)
  await assert.rejects(correr('cambiar_gasto', { gasto: G1, division: 'exactos', entre: ['p-yo'] }, base(CENA)), /partes/)
  await correr('cambiar_gasto', { gasto: G1, monto_usd: 60, partes: [{ persona: 'p-diego', monto_usd: 45 }, { persona: 'p-yo', monto_usd: 15 }] }, b)
  const args = rpcs(b.llamadas)[0].args as Record<string, unknown>
  assert.equal(args.division, 'exactos')
  assert.deepEqual(args.partes, [
    { persona: 'p-yo', monto: 1500 },
    { persona: 'p-diego', monto: 4500 },
  ])
})

// Un Airbnb anotado en la app en pesos: $ 300.000 a un dólar de $ 950,00 son US$ 315,79
const EN_PESOS = { pesos: 300_000, dolar: 950, dolar_a_mano: false }
const AIRBNB: Datos = {
  gastos: [gasto({ titulo: 'Airbnb', categoria: 'alojamiento', monto: 31579, pagado_por: 'p-yo', creado_por: 'p-yo', ...EN_PESOS })],
  partes: [parte(G1, 'p-yo', 15790), parte(G1, 'p-diego', 15789)],
  rpc: { cambiar_gasto: gasto({ titulo: 'Airbnb en SF', categoria: 'alojamiento', monto: 31579, pagado_por: 'p-yo', creado_por: 'p-yo', ...EN_PESOS }) },
}

test('ver_gastos y cambiar_gasto: un gasto en pesos muestra sus pesos y su dólar', async () => {
  const r = await correr('ver_gastos', {}, base(AIRBNB))
  const [g] = r.gastos
  assert.equal(g.monto_usd, 315.79)
  assert.equal(g.monto_clp, 300000)
  assert.equal(g.dolar_clp, 950)
  assert.equal(g.dolar_a_mano, false)
  // Uno en dólares no trae nada de pesos
  const [cena] = (await correr('ver_gastos', {}, base(CENA))).gastos
  assert.equal('monto_clp' in cena, false)
})

test('cambiar_gasto: en uno en pesos, cambiar otra cosa conserva los pesos y el dólar', async () => {
  const b = base(AIRBNB)
  const r = await correr('cambiar_gasto', { gasto: G1, titulo: 'Airbnb en SF' }, b)
  const args = rpcs(b.llamadas)[0].args as Record<string, unknown>
  assert.equal(args.pesos, 300000)
  assert.equal(args.dolar, 950)
  assert.equal(args.dolar_a_mano, false)
  assert.deepEqual(args.partes, [
    { persona: 'p-yo', monto: 15790 },
    { persona: 'p-diego', monto: 15789 },
  ])
  assert.equal(r.gasto.monto_clp, 300000)
  assert.equal(r.nota, undefined)
})

test('cambiar_gasto: en montos exactos en pesos, cada parte conserva sus pesos si no cambia', async () => {
  const exactos: Datos = {
    ...AIRBNB,
    gastos: [gasto({ titulo: 'Airbnb', categoria: 'alojamiento', monto: 31579, division: 'exactos', pagado_por: 'p-yo', creado_por: 'p-yo', ...EN_PESOS })],
    partes: [parte(G1, 'p-yo', 21053, 200_000), parte(G1, 'p-diego', 10526, 100_000)],
  }
  const b = base(exactos)
  await correr('cambiar_gasto', { gasto: G1, titulo: 'Airbnb en SF' }, b)
  const args = rpcs(b.llamadas)[0].args as Record<string, unknown>
  assert.equal(args.pesos, 300000)
  assert.deepEqual(args.partes, [
    { persona: 'p-yo', monto: 21053, pesos: 200000 },
    { persona: 'p-diego', monto: 10526, pesos: 100000 },
  ])
  // Con otras partes ya no se saben sus pesos: queda en dólares
  const otras = base(exactos)
  const r = await correr('cambiar_gasto', { gasto: G1, partes: [{ persona: 'p-yo', monto_usd: 157.9 }, { persona: 'p-diego', monto_usd: 157.89 }] }, otras)
  const sin = rpcs(otras.llamadas)[0].args as Record<string, unknown>
  assert.equal('pesos' in sin, false)
  assert.deepEqual(sin.partes, [
    { persona: 'p-yo', monto: 15790 },
    { persona: 'p-diego', monto: 15789 },
  ])
  assert.match(r.nota, /queda solo en dólares/)
})

test('cambiar_gasto: si cambia el monto, el gasto en pesos queda solo en dólares y lo dice', async () => {
  const b = base(AIRBNB)
  const r = await correr('cambiar_gasto', { gasto: G1, monto_usd: 320 }, b)
  const args = rpcs(b.llamadas)[0].args as Record<string, unknown>
  assert.equal(args.monto, 32000)
  assert.equal('pesos' in args, false)
  assert.equal('dolar' in args, false)
  assert.match(r.nota, /pesos chilenos[\s\S]*solo en dólares/)
})

test('cambiar_gasto: un gasto que no está, o eliminado, no se cambia', async () => {
  await assert.rejects(correr('cambiar_gasto', { gasto: G2, titulo: 'X' }, base(CENA)), /No encontré ese gasto/)
  const eliminado = base({ ...CENA, gastos: [gasto({ borrado_en: '2027-01-12T00:00:00Z' })] })
  await assert.rejects(correr('cambiar_gasto', { gasto: G1, titulo: 'X' }, eliminado), /No encontré ese gasto/)
  assert.equal(rpcs(eliminado.llamadas).length, 0)
})

// ---------- Eliminar y devolver ----------

test('borrar_gasto y devolver_gasto: las mismas funciones de la base, con el id', async () => {
  const b = base(CENA)
  const r = await correr('borrar_gasto', { gasto: G1 }, b)
  assert.deepEqual(rpcs(b.llamadas), [{ tipo: 'rpc', nombre: 'borrar_gasto', args: { gasto: G1 }, pasos: [] }])
  assert.deepEqual(r.gasto, { id: G1, titulo: 'Cena en Palo Alto', monto_usd: 100 })
  await assert.rejects(correr('borrar_gasto', { gasto: G2 }, base(CENA)), /No encontré ese gasto/)

  const eliminado = base({ ...CENA, gastos: [gasto({ borrado_en: '2027-01-12T00:00:00Z' })] })
  const devuelto = await correr('devolver_gasto', { gasto: G1 }, eliminado)
  assert.deepEqual(rpcs(eliminado.llamadas), [{ tipo: 'rpc', nombre: 'devolver_gasto', args: { gasto: G1 }, pasos: [] }])
  assert.equal(devuelto.listo, true)

  const noEliminado = base(CENA)
  const igual = await correr('devolver_gasto', { gasto: G1 }, noEliminado)
  assert.match(igual.nota, /no estaba eliminado/)
  assert.equal(rpcs(noEliminado.llamadas).length, 0)
})

// ---------- Saldar ----------

const PAGO_NUEVO = pago({ id: 'pago-2', de: 'p-yo', a: 'p-diego', monto: 3000, marcado_por: 'p-yo', creado_en: '2027-01-12T18:00:00.000001+00:00' })

test('marcar_pagado: la transferencia entera de «Cómo saldar», con el último pago a la vista', async () => {
  const b = base({ ...SALDOS, rpc: { marcar_pagado: PAGO_NUEVO } })
  const r = await correr('marcar_pagado', { a: 'p-diego', monto_usd: 30 }, b)
  assert.deepEqual(rpcs(b.llamadas), [
    { tipo: 'rpc', nombre: 'marcar_pagado', args: { a: 'p-diego', monto: 3000, visto_hasta: '2027-01-12T10:00:00.654321+00:00' }, pasos: [] },
  ])
  assert.deepEqual(r.pago, { id: 'pago-2', de: { id: 'p-yo', nombre: 'Josefa Pérez' }, a: { id: 'p-diego', nombre: 'Diego Soto' }, monto_usd: 30, marcado_en: '2027-01-12 10:00' })
  assert.match(r.aviso, /Diego Soto/)
  sinPrivado(r)
})

test('marcar_pagado: revisa a quién y cuánto antes de marcar', async () => {
  const b = base({ ...SALDOS, rpc: { marcar_pagado: PAGO_NUEVO } })
  await assert.rejects(correr('marcar_pagado', { a: 'p-diego', monto_usd: 25 }, b), /US\$ 30,00/)
  await assert.rejects(correr('marcar_pagado', { a: 'p-ana' }, b), /no le debes nada a Ana Ruiz/)
  await assert.rejects(correr('marcar_pagado', { a: 'p-yo' }, b), /a ti/)
  await assert.rejects(correr('marcar_pagado', { a: 'p-sacada' }, b), /no está en el grupo/)
  assert.equal(rpcs(b.llamadas).length, 0)
})

test('marcar_pagado: si ya estaba marcado (pista ya_marcado), lo dice', async () => {
  const b = base({ ...SALDOS, rpc: { marcar_pagado: { error: { code: '23505', message: 'Ese pago ya está marcado.', hint: 'ya_marcado' } } } })
  await assert.rejects(correr('marcar_pagado', { a: 'p-diego' }, b), /ya estaba marcada/)
})

test('marcar_recibido: «Me pagó», desde quien recibe; sin pagos a la vista, -infinity', async () => {
  const datos: Datos = { gastos: SALDOS.gastos, partes: SALDOS.partes, rpc: { marcar_recibido: pago({ id: 'pago-3', de: 'p-yo', a: 'p-diego', monto: 3000, marcado_por: 'p-diego' }) } }
  const b = base(datos)
  const r = await correr('marcar_recibido', { de: 'p-yo' }, b, DIEGO)
  assert.deepEqual(rpcs(b.llamadas), [{ tipo: 'rpc', nombre: 'marcar_recibido', args: { de: 'p-yo', monto: 3000, visto_hasta: '-infinity' }, pasos: [] }])
  assert.equal(r.pago.id, 'pago-3')
  assert.match(r.aviso, /Josefa Pérez/)
  await assert.rejects(correr('marcar_recibido', { de: 'p-zeta' }, base(datos), DIEGO), /no te debe nada/)
  await assert.rejects(correr('marcar_recibido', { de: 'p-yo', monto_usd: 31 }, base(datos), DIEGO), /US\$ 30,00/)
})

test('deshacer_pago: la función de la base con el id; uno que no está o ya deshecho, no', async () => {
  const mio = pago({ id: 'pago-2', de: 'p-yo', marcado_por: 'p-yo' })
  const b = base({ pagos: [mio] })
  const r = await correr('deshacer_pago', { pago: 'pago-2' }, b)
  assert.deepEqual(tablas(b.llamadas, 'pagos')[0].pasos, [
    ['select', ['*']],
    ['eq', ['id', 'pago-2']],
    ['maybeSingle', []],
  ])
  assert.deepEqual(rpcs(b.llamadas), [{ tipo: 'rpc', nombre: 'deshacer_pago', args: { pago: 'pago-2' }, pasos: [] }])
  assert.deepEqual(r.pago, { id: 'pago-2', de: { id: 'p-yo', nombre: 'Josefa Pérez' }, a: { id: 'p-diego', nombre: 'Diego Soto' }, monto_usd: 10 })
  await assert.rejects(correr('deshacer_pago', { pago: 'pago-9' }, b), /No encontré ese pago/)
  await assert.rejects(correr('deshacer_pago', { pago: 'pago-2' }, base({ pagos: [{ ...mio, borrado_en: '2027-01-12T00:00:00Z' }] })), /ya estaba deshecho/)
})

// ---------- Rendir ----------

test('rendir: marca con upsert y desmarca con delete, como la app; solo gastos con tu parte', async () => {
  const b = base(LISTA)
  const r = await correr('rendir', { gasto: G1, rendido: true }, b)
  assert.deepEqual(tablas(b.llamadas, 'rendiciones')[0].pasos, [['upsert', [{ gasto: G1 }, { onConflict: 'gasto,persona', ignoreDuplicates: true }]]])
  assert.deepEqual(r, { listo: true, gasto: { id: G1, titulo: 'Cena en Palo Alto' }, rendido: true, rindes_usd: 30 })

  const fuera = base(LISTA)
  await correr('rendir', { gasto: G1, rendido: false }, fuera)
  assert.deepEqual(tablas(fuera.llamadas, 'rendiciones')[0].pasos, [
    ['delete', []],
    ['eq', ['gasto', G1]],
  ])

  const sinParte = base(LISTA)
  await assert.rejects(correr('rendir', { gasto: G3, rendido: true }, sinParte), /No tienes parte/)
  assert.equal(tablas(sinParte.llamadas, 'rendiciones').length, 0)
  // Un «solo mío» se rinde entero
  const solo = await correr('rendir', { gasto: G2, rendido: true }, base(LISTA))
  assert.equal(solo.rindes_usd, 5)
})

// ---------- Las herramientas ----------

test('las herramientas de gastos: nombres, tipos y descripciones', () => {
  const tipos = Object.fromEntries(gastos.map((h) => [h.nombre, h.tipo]))
  assert.deepEqual(tipos, {
    ver_gastos: 'leer',
    ver_saldos: 'leer',
    anotar_gasto: 'cambiar',
    cambiar_gasto: 'cambiar',
    borrar_gasto: 'borrar',
    devolver_gasto: 'cambiar',
    marcar_pagado: 'cambiar',
    marcar_recibido: 'cambiar',
    deshacer_pago: 'borrar',
    rendir: 'cambiar',
  })
  for (const h of gastos) {
    assert.match(h.nombre, /^[a-z][a-z_]+$/)
    assert.ok(h.titulo.length <= 40, h.nombre)
    assert.ok(h.descripcion.length > 40, h.nombre)
  }
})
