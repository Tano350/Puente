// Pruebas de la ventana del viaje y de las horas: node --test src/datos/fechas.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CHILE, diaDelMes, hora, indiceEnElViaje, mesesDe, momento, VIAJE, ventanaDelViaje } from './fechas.ts'
import { cambiarIdioma } from './idioma.ts'

test('si nadie se sale, la ventana es enero y febrero', () => {
  assert.deepEqual(ventanaDelViaje([]), VIAJE)
  assert.deepEqual(ventanaDelViaje([{ llega: '2027-01-05', vuelve: '2027-02-10' }, { llega: null, vuelve: null }]), VIAJE)
})

test('se estira con quien llega antes o se va después', () => {
  const v = ventanaDelViaje([
    { llega: '2026-12-20', vuelve: '2027-01-30' },
    { llega: '2027-02-01', vuelve: '2027-03-15' },
  ])
  assert.deepEqual(v, { desde: '2026-12-20', hasta: '2027-03-15', dias: 86 })
  assert.equal(indiceEnElViaje('2026-12-20', v), 0)
  assert.equal(indiceEnElViaje('2027-01-01', v), 12)
  assert.equal(indiceEnElViaje('2027-01-01'), 0)
})

test('una estadía a medias también estira', () => {
  assert.equal(ventanaDelViaje([{ llega: '2027-04-02', vuelve: null }]).hasta, '2027-04-02')
  assert.equal(ventanaDelViaje([{ llega: null, vuelve: '2026-11-30' }]).desde, '2026-11-30')
})

test('los meses de la ventana, con sus días', () => {
  cambiarIdioma('es')
  assert.deepEqual(mesesDe(VIAJE), [
    { nombre: 'Enero', dias: 31 },
    { nombre: 'Febrero', dias: 28 },
  ])
  assert.deepEqual(mesesDe({ desde: '2026-12-20', hasta: '2027-03-15', dias: 86 }), [
    { nombre: 'Diciembre', dias: 12 },
    { nombre: 'Enero', dias: 31 },
    { nombre: 'Febrero', dias: 28 },
    { nombre: 'Marzo', dias: 15 },
  ])
  cambiarIdioma('en')
  assert.deepEqual(
    mesesDe(VIAJE).map((m) => m.nombre),
    ['January', 'February'],
  )
  cambiarIdioma('es')
})

test('el día del mes, sin el día de la semana', () => {
  assert.equal(diaDelMes('2027-01-20', 'es'), '20 de enero')
  assert.equal(diaDelMes('2027-02-03', 'en'), 'February 3')
})

test('en California, el día en que se adelanta el reloj cada hora se guarda donde es', () => {
  // El 14 de marzo de 2027 se salta de las 2 a las 3: de UTC-8 a UTC-7
  assert.equal(momento('2027-03-14', '01:30'), '2027-03-14T09:30:00.000Z')
  assert.equal(momento('2027-03-14', '03:30'), '2027-03-14T10:30:00.000Z')
  assert.equal(momento('2027-03-14', '09:00'), '2027-03-14T16:00:00.000Z')
  for (let h = 0; h < 24; h++) {
    if (h === 2) continue
    const texto = `${String(h).padStart(2, '0')}:00`
    assert.equal(hora(momento('2027-03-14', texto)), texto)
  }
})

test('una hora que no existe pasa a la siguiente, y una que se repite toma la primera', () => {
  assert.equal(momento('2027-03-14', '02:30'), momento('2027-03-14', '03:30'))
  // El 7 de noviembre la 1:30 ocurre dos veces: a las 08:30 y a las 09:30 UTC
  assert.equal(momento('2027-11-07', '01:30'), '2027-11-07T08:30:00.000Z')
})

test('en Chile, la noche en que se atrasa el reloj', () => {
  // Del 3 al 4 de abril de 2027 las 24:00 vuelven a ser las 23:00
  assert.equal(momento('2027-04-04', '01:00', CHILE), '2027-04-04T05:00:00.000Z')
  assert.equal(momento('2027-04-03', '23:30', CHILE), '2027-04-04T02:30:00.000Z')
})

test('lejos de un cambio de horario la hora se guarda igual que siempre', () => {
  assert.equal(momento('2027-01-12', '18:30'), '2027-01-13T02:30:00.000Z')
})
