// node --test api/_puente/formato.test.ts
// Horas, días, montos y nombres tal como entran y salen de las herramientas.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  aCentavos,
  diaConSemana,
  diaEn,
  dolares,
  enZona,
  hoyEnCalifornia,
  leerDia,
  leerMomento,
  momento,
  nombreDe,
  nombreDelCorreo,
  plata,
  revisarMontoAlto,
} from './formato.ts'
import { Problema } from './problema.ts'

test('una hora de California o de Chile pasa a UTC (en enero, -8 y -3)', () => {
  assert.equal(momento('2027-01-12', '18:30'), '2027-01-13T02:30:00.000Z')
  assert.equal(momento('2027-01-12', '18:30', 'chile'), '2027-01-12T21:30:00.000Z')
  assert.equal(enZona('2027-01-13T02:30:00.000Z'), '2027-01-12 18:30')
  assert.equal(enZona('2027-01-13T02:30:00.000Z', 'chile'), '2027-01-12 23:30')
})

test('el día del cambio de horario de California, cada hora vuelve igual', () => {
  // El 14 de marzo de 2027 a las 2:00 pasa a ser 3:00. Antes, de 3:00 a 10:00 quedaba una hora más tarde.
  assert.equal(momento('2027-03-14', '01:30'), '2027-03-14T09:30:00.000Z')
  assert.equal(momento('2027-03-14', '03:30'), '2027-03-14T10:30:00.000Z')
  assert.equal(momento('2027-03-14', '09:00'), '2027-03-14T16:00:00.000Z')
  for (let h = 0; h < 24; h++) {
    if (h === 2) continue
    const hm = `${String(h).padStart(2, '0')}:15`
    assert.equal(enZona(momento('2027-03-14', hm)), `2027-03-14 ${hm}`, hm)
  }
  // Las 2:30 no existen ese día: pasan a las 3:30
  assert.equal(enZona(momento('2027-03-14', '02:30')), '2027-03-14 03:30')
})

test('la noche del cambio de horario de Chile, cada hora vuelve igual', () => {
  // El sábado 3 de abril de 2027 a las 24:00 vuelve a ser 23:00 (de -3 a -4)
  for (const [dia, horas] of [
    ['2027-04-03', [20, 21, 22, 23]],
    ['2027-04-04', [0, 1, 2, 3, 4, 5]],
  ] as const) {
    for (const h of horas) {
      const hm = `${String(h).padStart(2, '0')}:00`
      assert.equal(enZona(momento(dia, hm, 'chile'), 'chile'), `${dia} ${hm}`, `${dia} ${hm}`)
    }
  }
  assert.equal(momento('2027-04-04', '01:00', 'chile'), '2027-04-04T05:00:00.000Z')
  // Las 23:30 del sábado pasan dos veces: se toma la primera
  assert.equal(momento('2027-04-03', '23:30', 'chile'), '2027-04-04T02:30:00.000Z')
})

test('el día en California y con su día de la semana', () => {
  // A las 02:00 en UTC del 13 todavía es el 12 en California
  assert.equal(diaEn('2027-01-13T02:00:00Z'), '2027-01-12')
  assert.equal(hoyEnCalifornia(new Date('2027-01-13T02:00:00Z')), '2027-01-12')
  assert.equal(diaConSemana('2027-01-12'), 'martes, 12 de enero de 2027')
})

test('leerMomento acepta la hora de la zona o una con su zona escrita', () => {
  const esperado = '2027-01-13T02:30:00.000Z'
  assert.equal(leerMomento('2027-01-12 18:30'), esperado)
  assert.equal(leerMomento(' 2027-01-12T18:30 '), esperado)
  assert.equal(leerMomento('2027-01-12T18:30:00'), esperado)
  assert.equal(leerMomento('2027-01-12 23:30', 'chile'), esperado)
  assert.equal(leerMomento('2027-01-13T02:30:00Z'), esperado)
  assert.equal(leerMomento('2027-01-12T18:30:00-08:00'), esperado)
  assert.equal(leerMomento('2027-01-12T18:30:00.000-08:00'), esperado)
  for (const malo of ['2027-02-30 10:00', '2027-01-12 25:00', '2027-01-12 18:60', 'mañana a las 6', '18:30', '2027-01-12']) {
    assert.throws(() => leerMomento(malo, 'california', 'el inicio'), (e: unknown) => e instanceof Problema && e.message.startsWith('El inicio'), malo)
  }
})

test('leerDia acepta solo días que existen', () => {
  assert.equal(leerDia(' 2027-01-12 '), '2027-01-12')
  for (const malo of ['2027-02-29', '2027-13-01', '12-01-2027', '2027-1-5', '']) {
    assert.throws(() => leerDia(malo, 'la llegada'), (e: unknown) => e instanceof Problema && e.message.startsWith('La llegada'), malo)
  }
})

test('montos: centavos en la base, dólares como número afuera', () => {
  assert.equal(plata(123456), 'US$ 1.234,56')
  assert.equal(plata(5), 'US$ 0,05')
  assert.equal(plata(-100), '-US$ 1,00')
  assert.equal(plata(123456789), 'US$ 1.234.567,89')
  assert.equal(dolares(123456), 1234.56)
  assert.equal(aCentavos(12.34), 1234)
  assert.equal(aCentavos(19.99), 1999)
  assert.equal(aCentavos(0.1 + 0.2), 30)
  assert.equal(aCentavos(1000), 100_000)
  for (const malo of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, 12.345]) {
    assert.throws(() => aCentavos(malo, 'el total'), (e: unknown) => e instanceof Problema && e.message.startsWith('El total'), String(malo))
  }
})

test('sobre US$ 1.000 pide confirmar que no son pesos, salvo que el monto no cambie', () => {
  assert.doesNotThrow(() => revisarMontoAlto(100_000, undefined))
  assert.throws(() => revisarMontoAlto(100_001, undefined), (e: unknown) => e instanceof Problema && /pesos chilenos/.test(e.message) && /monto_confirmado: true/.test(e.message))
  assert.throws(() => revisarMontoAlto(250_000, false))
  assert.doesNotThrow(() => revisarMontoAlto(250_000, true))
  assert.doesNotThrow(() => revisarMontoAlto(250_000, undefined, 250_000))
  assert.throws(() => revisarMontoAlto(250_000, undefined, 240_000))
})

test('el nombre de quien no lo ha puesto sale de su correo, y el correo no sale', () => {
  assert.equal(nombreDelCorreo('martin.ossa@example.com'), 'Martin Ossa')
  assert.equal(nombreDelCorreo('JOSEFA_perez2@example.com'), 'Josefa Perez')
  assert.equal(nombreDelCorreo('123@example.com'), 'Sin nombre')
  assert.equal(nombreDe({ nombre: '  Josefa  ', correo: 'otra@example.com' }), 'Josefa')
  assert.equal(nombreDe({ nombre: ' ', correo: 'martin.ossa@example.com' }), 'Martin Ossa')
  assert.ok(!nombreDe({ nombre: null, correo: 'martin.ossa@example.com' }).includes('@'))
})
