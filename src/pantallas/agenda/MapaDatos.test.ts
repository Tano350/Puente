import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ALTO, ANCHO, leerPunto, proyectar, ubicar } from './MapaDatos.ts'

// node --test src/pantallas/agenda/MapaDatos.test.ts

test('lee coordenadas como las copia Google Maps', () => {
  const punto = { latitud: 37.422, longitud: -122.084 }
  assert.deepEqual(leerPunto('37.422, -122.084'), punto)
  assert.deepEqual(leerPunto('  (37.422, -122.084) '), punto)
  assert.deepEqual(leerPunto('37.422 -122.084'), punto)
  const grados = leerPunto(`37°25'19.2"N 122°05'02.4"W`)
  assert.ok(grados && grados !== 'corto')
  assert.ok(Math.abs(grados.latitud - 37.422) < 1e-6 && Math.abs(grados.longitud + 122.084) < 1e-6)
})

test('lee enlaces largos: primero el lugar, después lo buscado y al final el centro de la pantalla', () => {
  assert.deepEqual(leerPunto('https://www.google.com/maps/place/Googleplex/@37.40,-122.10,17z/data=!3m1!4b1!4m6!8m2!3d37.422!4d-122.084'), { latitud: 37.422, longitud: -122.084 })
  assert.deepEqual(leerPunto('https://maps.google.com/?q=37.422%2C-122.084&z=15'), { latitud: 37.422, longitud: -122.084 })
  assert.deepEqual(leerPunto('https://www.google.com/maps/search/?api=1&query=37.422,+-122.084'), { latitud: 37.422, longitud: -122.084 })
  assert.deepEqual(leerPunto('https://www.google.com/maps/@37.422,-122.084,15z'), { latitud: 37.422, longitud: -122.084 })
})

test('un enlace de «Compartir» no trae las coordenadas, y lo demás tampoco se adivina', () => {
  assert.equal(leerPunto('https://maps.app.goo.gl/abcDEF123'), 'corto')
  assert.equal(leerPunto('https://www.google.com/maps/place/Googleplex'), null)
  assert.equal(leerPunto('1600 Amphitheatre Pkwy, Mountain View'), null)
  assert.equal(leerPunto('37.422'), null)
  assert.equal(leerPunto('120, -122.25'), null)
  assert.equal(leerPunto('37.4, -200'), null)
  assert.equal(leerPunto(''), null)
})

const SF = { evento: 'sf', latitud: 37.78, longitud: -122.4 }
const PALO_ALTO = { evento: 'palo-alto', latitud: 37.444, longitud: -122.15 }
const STANFORD = { evento: 'stanford', latitud: 37.427, longitud: -122.17 }
const LOS_ANGELES = { evento: 'la', latitud: 34.05, longitud: -118.24 }

test('sin ubicaciones se ve la Bahía entera, y lo que queda fuera no lleva alfiler', () => {
  const { cuadro, alfileres } = ubicar([], 350)
  assert.ok(cuadro.x < 5 && cuadro.y < 5 && cuadro.ancho > ANCHO - 10 && cuadro.alto > ALTO - 10)
  assert.deepEqual(alfileres, [])
  assert.deepEqual(ubicar([LOS_ANGELES], 350).alfileres, [])
})

test('se acerca a los eventos del día, con todos adentro y sin salirse del dibujo', () => {
  for (const sedes of [[SF], [PALO_ALTO], [SF, PALO_ALTO, STANFORD], [{ evento: 'orilla', latitud: 38.0, longitud: -121.78 }]]) {
    const { cuadro } = ubicar(sedes, 600)
    assert.ok(cuadro.ancho < ANCHO)
    assert.ok(Math.abs(cuadro.ancho / cuadro.alto - ANCHO / ALTO) < 1e-9)
    assert.ok(cuadro.x >= 0 && cuadro.y >= 0 && cuadro.x + cuadro.ancho <= ANCHO + 1e-9 && cuadro.y + cuadro.alto <= ALTO + 1e-9)
    for (const s of sedes) {
      const { x, y } = proyectar(s)
      assert.ok(x >= cuadro.x && x <= cuadro.x + cuadro.ancho && y >= cuadro.y && y <= cuadro.y + cuadro.alto)
    }
  }
})

test('los que quedan muy cerca van en un solo alfiler; acercándose, cada uno con el suyo', () => {
  assert.deepEqual(ubicar([SF, PALO_ALTO, STANFORD], 350).alfileres.map((a) => a.eventos), [['sf'], ['palo-alto', 'stanford']])
  const lejos = { evento: 'mountain-view', latitud: 37.386, longitud: -122.084 }
  assert.deepEqual(ubicar([PALO_ALTO, lejos], 350).alfileres.map((a) => a.eventos), [['palo-alto'], ['mountain-view']])
})
