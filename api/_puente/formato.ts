import { Problema } from './problema.ts'

// Cómo entran y salen horas, días, montos y nombres en las herramientas. Es lo mismo que hace la app
// (src/datos/fechas.ts, plata.ts y nombres.ts), copiado porque esos archivos dependen del navegador y de React.

// ---------- Horas: se guardan en UTC y se muestran en California (o en Chile, si la persona lo pide) ----------

export type Zona = 'california' | 'chile'
export const ZONAS = { california: 'America/Los_Angeles', chile: 'America/Santiago' } as const

const formatos = new Map<string, Intl.DateTimeFormat>()
function formato(clave: string, crear: () => Intl.DateTimeFormat): Intl.DateTimeFormat {
  let f = formatos.get(clave)
  if (!f) formatos.set(clave, (f = crear()))
  return f
}

function partes(momento: string | Date, zona: Zona): Record<string, string> {
  const f = formato(`partes-${zona}`, () =>
    new Intl.DateTimeFormat('en-US', { timeZone: ZONAS[zona], hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  )
  return Object.fromEntries(f.formatToParts(new Date(momento)).map((p) => [p.type, p.value]))
}

// "2027-01-12 18:30": el momento, en la hora de esa zona
export function enZona(momento: string, zona: Zona = 'california'): string {
  const p = partes(momento, zona)
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`
}

// "18:30"
export function horaEn(momento: string, zona: Zona = 'california'): string {
  const p = partes(momento, zona)
  return `${p.hour}:${p.minute}`
}

// El día (AAAA-MM-DD) de un momento, en esa zona
export function diaEn(momento: string | Date, zona: Zona = 'california'): string {
  const p = partes(momento, zona)
  return `${p.year}-${p.month}-${p.day}`
}

// Hoy en California, donde se hace el viaje
export function hoyEnCalifornia(ahora: Date = new Date()): string {
  return diaEn(ahora, 'california')
}

// "martes, 12 de enero de 2027", para que el modelo no tenga que calcular el día de la semana
export function diaConSemana(dia: string): string {
  const f = formato('semana', () => new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))
  return f.format(new Date(`${dia}T12:00:00Z`))
}

// Minutos que la zona va adelante de UTC en ese instante (en California, -480 en invierno)
function desfase(zona: Zona, instante: Date): number {
  const p = partes(instante, zona)
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - instante.getTime()) / 60_000
}

// Un día y una hora de esa zona, como momento en UTC (ISO). Como momento() de la app, pero en dos pasadas: el
// desfase medido a la hora "supuesta" falla justo después de un cambio de horario (el 14 de marzo de 2027, de 3:00 a
// 10:00 en California, quedaba una hora más tarde), así que se vuelve a medir en el momento ya corregido. Una hora
// que no existe (las 2:30 de ese día) pasa a la siguiente que sí (3:30); una que existe dos veces, a la primera.
export function momento(dia: string, horaYMinutos: string, zona: Zona = 'california'): string {
  const supuesto = new Date(`${dia}T${horaYMinutos}:00Z`).getTime()
  const primero = supuesto - desfase(zona, new Date(supuesto)) * 60_000
  const desfaseCorregido = desfase(zona, new Date(primero))
  const segundo = supuesto - desfaseCorregido * 60_000
  return new Date(desfase(zona, new Date(segundo)) === desfaseCorregido ? segundo : primero).toISOString()
}

// Un día AAAA-MM-DD que existe
export function leerDia(texto: string, campo = 'la fecha'): string {
  const dia = texto.trim()
  // Un mes 13 da una fecha inválida y un 30 de febrero pasa al 2 de marzo: los dos se rechazan
  const fecha = new Date(`${dia}T12:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== dia) {
    throw new Problema(`${conMayuscula(campo)} tiene que ser un día como 2027-01-12 (llegó «${texto}»).`)
  }
  return dia
}

// Lo que manda el modelo para una hora: "2027-01-12 18:30" o "2027-01-12T18:30" se leen en la hora de la zona;
// con zona escrita ("…Z", "…-08:00") se respeta esa. Devuelve el momento en UTC (ISO).
export function leerMomento(texto: string, zona: Zona = 'california', campo = 'la hora'): string {
  const t = texto.trim()
  const local = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::00)?$/.exec(t)
  if (local) {
    const [, dia, hm] = local
    leerDia(dia, campo)
    const [h, min] = hm.split(':').map(Number)
    if (h > 23 || min > 59) throw new Problema(`${conMayuscula(campo)} no es una hora válida (llegó «${texto}»).`)
    return momento(dia, hm, zona)
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(t) && !Number.isNaN(Date.parse(t))) {
    return new Date(t).toISOString()
  }
  throw new Problema(`${conMayuscula(campo)} tiene que ser un día y una hora como 2027-01-12 18:30 (llegó «${texto}»).`)
}

function conMayuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

// ---------- Plata: en la base, centavos de dólar ----------

// Con más de US$ 1.000 la app pregunta si no estará en pesos chilenos (src/pantallas/gastos/reglas.ts)
export const MONTO_ALTO = 100_000

// "US$ 1.234,56", como en la app en español
export function plata(centavos: number): string {
  const abs = Math.abs(centavos)
  const enteros = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${centavos < 0 ? '-' : ''}US$ ${enteros},${String(abs % 100).padStart(2, '0')}`
}

// 1234.56: el monto en dólares, como número, para que el modelo no confunda puntos y comas
export function dolares(centavos: number): number {
  return Math.round(centavos) / 100
}

// Dólares (como número, hasta dos decimales) a centavos. Lanza un Problema si no es un monto.
export function aCentavos(usd: number, campo = 'el monto'): number {
  if (!Number.isFinite(usd) || usd <= 0) throw new Problema(`${conMayuscula(campo)} tiene que ser mayor que cero.`)
  const centavos = Math.round(usd * 100)
  if (Math.abs(centavos - usd * 100) > 1e-6) throw new Problema(`${conMayuscula(campo)} lleva a lo más dos decimales (llegó ${usd}).`)
  return centavos
}

// Montos de más de US$ 1.000: la persona tiene que confirmar que son dólares y no pesos chilenos. Como en la app, no
// se pregunta si el monto no cambió ("antes").
export function revisarMontoAlto(centavos: number, confirmado: boolean | undefined, antes?: number): void {
  if (centavos > MONTO_ALTO && centavos !== antes && !confirmado) {
    throw new Problema(
      `${plata(centavos)} es mucho para un gasto del viaje. Pregúntale a la persona si no estará en pesos chilenos. ` +
        'Si de verdad son dólares, vuelve a llamar con monto_confirmado: true.',
    )
  }
}

// ---------- Nombres ----------

// Quien todavía no pone su nombre se muestra con uno sacado de su correo ("martin.ossa@…" → "Martin Ossa"), como en
// la app. El correo nunca sale del servidor.
export function nombreDelCorreo(correo: string): string {
  const antes = correo.split('@')[0]
  const trozos = antes
    .split(/[._+-]+/)
    .map((trozo) => trozo.replace(/\d+$/, ''))
    .filter(Boolean)
  if (trozos.length === 0) return 'Sin nombre'
  return trozos.map((trozo) => trozo[0].toUpperCase() + trozo.slice(1).toLowerCase()).join(' ')
}

export function nombreDe(persona: { nombre: string | null; correo: string }): string {
  return persona.nombre?.trim() || nombreDelCorreo(persona.correo)
}
