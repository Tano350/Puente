// Pruebas de los montos: node --test src/datos/plata.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cambiarIdioma } from './idioma.ts'
import { aCentavos, aPesos, cifraDolar, cifraPesos, plata, plataPesos, valorDolar } from './plata.ts'

test('plata en español y en inglés', () => {
  cambiarIdioma('es')
  assert.equal(plata(8400), 'US$ 84,00')
  assert.equal(plata(123456), 'US$ 1.234,56')
  assert.equal(plata(-5), '-US$ 0,05')
  cambiarIdioma('en')
  assert.equal(plata(8400), 'US$84.00')
  assert.equal(plata(123456789), 'US$1,234,567.89')
  assert.equal(plata(-5), '-US$0.05')
  cambiarIdioma('es')
})

test('montos escritos de distintas formas', () => {
  const casos: [string, number | null][] = [
    ['84', 8400],
    ['84,5', 8450],
    ['84,50', 8450],
    ['84.50', 8450],
    ['84.5', 8450],
    ['1.234', 123400],
    ['1,234', 123400],
    ['1.234.567', 123456700],
    ['1.234,56', 123456],
    ['1,234.56', 123456],
    ['US$ 12,30', 1230],
    [' 7 ', 700],
    ['', null],
    ['abc', null],
    ['1,2345', null],
    ['1.23.45', null],
    ['1.234,56,7', null],
    ['-5', null],
  ]
  for (const [texto, esperado] of casos) assert.equal(aCentavos(texto), esperado, `"${texto}"`)
})

test('se lee igual en los dos idiomas', () => {
  for (const idioma of ['es', 'en'] as const) {
    cambiarIdioma(idioma)
    assert.equal(aCentavos('84,50'), 8450)
    assert.equal(aCentavos('84.50'), 8450)
  }
  cambiarIdioma('es')
})

test('pesos y dólar en pesos, en español y en inglés', () => {
  cambiarIdioma('es')
  assert.equal(plataPesos(3_482_615), '$ 3.482.615')
  assert.equal(plataPesos(800), '$ 800')
  assert.equal(cifraPesos(45_000), '45.000')
  assert.equal(valorDolar(102_909), '$ 1.029,09')
  assert.equal(valorDolar(100_000), '$ 1.000,00')
  assert.equal(cifraDolar(94_005), '940,05')
  cambiarIdioma('en')
  assert.equal(plataPesos(3_482_615), 'CLP 3,482,615')
  assert.equal(cifraPesos(45_000), '45,000')
  assert.equal(valorDolar(102_909), 'CLP 1,029.09')
  assert.equal(cifraDolar(94_005), '940.05')
  cambiarIdioma('es')
})

test('pesos escritos de distintas formas, sin decimales', () => {
  const casos: [string, number | null][] = [
    ['45000', 45_000],
    ['45.000', 45_000],
    ['45,000', 45_000],
    ['3.482.615', 3_482_615],
    ['3.482.615,00', 3_482_615],
    ['$ 12.990', 12_990],
    ['CLP 12,990', 12_990],
    ['84,5', null],
    ['1.029,09', null],
    ['', null],
    ['abc', null],
  ]
  for (const [texto, esperado] of casos) assert.equal(aPesos(texto), esperado, `"${texto}"`)
})
