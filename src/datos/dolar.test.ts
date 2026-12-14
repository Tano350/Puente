// Pruebas del dólar en pesos: node --test src/datos/dolar.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { aDolares, dolarDelAñoAnterior, dolarDelDia, dolarRazonable, leerSerie, pedirAñoAnterior, repartirEnDolares } from './dolar.ts'

// Un pedazo de lo que entrega mindicador.cl, en el orden en que viene (el lunes 14 ya está publicado el viernes)
const RESPUESTA = {
  version: '1.7.0',
  codigo: 'dolar',
  serie: [
    { fecha: '2026-12-14T03:00:00.000Z', valor: 1031.2 },
    { fecha: '2026-12-11T03:00:00.000Z', valor: 1029.09 },
    { fecha: '2026-12-10T03:00:00.000Z', valor: 1024.18 },
    { fecha: '2026-06-15T04:00:00.000Z', valor: 940.5 },
  ],
}

test('lee la serie de mindicador.cl: el día y el valor en centavos de peso, del más nuevo al más viejo', () => {
  assert.deepEqual(leerSerie(RESPUESTA), [
    { fecha: '2026-12-14', centavos: 103120 },
    { fecha: '2026-12-11', centavos: 102909 },
    { fecha: '2026-12-10', centavos: 102418 },
    { fecha: '2026-06-15', centavos: 94050 },
  ])
})

test('lo que no se entiende se salta, y una respuesta sin serie da null', () => {
  assert.deepEqual(leerSerie({ serie: [{ fecha: 'ayer', valor: 1 }, { fecha: '2026-12-11T03:00:00.000Z', valor: '1029' }, { fecha: '2026-12-10T03:00:00.000Z', valor: 0 }, null] }), [])
  assert.deepEqual(leerSerie({ serie: [] }), [])
  // mindicador.cl a veces responde 200 con un error adentro: no es una serie vacía
  assert.equal(leerSerie({ error: '500 Internal Server Error', message: 'cursor id 1 not found', description: null }), null)
  assert.equal(leerSerie(null), null)
  assert.equal(leerSerie('error'), null)
  assert.equal(leerSerie({ mensaje: 'caído' }), null)
})

test('el dólar del día: el de ese día y, si no tiene, el del último día hábil anterior', () => {
  const serie = leerSerie(RESPUESTA) ?? []
  assert.deepEqual(dolarDelDia(serie, '2026-12-11'), { fecha: '2026-12-11', centavos: 102909 })
  // Sábado y domingo: el del viernes, no el del lunes que ya se publicó
  assert.deepEqual(dolarDelDia(serie, '2026-12-12'), { fecha: '2026-12-11', centavos: 102909 })
  assert.deepEqual(dolarDelDia(serie, '2026-12-13'), { fecha: '2026-12-11', centavos: 102909 })
  assert.deepEqual(dolarDelDia(serie, '2027-01-20'), { fecha: '2026-12-14', centavos: 103120 })
  // Antes de todo lo que hay, no hay dólar
  assert.equal(dolarDelDia(serie, '2026-01-02'), null)
  assert.equal(dolarDelDia([], '2026-12-11'), null)
})

test('a comienzos de año sirve el último dólar del año anterior; más adelante, no', () => {
  // El último dólar de 2026: el del miércoles 30 de diciembre
  const fin2026 = [
    { fecha: '2026-12-30', centavos: 94_010 },
    { fecha: '2026-12-29', centavos: 93_980 },
  ]
  const del30 = { fecha: '2026-12-30', centavos: 94_010 }
  assert.deepEqual(dolarDelAñoAnterior(fin2026, '2027-01-01'), del30)
  assert.deepEqual(dolarDelAñoAnterior(fin2026, '2027-01-04'), del30)
  // Una semana después todavía sirve; al octavo día, ya no
  assert.deepEqual(dolarDelAñoAnterior(fin2026, '2027-01-06'), del30)
  assert.equal(dolarDelAñoAnterior(fin2026, '2027-01-07'), null)
  // Si no se pudo traer 2027, un gasto de diciembre no toma el dólar de hace casi un año
  assert.equal(dolarDelAñoAnterior(fin2026, '2027-12-10'), null)
  assert.equal(dolarDelAñoAnterior([], '2027-01-02'), null)
  // La serie del año anterior se pide solo en los primeros días de enero
  assert.equal(pedirAñoAnterior('2027-01-01'), true)
  assert.equal(pedirAñoAnterior('2027-01-07'), true)
  assert.equal(pedirAñoAnterior('2027-01-08'), false)
  assert.equal(pedirAñoAnterior('2026-12-10'), false)
})

test('pesos a dólares, al centavo más cercano', () => {
  // $ 3.482.615 a $ 1.029,09 son US$ 3.384,17
  assert.equal(aDolares(3_482_615, 102_909), 338_417)
  assert.equal(aDolares(3_482_615, 100_000), 348_262)
  assert.equal(aDolares(45_000, 102_909), 4_373)
  // La mitad sube: $ 15 a $ 1.000 son 1,5 centavos
  assert.equal(aDolares(15, 100_000), 2)
  assert.equal(aDolares(14, 100_000), 1)
  // Montos grandes, sin perder centavos: $ 2.147.483.647 a $ 100 son US$ 21.474.836,47
  assert.equal(aDolares(2_147_483_647, 10_000), 2_147_483_647)
  assert.equal(aDolares(2_147_483_647, 102_909), 208_677_924)
})

test('el dólar a mano tiene que ser razonable', () => {
  assert.equal(dolarRazonable(102_909), true)
  assert.equal(dolarRazonable(10_000), true)
  assert.equal(dolarRazonable(1_000_000), true)
  assert.equal(dolarRazonable(100), false)
  assert.equal(dolarRazonable(102_900_900), false)
})

test('montos exactos en pesos: las partes en dólares suman justo el total', () => {
  // $ 100.000 + $ 50.000 a $ 1.000: US$ 100 y US$ 50
  assert.deepEqual(
    repartirEnDolares(
      [
        { persona: 'a', pesos: 100_000 },
        { persona: 'b', pesos: 50_000 },
      ],
      150_000,
      15_000,
      100_000,
    ),
    [
      { persona: 'a', pesos: 100_000, monto: 10_000 },
      { persona: 'b', pesos: 50_000, monto: 5_000 },
    ],
  )
  // Tres partes iguales de $ 10.000 a $ 1.029,09: US$ 29,15 en total; el centavo que sobra va a la primera
  const tres = repartirEnDolares(
    ['a', 'b', 'c'].map((persona) => ({ persona, pesos: 10_000 })),
    30_000,
    aDolares(30_000, 102_909),
    102_909,
  )
  assert.equal(aDolares(30_000, 102_909), 2_915)
  assert.deepEqual(
    tres.map((p) => p.monto),
    [972, 972, 971],
  )
  // Partes distintas: cada una cerca de lo suyo, y la suma es el total
  const partes = [
    { persona: 'a', pesos: 33_333 },
    { persona: 'b', pesos: 33_333 },
    { persona: 'c', pesos: 33_334 },
    { persona: 'd', pesos: 1 },
  ]
  const total = aDolares(100_001, 102_909)
  const repartidas = repartirEnDolares(partes, 100_001, total, 102_909)
  assert.equal(
    repartidas.reduce((s, p) => s + p.monto, 0),
    total,
  )
  for (const p of repartidas) assert.ok(Math.abs(p.monto - aDolares(p.pesos, 102_909)) <= 1)
  // Una parte en cero queda en cero
  assert.deepEqual(
    repartirEnDolares(
      [
        { persona: 'a', pesos: 45_000 },
        { persona: 'b', pesos: 0 },
      ],
      45_000,
      4_373,
      102_909,
    ).map((p) => p.monto),
    [4_373, 0],
  )
})

test('si los pesos todavía no suman el total, cada parte se pasa por separado', () => {
  assert.deepEqual(
    repartirEnDolares([{ persona: 'a', pesos: 45_000 }], 90_000, 8_746, 102_909),
    [{ persona: 'a', pesos: 45_000, monto: 4_373 }],
  )
})
