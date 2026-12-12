import assert from 'node:assert/strict'
import test from 'node:test'
import { esYaMarcado, vistoHasta } from './pagos.ts'

const pago = (creado_en: string) => ({ creado_en })

test('Sin pagos a la vista, -infinity', () => {
  assert.equal(vistoHasta([]), '-infinity')
  assert.equal(vistoHasta(undefined), '-infinity')
})

test('El más nuevo, con sus microsegundos y tal como vino', () => {
  const pagos = [pago('2027-01-12T09:59:59.999999+00:00'), pago('2027-01-12T10:00:00.123456+00:00'), pago('2027-01-12T10:00:00.1234+00:00')]
  assert.equal(vistoHasta(pagos), '2027-01-12T10:00:00.123456+00:00')
})

test('La base acorta los ceros del final: igual se ordenan bien', () => {
  assert.equal(vistoHasta([pago('2027-01-12T10:00:00.5+00:00'), pago('2027-01-12T10:00:00.45+00:00')]), '2027-01-12T10:00:00.5+00:00')
  assert.equal(vistoHasta([pago('2027-01-12T10:00:00.05+00:00'), pago('2027-01-12T10:00:00+00:00')]), '2027-01-12T10:00:00.05+00:00')
  assert.equal(vistoHasta([pago('2027-01-12T10:00:00+00:00'), pago('2027-01-11T23:59:59.9+00:00')]), '2027-01-12T10:00:00+00:00')
})

test('Ya marcado se reconoce por la pista de la base', () => {
  assert.equal(esYaMarcado({ message: 'Ese pago ya está marcado.', code: '23505', hint: 'ya_marcado', details: '' }), true)
  assert.equal(esYaMarcado({ message: 'Esa persona no está en el grupo.', code: '22023', hint: '', details: '' }), false)
  assert.equal(esYaMarcado(new Error('Failed to fetch')), false)
  assert.equal(esYaMarcado(null), false)
})
