// El cruce entre la Agenda de Puente y el calendario "The Bridge" de cada uno. Recibe lo que hay en la base y lo leído
// de Google y devuelve qué hacer; no toca la red ni la base, así que se prueba solo.
// Puente manda: cada uno tiene en su calendario una copia de cada evento al que va, igual a lo que dice Puente.
// De esos calendarios se guarda cuándo está ocupado cada uno, con el id y el título de cada cosa, salvo lo privado (en
// Google o marcado «Privado» en Puente): de eso nunca se guarda el título. Si nada cambió, no hace nada.
import type { BloqueGoogle, CalendarioGoogle, CuerpoGoogle, EventoGoogle, HoraGoogle } from './google.ts'

// Solo se cruza lo que cae en esta ventana, con los mismos bordes que usa Google al listar
export const DESDE = '2026-12-01T00:00:00Z'
export const HASTA = '2027-04-01T00:00:00Z'
export const ZONA = 'America/Los_Angeles'
export type Ventana = { desde: string; hasta: string }
const DIA = 86_400_000

// La ventana que cubre DESDE–HASTA, las estadías de todos y todos los eventos de Puente, sean de la fecha que sean (la
// Agenda no limita las fechas). llegaMin y vuelveMax son días 'AAAA-MM-DD' (o null): la llegada más temprana y la vuelta
// más tardía. Se abre un día antes del primer día y dos después del último, en UTC, para que ningún día de California
// quede afuera. Sin fechas ni eventos (o con una fecha inválida), queda DESDE–HASTA.
export function ventanaDeCruce(llegaMin: string | null | undefined, vuelveMax: string | null | undefined, eventos: Pick<Evento, 'inicio' | 'fin'>[] = []): Ventana {
  const dia = (fecha: string | null | undefined) => (fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? Date.parse(`${fecha}T00:00:00Z`) : NaN)
  const validos = (dias: number[]) => dias.filter((d) => !Number.isNaN(d))
  // Las horas de los eventos vienen en ISO y en UTC: su día UTC basta, con el margen de abajo
  const primeros = validos([dia(llegaMin), ...eventos.map((e) => dia(e.inicio.slice(0, 10)))])
  const ultimos = validos([dia(vuelveMax), ...eventos.map((e) => dia(e.fin.slice(0, 10)))])
  const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z')
  const desde = primeros.length === 0 ? DESDE : iso(Math.min(Date.parse(DESDE), Math.min(...primeros) - DIA))
  const hasta = ultimos.length === 0 ? HASTA : iso(Math.max(Date.parse(HASTA), Math.max(...ultimos) + 2 * DIA))
  return { desde, hasta }
}
const AGENDA = 'https://puente-2027.vercel.app/agenda/'
// Los calendarios del viaje se llaman como "Josefa: The Bridge" (el nombre puede ir antes o después, con cualquier mayúscula)
const DEL_VIAJE = /the\s*bridge/i

// Un evento no cancelado de public.eventos, con las horas en ISO
export type Evento = { id: string; titulo: string; lugar: string | null; direccion: string | null; notas: string | null; inicio: string; fin: string }
// Quién va a qué: asistentes con estado 'va' (no la lista de espera), de quienes siguen en Puente
export type Va = { evento: string; persona: string }
// De quién es cada calendario (las filas de public.calendarios que quien administra asignó a alguien), con su permiso
export type CalendarioDe = { persona: string; google_id: string; permiso: string }
// Un calendario del viaje como se anota en public.calendarios (permiso: owner, writer, reader o freeBusyReader)
export type CalendarioDelViaje = { google_id: string; nombre: string; permiso: string }
export type CalendarioGuardado = CalendarioDelViaje & { persona: string | null }
export type CambiosDeCalendarios = {
  vistos: CalendarioDelViaje[] // los del viaje que aparecieron en esta vuelta
  nuevos: CalendarioDelViaje[]
  cambiados: CalendarioDelViaje[] // cambió el nombre o el permiso
  borrados: string[] // ya no aparecen y no tienen dueño
}
export type Rato = { inicio: string; fin: string }
// Lo ocupado en el calendario de Google de alguien. evento: el id en Google (null en un bloque de "solo libre u ocupado");
// serie: el del evento que se repite, si es una repetición. titulo: null si es privado en Google o en Puente.
// privado_en_google: Google lo tiene como privado o no da sus detalles.
export type RatoGoogle = Rato & { evento: string | null; serie: string | null; titulo: string | null; privado_en_google: boolean }
export type Ocupado = RatoGoogle & { persona: string }
// Lo marcado «Privado» en Puente: por calendario, los ids marcados (el de la serie si se repite, o el del evento)
export type Privados = Map<string, Set<string>>
// Los títulos se guardan hasta este largo
export const MAX_TITULO = 200

export type Operacion =
  // En el calendario de alguien, siempre sin avisarle a nadie
  | { tipo: 'crear'; calendario: string; cuerpo: CuerpoGoogle }
  | { tipo: 'actualizar'; calendario: string; googleId: string; cuerpo: CuerpoGoogle }
  | { tipo: 'borrar'; calendario: string; googleId: string }
  // En Puente: los ratos ocupados de alguien se reemplazan todos juntos
  | { tipo: 'ocupados'; persona: string; ratos: RatoGoogle[] }

export type Entrada = {
  eventos: Evento[]
  van: Va[]
  calendarios: CalendarioDe[]
  ocupados: Ocupado[] // lo que ya está en public.ocupados_google
  listas: Map<string, EventoGoogle[]> // lo leído de cada calendario; si falta uno, no se pudo leer y queda como estaba
  // Lo leído con freeBusy de los de "solo libre u ocupado"; si falta uno, queda como estaba (si Google no deja, viene vacío)
  bloques?: Map<string, BloqueGoogle[]>
  privados?: Privados // lo marcado «Privado» en Puente
  soloOcupados?: boolean // la vuelta corta: solo los ratos ocupados, sin tocar las copias
  ventana?: Ventana // lo que se cruza; sin ella, DESDE–HASTA
}

// Con permiso de dueño o para hacer cambios, Puente pone ahí las copias; con permiso solo para ver, únicamente lee cuándo
// está ocupado (las copias que ya estén se dejan como están). Con "solo libre u ocupado", events.list no sirve: se
// pregunta a freeBusy, que da solo bloques.
export const seLee = (permiso: string) => permiso === 'owner' || permiso === 'writer' || permiso === 'reader'
export const seEscribe = (permiso: string) => permiso === 'owner' || permiso === 'writer'

export function cruzar({ eventos, van, calendarios, ocupados, listas, bloques = new Map(), privados = new Map(), soloOcupados = false, ventana = { desde: DESDE, hasta: HASTA } }: Entrada): Operacion[] {
  const ops: Operacion[] = []
  const vigentes = new Map(eventos.filter((e) => enVentana(e, ventana)).map((e) => [e.id, e]))
  for (const { persona, google_id: calendario, permiso } of calendarios) {
    let ratos: RatoGoogle[]
    if (seLee(permiso)) {
      const lista = listas.get(calendario)
      if (!lista) continue
      // 1. Una copia de cada evento al que va, tal como lo dice Puente
      if (seEscribe(permiso) && !soloOcupados) {
        const suyos = new Map<string, Evento>()
        for (const v of van) {
          const e = vigentes.get(v.evento)
          if (e && v.persona === persona) suyos.set(e.id, e)
        }
        ops.push(...copias(calendario, lista, suyos))
      }
      ratos = ratosOcupados(lista, privados.get(calendario))
    } else {
      const suyos = bloques.get(calendario)
      if (!suyos) continue
      ratos = ratosDeBloques(suyos)
    }
    // 2. Cuándo está ocupado según su calendario; se reescribe solo si cambió
    if (huella(ratos) !== huella(ocupados.filter((o) => o.persona === persona))) ops.push({ tipo: 'ocupados', persona, ratos })
  }
  // Quien ya no tiene un calendario asignado deja de tener ratos ocupados de Google
  const conCalendario = new Set(calendarios.map((c) => c.persona))
  for (const persona of new Set(ocupados.map((o) => o.persona))) {
    if (!conCalendario.has(persona)) ops.push({ tipo: 'ocupados', persona, ratos: [] })
  }
  return ops
}

// Las copias en un calendario: una por cada evento al que va, igual a lo que dice Puente
function copias(calendario: string, lista: EventoGoogle[], suyos: Map<string, Evento>): Operacion[] {
  const ops: Operacion[] = []
  const conCopia = new Set<string>()
  for (const g of lista) {
    const id = marca(g)
    if (id === undefined || !activo(g)) continue
    const e = suyos.get(id)
    // Ya no va (soltó el cupo, lo sacaron o quedó en espera), el evento se canceló o se borró, o la copia está repetida
    if (!e || conCopia.has(id)) {
      ops.push({ tipo: 'borrar', calendario, googleId: g.id })
      continue
    }
    conCopia.add(id)
    const cuerpo = aGoogle(e)
    if (!igual(g, cuerpo)) ops.push({ tipo: 'actualizar', calendario, googleId: g.id, cuerpo })
  }
  for (const e of suyos.values()) if (!conCopia.has(e.id)) ops.push({ tipo: 'crear', calendario, cuerpo: aGoogle(e) })
  return ops
}

// Cómo queda una copia de un evento de Puente: sin invitados y con su marca
export function aGoogle(e: Evento): CuerpoGoogle {
  const lugar = [e.lugar, e.direccion].map(limpio).filter(Boolean).join(', ')
  const notas = limpio(e.notas)
  const enlace = AGENDA + e.id
  return {
    summary: e.titulo.trim(),
    ...(lugar ? { location: lugar } : {}),
    description: notas ? `${notas}\n\n${enlace}` : enlace,
    start: { dateTime: iso(e.inicio), timeZone: ZONA },
    end: { dateTime: iso(e.fin), timeZone: ZONA },
    status: 'confirmed',
    extendedProperties: { private: { puente: e.id } },
  }
}

// Lo que bloquea tiempo en un calendario: no las copias de Puente, no lo cancelado, no lo marcado como disponible.
// Lo de todo el día cuenta como días enteros de California. Cada cosa va con su id, su serie y su título (recortado),
// salvo que sea privada en Google, no traiga detalles o esté en marcados (lo marcado «Privado» en Puente para ese
// calendario, por serie o por evento): entonces sin título.
export function ratosOcupados(lista: EventoGoogle[], marcados: Set<string> = new Set()): RatoGoogle[] {
  const ratos = new Map<string, RatoGoogle>()
  for (const g of lista) {
    if (marca(g) !== undefined || g.extendedProperties?.private?.puentePersonal || !activo(g) || g.transparency === 'transparent') continue
    const [inicio, fin] = g.start?.dateTime && g.end?.dateTime ? [g.start.dateTime, g.end.dateTime]
      : g.start?.date && g.end?.date ? [medianoche(g.start.date), medianoche(g.end.date)]
      : []
    if (!inicio || !fin || segundos(fin) <= segundos(inicio)) continue
    const serie = g.recurringEventId || null
    const titulo = tituloDe(g)
    // Sin título: Google no da los detalles (con permiso de solo lectura, así se ve lo privado)
    const privadoEnGoogle = g.visibility === 'private' || g.visibility === 'confidential' || titulo === null
    const marcado = marcados.has(serie ?? g.id)
    ratos.set(g.id, { inicio: iso(inicio), fin: iso(fin), evento: g.id, serie, titulo: privadoEnGoogle || marcado ? null : titulo, privado_en_google: privadoEnGoogle })
  }
  return ordenados([...ratos.values()])
}

// Los bloques de un calendario de "solo libre u ocupado": sin evento, sin título y como privados
export function ratosDeBloques(bloques: BloqueGoogle[]): RatoGoogle[] {
  const ratos = new Map<string, RatoGoogle>()
  for (const b of bloques) {
    if (segundos(b.fin) > segundos(b.inicio)) {
      ratos.set(`${iso(b.inicio)} ${iso(b.fin)}`, { inicio: iso(b.inicio), fin: iso(b.fin), evento: null, serie: null, titulo: null, privado_en_google: true })
    }
  }
  return ordenados([...ratos.values()])
}

// El correo de la cuenta conectada: el id de su calendario principal
export const cuentaDe = (lista: CalendarioGoogle[]): string | null => lista.find((c) => c.primary === true)?.id ?? null

// El título como se guarda: sin espacios en los bordes y a lo más MAX_TITULO caracteres (sin cortar uno por la mitad)
function tituloDe(g: EventoGoogle): string | null {
  const t = typeof g.summary === 'string' ? g.summary.trim() : ''
  return t ? [...t].slice(0, MAX_TITULO).join('').trim() : null
}

const ordenados = (ratos: RatoGoogle[]) =>
  ratos.sort((a, b) => a.inicio.localeCompare(b.inicio) || a.fin.localeCompare(b.fin) || (a.evento ?? '').localeCompare(b.evento ?? ''))

// Los calendarios del viaje que ve quien administra y qué cambia en public.calendarios: los nuevos entran sin dueño,
// a los que cambiaron de nombre o de permiso se les anota, y todos los vistos quedan marcados como vistos ahora.
// Los que ya no aparecen se borran si no tienen dueño; los que tienen dueño se quedan (la app los muestra como no encontrados).
export function cruzarCalendarios(lista: CalendarioGoogle[], guardados: CalendarioGuardado[]): CambiosDeCalendarios {
  const antes = new Map(guardados.map((c) => [c.google_id, c]))
  const vistos = lista.flatMap((c) => {
    const nombre = [c.summaryOverride, c.summary].find((s) => s && DEL_VIAJE.test(s))
    return nombre ? [{ google_id: c.id, nombre: nombre.trim(), permiso: permiso(c.accessRole) }] : []
  })
  const ids = new Set(vistos.map((c) => c.google_id))
  return {
    vistos,
    nuevos: vistos.filter((c) => !antes.has(c.google_id)),
    cambiados: vistos.filter((c) => {
      const guardado = antes.get(c.google_id)
      return guardado !== undefined && (guardado.nombre !== c.nombre || guardado.permiso !== c.permiso)
    }),
    borrados: guardados.filter((c) => c.persona === null && !ids.has(c.google_id)).map((c) => c.google_id),
  }
}

// Si Google algún día dijera otro permiso, cuenta como el más bajo
const PERMISOS = ['owner', 'writer', 'reader', 'freeBusyReader']
const permiso = (rol: string | undefined) => (rol && PERMISOS.includes(rol) ? rol : 'freeBusyReader')

// ¿La copia de Google dice lo mismo que Puente? Las horas se comparan como instantes: Google las devuelve con desfase
function igual(g: EventoGoogle, c: CuerpoGoogle): boolean {
  return (
    (g.status ?? 'confirmed') === 'confirmed' &&
    texto(g.summary) === texto(c.summary) &&
    texto(g.location) === texto(c.location) &&
    texto(g.description) === texto(c.description) &&
    mismaHora(g.start, c.start) &&
    mismaHora(g.end, c.end) &&
    !g.attendees?.length
  )
}

function mismaHora(h: HoraGoogle | undefined, deseada: { dateTime: string; timeZone: string }): boolean {
  return !!h?.dateTime && segundos(h.dateTime) === segundos(deseada.dateTime) && (!h.timeZone || h.timeZone === deseada.timeZone)
}

// La medianoche de California de una fecha: -08:00 en invierno, -07:00 desde el cambio de hora de marzo
const horaEnCalifornia = new Intl.DateTimeFormat('en-US', { timeZone: ZONA, hour: 'numeric', hourCycle: 'h23' })
function medianoche(fecha: string): string {
  const invierno = `${fecha}T00:00:00-08:00`
  const instante = new Date(invierno)
  return Number.isNaN(instante.getTime()) || Number(horaEnCalifornia.format(instante)) === 0 ? invierno : `${fecha}T00:00:00-07:00`
}

// Siempre igual para el mismo conjunto de ratos, sin importar el orden ni cómo vengan escritas las horas. Lleva también
// el evento, la serie, el título y si es privado en Google: si cambia cualquiera, las filas se reemplazan.
const huella = (ratos: (Rato & Partial<RatoGoogle>)[]) =>
  ratos
    .map((r) => JSON.stringify([segundos(r.inicio), segundos(r.fin), r.evento ?? null, r.serie ?? null, r.titulo ?? null, r.privado_en_google ?? true]))
    .sort()
    .join('\n')

const activo = (g: EventoGoogle) => g.status !== 'cancelled'
const marca = (g: EventoGoogle) => g.extendedProperties?.private?.puente
const segundos = (momento: string) => Math.floor(Date.parse(momento) / 1000)
const iso = (momento: string) => new Date(segundos(momento) * 1000).toISOString().replace('.000Z', 'Z')
const enVentana = (e: Evento, v: Ventana) => segundos(e.fin) > segundos(v.desde) && segundos(e.inicio) < segundos(v.hasta)
const texto = (s: string | undefined) => (s ?? '').replace(/\r\n?/g, '\n').trim()

function limpio(s: string | null | undefined): string | null {
  const t = s?.trim()
  return t ? t : null
}
