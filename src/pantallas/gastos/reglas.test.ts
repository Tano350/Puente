// node --test src/pantallas/gastos/reglas.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MONTO_ALTO, pagadosSinParte, preguntarMonto, presentes } from './reglas.ts'

// ---------- Con quiénes parte "Entre quiénes" ----------
// "yo" paga y llega el 5 de enero; "b" llega el 10; "a" y "c" no pusieron fechas
const gente = [
  { id: 'yo', llega: '2027-01-05', vuelve: '2027-02-20' },
  { id: 'a', llega: null, vuelve: null },
  { id: 'b', llega: '2027-01-10', vuelve: '2027-01-30' },
  { id: 'c', llega: null, vuelve: null },
]
const todos = ['yo', 'a', 'b', 'c']

test('antes del viaje parte con todos, también con quien paga', () => {
  assert.deepEqual(presentes(gente, '2026-12-10'), todos)
})

test('después del viaje parte con todos', () => {
  assert.deepEqual(presentes(gente, '2027-03-01'), todos)
})

test('durante el viaje: quienes están allá y quienes no pusieron fechas', () => {
  assert.deepEqual(presentes(gente, '2027-01-07'), ['yo', 'a', 'c'])
  assert.deepEqual(presentes(gente, '2027-01-12'), todos)
  assert.deepEqual(presentes(gente, '2027-02-05'), ['yo', 'a', 'c'])
})

test('el día que llega o se va, cuenta como allá', () => {
  assert.deepEqual(presentes(gente, '2027-01-10'), todos)
  assert.deepEqual(presentes(gente, '2027-01-30'), todos)
})

test('si nadie puso fechas, son todos', () => {
  const sinFechas = gente.map((p) => ({ ...p, llega: null, vuelve: null }))
  assert.deepEqual(presentes(sinFechas, '2027-01-15'), todos)
})

test('antes del viaje, con 9 sin fechas y 5 con fechas, quedan marcados los 14', () => {
  const catorce = Array.from({ length: 14 }, (_, i) => (i < 5 ? { id: `p${i}`, llega: '2027-01-04', vuelve: '2027-02-28' } : { id: `p${i}`, llega: null, vuelve: null }))
  assert.equal(presentes(catorce, '2026-12-10').length, 14)
})

// ---------- ¿Lo escribiste en pesos? ----------
test('pregunta desde más de US$ 1.000', () => {
  assert.equal(MONTO_ALTO, 100_000)
  assert.equal(preguntarMonto(100_000), false)
  assert.equal(preguntarMonto(100_001), true)
  assert.equal(preguntarMonto(3_840), false)
  // Un arriendo escrito en pesos: 4.500.000
  assert.equal(preguntarMonto(450_000_000), true)
})

test('al editar, no pregunta si el monto sigue igual', () => {
  assert.equal(preguntarMonto(450_000_000, 450_000_000), false)
  assert.equal(preguntarMonto(475_000, 450_000_000), true)
  assert.equal(preguntarMonto(47_500, 450_000_000), false)
})

// ---------- Lo que pagaste sin tener parte ----------
test('pagados sin parte: compartidos que pagaste en que no tienes parte', () => {
  const gastos = [
    { id: 'airbnb', pagado_por: 'yo', division: 'iguales' },
    { id: 'cena', pagado_por: 'yo', division: 'iguales' },
    { id: 'bencina', pagado_por: 'otro', division: 'iguales' },
    { id: 'cafe', pagado_por: 'yo', division: 'solo' },
    { id: 'entradas', pagado_por: 'yo', division: 'exactos' },
  ]
  const partes = [
    { gasto: 'airbnb', persona: 'otro', monto: 5000 },
    { gasto: 'cena', persona: 'yo', monto: 2000 },
    { gasto: 'cena', persona: 'otro', monto: 2000 },
    { gasto: 'bencina', persona: 'otro', monto: 3000 },
    { gasto: 'cafe', persona: 'yo', monto: 450 },
    { gasto: 'entradas', persona: 'yo', monto: 0 },
    { gasto: 'entradas', persona: 'otro', monto: 9000 },
  ]
  assert.deepEqual(
    pagadosSinParte(gastos, partes, 'yo').map((g) => g.id),
    ['airbnb', 'entradas'],
  )
  // "otro" pagó la bencina y tiene parte en ella
  assert.deepEqual(pagadosSinParte(gastos, partes, 'otro'), [])
})

test('sin gastos, nada que explicar', () => {
  assert.deepEqual(pagadosSinParte([], [], 'yo'), [])
})
