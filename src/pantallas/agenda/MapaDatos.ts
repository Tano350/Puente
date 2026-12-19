// El mapa del día: la Bahía de San Francisco dibujada en la app (tierraBahia.ts), sin pedirle mapas a nadie.
// Aquí va lo que no es dibujo: pasar coordenadas al mapa, acercarlo a donde están los eventos, juntar los que quedan
// muy cerca y leer lo que se pega desde Google Maps.

// Lo que cubre el dibujo: de 37,23 a 38,02 de latitud y de -122,66 a -121,76 de longitud
export const ANCHO = 760
export const ALTO = 560

export type Punto = { latitud: number; longitud: number }
type Lugar = { x: number; y: number }
export type Cuadro = Lugar & { ancho: number; alto: number }
// Un alfiler: un evento, o varios si quedan tan cerca que no se podrían tocar por separado
export type Alfiler = Lugar & { eventos: string[] }

export function proyectar({ latitud, longitud }: Punto): Lugar {
  return { x: ((longitud + 122.66) / 0.9) * ANCHO, y: ((38.02 - latitud) / 0.79) * ALTO }
}

// Lo que se ve: se acerca a los eventos del día sin salirse del dibujo. Más cerca que esto, la costa se ve tosca.
const MAS_CERCA = 2.5
const MARGEN = 70
// El dibujo está cortado derecho en sus cuatro orillas: se deja fuera ese borde, para que no se vea como costa
const ORILLA = 2
function encuadrar(lugares: Lugar[]): Cuadro {
  const entero = { x: ORILLA, y: (ORILLA * ALTO) / ANCHO, ancho: ANCHO - 2 * ORILLA, alto: ALTO - (2 * ORILLA * ALTO) / ANCHO }
  if (lugares.length === 0) return entero
  const xs = lugares.map((l) => l.x)
  const ys = lugares.map((l) => l.y)
  const [izquierda, derecha, arriba, abajo] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const ancho = Math.min(entero.ancho, Math.max(ANCHO / MAS_CERCA, derecha - izquierda + 2 * MARGEN, ((abajo - arriba + 2 * MARGEN) * ANCHO) / ALTO))
  const alto = (ancho * ALTO) / ANCHO
  const dentro = (valor: number, primero: number, ultimo: number) => Math.min(Math.max(valor, primero), ultimo)
  return {
    x: dentro((izquierda + derecha - ancho) / 2, entero.x, entero.x + entero.ancho - ancho),
    y: dentro((arriba + abajo - alto) / 2, entero.y, entero.y + entero.alto - alto),
    ancho,
    alto,
  }
}

// Las ubicaciones (en el orden de los eventos) sobre un mapa que se ve de "px" de ancho. Las que caen fuera del dibujo
// no llevan alfiler.
export function ubicar(sedes: (Punto & { evento: string })[], px: number): { cuadro: Cuadro; alfileres: Alfiler[] } {
  const lugares = sedes.map((s) => ({ evento: s.evento, ...proyectar(s) })).filter(({ x, y }) => x >= 0 && x <= ANCHO && y >= 0 && y <= ALTO)
  const cuadro = encuadrar(lugares)
  // Los alfileres se tocan en 44 px: más cerca que eso, uno taparía al otro
  const cerca = (44 * cuadro.ancho) / px
  const alfileres: Alfiler[] = []
  for (const { evento, x, y } of lugares) {
    const vecino = alfileres.find((a) => Math.hypot(a.x - x, a.y - y) < cerca)
    if (vecino) vecino.eventos.push(evento)
    else alfileres.push({ x, y, eventos: [evento] })
  }
  return { cuadro, alfileres }
}

// ---------- Lo que se pega desde Google Maps ----------
const NUMERO = String.raw`([+-]?\d{1,3}(?:\.\d+)?)`
const PAR = new RegExp(String.raw`^\(?\s*${NUMERO}\s*[,;\s]\s*${NUMERO}\s*\)?$`)
// 37°25'19.1"N 122°05'06.2"W
const GRADOS = /(\d{1,3})\s*°\s*(\d{1,2})\s*['′’]\s*(\d{1,2}(?:[.,]\d+)?)\s*["″”]\s*([NSEWO])/gi

function valido(latitud: number, longitud: number): Punto | null {
  return Math.abs(latitud) <= 90 && Math.abs(longitud) <= 180 ? { latitud, longitud } : null
}

// Coordenadas ("37.422, -122.084") o un enlace largo de Google Maps. 'corto': un enlace de «Compartir», que no las trae.
export function leerPunto(texto: string): Punto | 'corto' | null {
  const limpio = texto.trim()
  if (/^https?:\/\//i.test(limpio)) return leerEnlace(limpio)
  const par = PAR.exec(limpio)
  if (par) return valido(Number(par[1]), Number(par[2]))
  const grados = [...limpio.matchAll(GRADOS)]
  if (grados.length !== 2) return null
  const [latitud, longitud] = grados.map(([, g, m, s, lado]) => (Number(g) + Number(m) / 60 + Number(s.replace(',', '.')) / 3600) * (/[SWO]/i.test(lado) ? -1 : 1))
  return /[NS]/i.test(grados[0][4]) && /[EWO]/i.test(grados[1][4]) ? valido(latitud, longitud) : null
}

function leerEnlace(enlace: string): Punto | 'corto' | null {
  let abierto = enlace
  try {
    abierto = decodeURIComponent(enlace)
  } catch {
    // Con un % suelto se lee tal cual
  }
  // Primero el lugar mismo (!3d!4d), después lo buscado (q=) y al final el centro de lo que se veía (@)
  const par = /!3d([+-]?\d+(?:\.\d+)?)!4d([+-]?\d+(?:\.\d+)?)/.exec(abierto) ?? /[?&](?:q|query|ll|destination)=(?:loc:)?\s*([+-]?\d+(?:\.\d+)?)\s*,[\s+]*([+-]?\d+(?:\.\d+)?)/.exec(abierto) ?? /@([+-]?\d+\.\d+),([+-]?\d+\.\d+)/.exec(abierto)
  if (par) return valido(Number(par[1]), Number(par[2]))
  return /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl)\//i.test(enlace) ? 'corto' : null
}
