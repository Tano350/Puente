// Google Calendar para la función "calendario". Puente entra como quien administra: cambia el permiso que él dio
// (un refresh token guardado en Vault) por un token de acceso, y con fetch lee y escribe los calendarios de cada uno.
// Todo lo que escribe va con sendUpdates=none: Google nunca le manda un correo a nadie.

export type HoraGoogle = { dateTime?: string; date?: string; timeZone?: string }

// Un evento como lo devuelve Google (solo lo que usa Puente)
export type EventoGoogle = {
  id: string
  status?: string
  summary?: string
  location?: string
  description?: string
  start?: HoraGoogle
  end?: HoraGoogle
  transparency?: string
  // default, public, private o confidential
  visibility?: string
  // Si es una repetición, el id del evento que se repite (la serie)
  recurringEventId?: string
  attendees?: unknown[]
  extendedProperties?: { private?: Record<string, string> }
}

// Lo que Puente escribe en el calendario de cada uno: sin invitados y con la marca de Puente
export type CuerpoGoogle = {
  summary: string
  location?: string
  description: string
  start: { dateTime: string; timeZone: string }
  end: { dateTime: string; timeZone: string }
  status: 'confirmed'
  extendedProperties: { private: { puente: string } }
}

// Un calendario de la lista de quien administra, con el permiso que tiene sobre él (owner, writer, reader o freeBusyReader).
// primary: el calendario principal de la cuenta, cuyo id es el correo de la cuenta.
export type CalendarioGoogle = { id: string; summary?: string; summaryOverride?: string; accessRole?: string; primary?: boolean }

// Un rato ocupado de un calendario de "solo libre u ocupado": solo las horas, en ISO
export type BloqueGoogle = { inicio: string; fin: string }

// El cliente OAuth (el mismo de "Entrar con Google") y el permiso de quien administra
export type Acceso = { client_id: string; client_secret: string; refresh_token: string }
export type Pedir = (url: string, opciones?: RequestInit) => Promise<Response>
export type Google = ReturnType<typeof google>

export const RECONECTAR = 'Hay que volver a conectar Google Calendar.'
const TOKEN = 'https://oauth2.googleapis.com/token'
const API = 'https://www.googleapis.com/calendar/v3'
const SIN_AVISOS = { sendUpdates: 'none' }
// freeBusy se pregunta de a tramos de 30 días: Google limita el rango de cada consulta
export const TRAMO = 30 * 86_400_000

// Un error de Google con un mensaje corto que se puede mostrar: nunca lleva claves ni tokens
export class ErrorGoogle extends Error {
  readonly estado: number
  constructor(estado: number, mensaje: string) {
    super(mensaje)
    this.estado = estado
  }
}

// Cambia el permiso guardado por un token de acceso. Si Google ya no lo acepta (se revocó o venció), hay que reconectar.
export async function pedirToken(acceso: Acceso, pedir: Pedir = fetch): Promise<string> {
  const respuesta = await pedir(TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', ...acceso }),
  })
  const datos = (await leerJson(respuesta)) as { access_token?: unknown; error?: unknown } | null
  if (respuesta.ok && typeof datos?.access_token === 'string') return datos.access_token
  if (datos?.error === 'invalid_grant') throw new ErrorGoogle(respuesta.status, RECONECTAR)
  throw new ErrorGoogle(respuesta.status, `Google no dio acceso (${respuesta.status}${motivo(datos)})`)
}

export function google(token: string, pedir: Pedir = fetch) {
  const eventos = (calendario: string, id?: string) => `${API}/calendars/${encodeURIComponent(calendario)}/events${id ? `/${encodeURIComponent(id)}` : ''}`

  // Llama a Google y siempre lee la respuesta completa
  async function llamar(metodo: string, url: string, consulta: Record<string, string>, cuerpo?: object) {
    const q = new URLSearchParams(consulta).toString()
    const respuesta = await pedir(q ? `${url}?${q}` : url, {
      method: metodo,
      headers: cuerpo ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } : { Authorization: `Bearer ${token}` },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    })
    return { estado: respuesta.status, ok: respuesta.ok, datos: await leerJson(respuesta) }
  }

  function exigir(r: { estado: number; ok: boolean; datos: unknown }, que: string): unknown {
    if (!r.ok) throw new ErrorGoogle(r.estado, `Google respondió ${r.estado} al ${que}${motivo(r.datos)}`)
    return r.datos
  }

  // Todas las páginas de una lista. Una lista ilegible nunca se toma por vacía.
  async function todo<T>(url: string, consulta: Record<string, string>, que: string): Promise<T[]> {
    const items: T[] = []
    let pagina = ''
    do {
      const datos = exigir(await llamar('GET', url, pagina ? { ...consulta, pageToken: pagina } : consulta), que) as { items?: T[]; nextPageToken?: string } | null
      if (!datos) throw new ErrorGoogle(502, `Google respondió sin datos al ${que}`)
      items.push(...(datos.items ?? []))
      pagina = datos.nextPageToken ?? ''
    } while (pagina)
    return items
  }

  async function crear(calendario: string, cuerpo: CuerpoGoogle): Promise<void> {
    exigir(await llamar('POST', eventos(calendario), SIN_AVISOS, cuerpo), 'crear un evento')
  }

  return {
    // Los calendarios que ve quien administra (también los que tiene escondidos)
    calendarios: () => todo<CalendarioGoogle>(`${API}/users/me/calendarList`, { maxResults: '250', showHidden: 'true' }, 'listar los calendarios'),

    // Los eventos de un calendario en la ventana, cada repetición por separado (los borrados no vienen)
    listar: (calendario: string, desde: string, hasta: string) =>
      todo<EventoGoogle>(eventos(calendario), { singleEvents: 'true', timeMin: desde, timeMax: hasta, maxResults: '2500' }, 'leer un calendario'),

    crear,

    // La deja tal como lo dice Puente; si justo la borraron, la crea de nuevo
    async guardar(calendario: string, id: string, cuerpo: CuerpoGoogle): Promise<void> {
      const r = await llamar('PUT', eventos(calendario, id), SIN_AVISOS, cuerpo)
      if (noEsta(r.estado)) return crear(calendario, cuerpo)
      exigir(r, 'actualizar un evento')
    },

    async borrar(calendario: string, id: string): Promise<void> {
      const r = await llamar('DELETE', eventos(calendario, id), SIN_AVISOS)
      if (!noEsta(r.estado)) exigir(r, 'borrar un evento') // si ya no estaba, no hay nada que hacer
    },

    // Deja un evento (o toda la serie, con el id de la serie) como privado o con la visibilidad de siempre, sin cambiar
    // nada más, y dice si era una serie (lo que se repite). Si Google no deja (403) o ya no está (404 o 410), el error
    // lleva ese estado.
    async visibilidad(calendario: string, id: string, privado: boolean): Promise<{ serie: boolean }> {
      const r = await llamar('PATCH', eventos(calendario, id), SIN_AVISOS, { visibility: privado ? 'private' : 'default' })
      const datos = exigir(r, privado ? 'marcar un evento como privado' : 'quitarle lo privado a un evento') as { recurrence?: unknown } | null
      return { serie: Array.isArray(datos?.recurrence) && datos.recurrence.length > 0 }
    },

    // Cuándo está ocupado un calendario de "solo libre u ocupado": solo bloques, sin ids ni títulos. Se pregunta de a
    // tramos y lo que queda cortado entre dos tramos se vuelve a juntar. Si Google no deja preguntar, el error lleva 403.
    async ocupado(calendario: string, desde: string, hasta: string): Promise<BloqueGoogle[]> {
      const que = 'ver cuándo está ocupado un calendario'
      const fin = Date.parse(hasta)
      const bloques: { inicio: number; fin: number }[] = []
      for (let inicio = Date.parse(desde); inicio < fin; inicio += TRAMO) {
        const consulta = { timeMin: isoMs(inicio), timeMax: isoMs(Math.min(inicio + TRAMO, fin)), items: [{ id: calendario }] }
        const datos = exigir(await llamar('POST', `${API}/freeBusy`, {}, consulta), que) as {
          calendars?: Record<string, { busy?: { start?: unknown; end?: unknown }[]; errors?: { reason?: string }[] }>
        } | null
        const suyo = datos?.calendars?.[calendario]
        if (!suyo) throw new ErrorGoogle(502, `Google respondió sin datos al ${que}`)
        // Un error de ese calendario (por ejemplo, ya no está) no se toma por "libre"
        if (suyo.errors?.length) {
          const razon = String(suyo.errors[0]?.reason ?? 'error').slice(0, 100)
          throw new ErrorGoogle(razon === 'notFound' ? 404 : 502, `Google no dijo cuándo está ocupado un calendario: ${razon}`)
        }
        for (const b of suyo.busy ?? []) {
          const [i, f] = [typeof b.start === 'string' ? Date.parse(b.start) : NaN, typeof b.end === 'string' ? Date.parse(b.end) : NaN]
          if (!Number.isNaN(i) && !Number.isNaN(f) && f > i) bloques.push({ inicio: i, fin: f })
        }
      }
      bloques.sort((a, b) => a.inicio - b.inicio || a.fin - b.fin)
      const juntos: { inicio: number; fin: number }[] = []
      for (const b of bloques) {
        const ultimo = juntos[juntos.length - 1]
        if (ultimo && b.inicio <= ultimo.fin) ultimo.fin = Math.max(ultimo.fin, b.fin)
        else juntos.push({ ...b })
      }
      return juntos.map((b) => ({ inicio: isoMs(b.inicio), fin: isoMs(b.fin) }))
    },
  }
}

const noEsta = (estado: number) => estado === 404 || estado === 410
const isoMs = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z')

async function leerJson(respuesta: Response): Promise<unknown> {
  const texto = await respuesta.text()
  try {
    return texto ? JSON.parse(texto) : null
  } catch {
    return null
  }
}

// Lo que Google dice que salió mal, en corto
function motivo(datos: unknown): string {
  const { error, error_description } = (datos ?? {}) as { error?: string | { message?: string }; error_description?: string }
  const texto = typeof error === 'string' ? (error_description ?? error) : error?.message
  return texto ? `: ${String(texto).slice(0, 200)}` : ''
}
