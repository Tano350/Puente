import { useQuery } from '@tanstack/react-query'
import { consultas } from './consultas.ts'
import {
  agendasDeMaqueta,
  calendariosLibresDeMaqueta,
  elegirCalendarioDeMaqueta,
  marcarPrivadoGoogleDeMaqueta,
  miCalendarioDeMaqueta,
  modoMaqueta,
} from './maqueta.ts'
import { supabase } from './supabase.ts'

// La agenda de cada uno: el grupo ve lo que cada uno tiene en su calendario «The Bridge» de Google y sus ratos
// ocupados, salvo lo marcado «Privado», que se ve como «Ocupado» (los eventos de Puente ya están en la Agenda).
// Nadie lee directo lo de otro: todo sale de agendas() en la base, que tapa los títulos que no se ven.

// Una cosa de la agenda de alguien. De los demás: sin id, privado y cambiable en false, y titulo null cuando es
// privado o la persona todavía no tocó «Entendido» (se muestra «Ocupado»). Lo tuyo viene completo: el id (del rato o
// del evento en Google), si es privado y si lo puedes cambiar desde Puente; lo tuyo privado de Google viene sin título.
export type FilaAgenda = {
  persona: string
  origen: 'google' | 'rato'
  id: string | null
  inicio: string
  fin: string
  titulo: string | null
  privado: boolean
  cambiable: boolean
}

// Lo de todos (también lo tuyo) entre dos momentos; como mucho 45 días de una vez
export function useAgendas(desde: string, hasta: string, activa = true) {
  return useQuery({
    queryKey: ['agendas', desde, hasta],
    enabled: activa,
    queryFn: async (): Promise<FilaAgenda[]> => {
      if (import.meta.env.DEV && modoMaqueta) return agendasDeMaqueta(desde, hasta)
      const { data, error } = await supabase.rpc('agendas', { desde, hasta })
      if (error) throw error
      return data as FilaAgenda[]
    },
  })
}

// «Privado» (o no) en algo de tu Google Calendar (id: el de FilaAgenda). Desde ya el grupo solo ve «Ocupado»; con
// permiso para hacer cambios, Puente lo marca así también en Google. En lo que se repite, vale para toda la serie.
// Falla si es privado en Google y Puente no puede cambiarlo (cambiable en false): eso se cambia en Google.
export async function marcarPrivadoGoogle(evento: string, privado: boolean): Promise<void> {
  if (import.meta.env.DEV && modoMaqueta) {
    marcarPrivadoGoogleDeMaqueta(evento, privado)
  } else {
    const { error } = await supabase.rpc('marcar_privado_google', { evento, privado })
    if (error) throw error
  }
  await consultas.invalidateQueries({ queryKey: ['agendas'] })
}

// ---------- Tu calendario ----------
// Cuál es el tuyo, el permiso que le diste a la cuenta de Puente (owner o writer: puede poner tus eventos; reader o
// freeBusyReader: solo ver), si sigue apareciendo, si la sincronización está encendida y con qué cuenta se comparte.
// Sin calendario elegido, google_id, nombre, permiso y encontrado vienen en null.
export type MiCalendario = {
  google_id: string | null
  nombre: string | null
  permiso: string | null
  encontrado: boolean | null
  activa: boolean
  cuenta: string | null
}

// Un calendario del viaje sin dueño, para elegir el tuyo
export type CalendarioLibre = { google_id: string; nombre: string }

// En qué paso está: compartir (no hay ninguno tuyo a la vista), elegir (hay sin dueño y no elegiste), permiso (el tuyo
// no deja poner eventos) o listo
export type PasoCalendario = 'compartir' | 'elegir' | 'permiso' | 'listo'

export function pasoDeTuCalendario(mio: MiCalendario | null | undefined, libres: CalendarioLibre[] | undefined): PasoCalendario {
  if (!mio?.google_id) return libres && libres.length > 0 ? 'elegir' : 'compartir'
  // Elegido, pero ya no aparece en la cuenta de Puente: hay que volver a compartirlo
  if (!mio.encontrado) return 'compartir'
  return mio.permiso === 'owner' || mio.permiso === 'writer' ? 'listo' : 'permiso'
}

// vigilar: mientras la pantalla de los pasos está abierta y falta algo, revisa cada 20 segundos
export function useMiCalendario(vigilar = false) {
  return useQuery({
    queryKey: ['miCalendario'],
    refetchInterval: vigilar ? 20_000 : false,
    queryFn: async (): Promise<MiCalendario | null> => {
      if (import.meta.env.DEV && modoMaqueta) return miCalendarioDeMaqueta()
      const { data, error } = await supabase.rpc('mi_calendario')
      if (error) throw error
      return (data[0] as MiCalendario | undefined) ?? null
    },
  })
}

export function useCalendariosLibres(vigilar = false) {
  return useQuery({
    queryKey: ['calendariosLibres'],
    refetchInterval: vigilar ? 20_000 : false,
    queryFn: async (): Promise<CalendarioLibre[]> => {
      if (import.meta.env.DEV && modoMaqueta) return calendariosLibresDeMaqueta()
      const { data, error } = await supabase.rpc('calendarios_libres')
      if (error) throw error
      return data
    },
  })
}

// El paso de tu calendario, para Tu perfil, la Agenda y la pantalla de los pasos
export function useTuCalendario(vigilar = false) {
  const mio = useMiCalendario(vigilar)
  const libres = useCalendariosLibres(vigilar)
  const cargando = mio.isPending || libres.isPending
  return {
    mio: mio.data ?? null,
    libres: libres.data ?? [],
    paso: cargando ? null : pasoDeTuCalendario(mio.data, libres.data),
    error: mio.isError || libres.isError,
  }
}

// Por qué no se pudo elegir
export type MotivoCalendario = 'yaTieneDueno' | 'yaNoEsta' | 'otro'
export class ErrorDeCalendario extends Error {
  readonly motivo: MotivoCalendario
  constructor(motivo: MotivoCalendario) {
    super(motivo)
    this.motivo = motivo
  }
}

// Elige tu calendario entre los que no tienen dueño; el que tenías queda sin dueño
export async function elegirMiCalendario(googleId: string): Promise<void> {
  if (import.meta.env.DEV && modoMaqueta) {
    elegirCalendarioDeMaqueta(googleId)
  } else {
    const { error } = await supabase.rpc('elegir_mi_calendario', { google_id: googleId })
    if (error) throw new ErrorDeCalendario(error.code === '42501' ? 'yaTieneDueno' : error.code === 'P0002' ? 'yaNoEsta' : 'otro')
  }
  await Promise.all(['miCalendario', 'calendariosLibres', 'agendas', 'calendarios'].map((clave) => consultas.invalidateQueries({ queryKey: [clave] })))
}

// Pide a Puente que mire ahora los calendarios compartidos (a lo más una vez por minuto entre todos; si no toca, no
// hace nada). Lo nuevo llega en unos segundos: useMiCalendario(true) lo trae solo.
export async function pedirBusqueda(): Promise<void> {
  if (import.meta.env.DEV && modoMaqueta) return
  const { error } = await supabase.rpc('buscar_calendarios')
  if (error) throw error
}
