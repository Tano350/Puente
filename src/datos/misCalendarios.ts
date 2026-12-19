import { useQuery } from '@tanstack/react-query'
import { consultas } from './consultas.ts'
import { diaEn, momento, sumarDias } from './fechas.ts'
import { calendariosMiosDeMaqueta, cambiarMisCalendariosDeMaqueta, eventosMiosDeMaqueta, misCalendariosDeMaqueta, modoMaqueta } from './maqueta.ts'
import { supabase } from './supabase.ts'

// «Mis calendarios»: lo que cada uno quiere ver aquí de su Google Calendar, solo para sí (lo que ve el grupo es otra
// cosa: «Tu calendario», en agendas.ts). Se conecta con un permiso de solo lectura y se elige qué calendarios ver;
// aparte, con otro permiso, Puente puede dejar en uno de ellos una copia de los eventos que uno crea.
// Todo pasa por /api/google-personal, que guarda el permiso cifrado. Nada de esto se guarda en el dispositivo
// (meta.sensible). Mientras al servidor le falten sus llaves dice que no está disponible, y en el Calendario no aparece.

export type MisCalendarios = {
  disponible: boolean
  conectado: boolean
  // Los que se ven aquí
  elegidos: string[]
  // Si hay permiso para dejar copias y en qué calendario van (null: no se copia)
  puedeCopiar: boolean
  copiarEn: string | null
}
export type CalendarioMio = { id: string; titulo: string; recibeCopias: boolean }
// Un evento tal como viene de Google: los de todo el día traen solo la fecha, y el fin es el día siguiente
export type EventoMio = { id: string; title: string | null; start: string; end: string }
// Lo mismo, cortado por día de California
export type BloqueMio = { id: string; titulo: string | null; inicio: string; fin: string; todoElDia: boolean }

// Por qué no se pudo: no dio el permiso, eligió otra cuenta, ese calendario no recibe copias, la conexión venció u otra cosa
export type MotivoMisCalendarios = 'permiso' | 'cuenta' | 'destino' | 'reconectar' | 'otro'
export class ErrorDeMisCalendarios extends Error {
  readonly motivo: MotivoMisCalendarios
  constructor(motivo: MotivoMisCalendarios) {
    super(motivo)
    this.motivo = motivo
  }
}
export const motivoDe = (error: unknown): MotivoMisCalendarios => (error instanceof ErrorDeMisCalendarios ? error.motivo : 'otro')

const MOTIVOS: Record<string, MotivoMisCalendarios> = { permission: 'permiso', account: 'cuenta', destination: 'destino', reconnect: 'reconectar' }
type Respuesta = {
  configured?: boolean
  connected?: boolean
  selected?: string[]
  writeEnabled?: boolean
  destination?: string | null
  calendars?: { id: string; title: string; writable?: boolean }[]
  events?: EventoMio[]
  partial?: boolean
  pending?: boolean
  failed?: boolean
  url?: string
  error?: string
}

async function pedir(action: string, datos: Record<string, unknown> = {}): Promise<Respuesta> {
  const { data } = await supabase.auth.getSession()
  if (!data.session) throw new ErrorDeMisCalendarios('otro')
  const respuesta = await fetch('/api/google-personal', {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` },
    body: JSON.stringify({ action, ...datos }),
  })
  const cuerpo = (await respuesta.json()) as Respuesta
  if (!respuesta.ok) throw new ErrorDeMisCalendarios(MOTIVOS[cuerpo.error ?? ''] ?? 'otro')
  return cuerpo
}

// ---------- Para leer ----------
const CLAVE = 'misCalendarios'
const claveEstado = (persona: string) => [CLAVE, persona, 'estado']
const MINUTO = 60_000
// Nada queda en el dispositivo, y en la memoria, solo un rato
const privado = { meta: { sensible: true }, gcTime: 10 * MINUTO }

export function useMisCalendarios(persona: string | undefined) {
  return useQuery({
    queryKey: [CLAVE, persona, 'estado'],
    enabled: persona !== undefined,
    staleTime: 5 * MINUTO,
    ...privado,
    queryFn: async (): Promise<MisCalendarios> => {
      if (import.meta.env.DEV && modoMaqueta) return misCalendariosDeMaqueta()
      const r = await pedir('status')
      return { disponible: r.configured === true, conectado: r.connected === true, elegidos: r.selected ?? [], puedeCopiar: r.writeEnabled === true, copiarEn: r.destination ?? null }
    },
  })
}

// Los calendarios de tu cuenta, para elegir
export function useCalendariosMios(persona: string, activa: boolean) {
  return useQuery({
    queryKey: [CLAVE, persona, 'calendarios'],
    enabled: activa,
    ...privado,
    queryFn: async (): Promise<CalendarioMio[]> => {
      if (import.meta.env.DEV && modoMaqueta) return calendariosMiosDeMaqueta
      return ((await pedir('list')).calendars ?? []).map((c) => ({ id: c.id, titulo: c.title, recibeCopias: c.writable === true }))
    },
  })
}

// Lo de los calendarios elegidos entre dos días (los dos incluidos). "faltan": alguno no se pudo traer.
export function useBloquesMios(persona: string | undefined, activa: boolean, primero: string, ultimo: string) {
  return useQuery({
    queryKey: [CLAVE, persona, 'bloques', primero, ultimo],
    enabled: persona !== undefined && activa,
    refetchInterval: 5 * MINUTO,
    ...privado,
    queryFn: async (): Promise<{ bloques: BloqueMio[]; faltan: boolean }> => {
      const despues = sumarDias(ultimo, 1)
      if (import.meta.env.DEV && modoMaqueta) return { bloques: porDias(eventosMiosDeMaqueta(), primero, despues), faltan: false }
      const r = await pedir('events', { start: momento(primero, '00:00'), end: momento(despues, '00:00') })
      return { bloques: porDias(r.events ?? [], primero, despues), faltan: r.partial === true }
    },
  })
}

// Cada evento, cortado por día de California, entre "primero" y el día antes de "despues"
export function porDias(eventos: EventoMio[], primero: string, despues: string): BloqueMio[] {
  const bloques: BloqueMio[] = []
  for (const e of eventos) {
    const todoElDia = e.start.length === 10
    if (!todoElDia && (Number.isNaN(Date.parse(e.start)) || Number.isNaN(Date.parse(e.end)))) continue
    const desde = todoElDia ? e.start : diaEn(e.start)
    const hasta = todoElDia ? e.end : sumarDias(diaEn(e.end), 1)
    for (let dia = desde < primero ? primero : desde; dia < hasta && dia < despues; dia = sumarDias(dia, 1)) {
      const medianoche = momento(dia, '00:00')
      const siguiente = momento(sumarDias(dia, 1), '00:00')
      const inicio = todoElDia || Date.parse(e.start) < Date.parse(medianoche) ? medianoche : e.start
      const fin = todoElDia || Date.parse(e.end) > Date.parse(siguiente) ? siguiente : e.end
      if (Date.parse(fin) > Date.parse(inicio)) bloques.push({ id: `mio ${e.id} ${dia}`, titulo: e.title, inicio, fin, todoElDia })
    }
  }
  return bloques
}

// Las copias: cada evento que uno crea, cambia o cancela deja en la base su copia pendiente, y esto las va guardando en
// Google de a unas pocas. "mios" cambia cuando cambia algo de los eventos que uno creó. "faltan": quedan por guardar.
export function useCopias(persona: string, copiarEn: string | null, mios: string) {
  return useQuery({
    queryKey: [CLAVE, persona, 'copias', copiarEn, mios],
    enabled: copiarEn !== null,
    staleTime: Infinity,
    refetchInterval: ({ state }) => (state.status === 'error' || state.data?.fallo ? 5 * MINUTO : state.data?.faltan ? 5_000 : false),
    ...privado,
    queryFn: async (): Promise<{ faltan: boolean; fallo: boolean }> => {
      if (import.meta.env.DEV && modoMaqueta) return { faltan: false, fallo: false }
      const r = await pedir('sync')
      return { faltan: r.pending === true, fallo: r.failed === true }
    },
  })
}

// ---------- Para conectarse ----------
const NONCE = 'puente.misCalendarios'

// Va a Google a dar el permiso (con "copiar", también el de dejar copias). Al volver, vueltaDeGoogle() lo recibe.
export async function conectar(persona: string, copiar = false): Promise<void> {
  if (import.meta.env.DEV && modoMaqueta) {
    cambiarMisCalendariosDeMaqueta({ conectado: true, puedeCopiar: copiar })
    await consultas.invalidateQueries({ queryKey: claveEstado(persona) })
    return
  }
  const nonce = crypto.randomUUID()
  localStorage.setItem(NONCE, nonce)
  const { url } = await pedir('start', { nonce, write: copiar })
  // Solo a Google
  if (!url || new URL(url).origin !== 'https://accounts.google.com') throw new ErrorDeMisCalendarios('otro')
  window.location.assign(url)
}

// Lo que trae la dirección al volver de Google: se lee una vez y se borra. "codigo" en null: no dio el permiso (o la
// vuelta no es de una conexión que haya partido en este dispositivo). null: no viene de Google.
export type VueltaDeGoogle = { codigo: string | null; estado: string | null; nonce: string | null }
export function vueltaDeGoogle(): VueltaDeGoogle | null {
  const datos = new URLSearchParams(window.location.hash.slice(1))
  if (!datos.has('google_code') && !datos.has('google_denied')) return null
  const nonce = localStorage.getItem(NONCE)
  localStorage.removeItem(NONCE)
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  return { codigo: nonce ? datos.get('google_code') : null, estado: datos.get('google_state'), nonce }
}

export async function terminarConexion(persona: string, { codigo, estado, nonce }: VueltaDeGoogle): Promise<void> {
  if (!codigo) throw new ErrorDeMisCalendarios('permiso')
  await pedir('finish', { code: codigo, state: estado, nonce })
  await consultas.invalidateQueries({ queryKey: [CLAVE, persona] })
}

// ---------- Para escribir ----------
const poner = (persona: string, cambios: Partial<MisCalendarios>) => consultas.setQueryData<MisCalendarios>(claveEstado(persona), (antes) => antes && { ...antes, ...cambios })

// Los interruptores cambian ya; guardarElegidos lo manda (si falla, vuelve lo que dice el servidor)
export const mostrarElegidos = (persona: string, elegidos: string[]) => poner(persona, { elegidos })

export async function guardarElegidos(persona: string, ids: string[]): Promise<void> {
  try {
    if (import.meta.env.DEV && modoMaqueta) cambiarMisCalendariosDeMaqueta({ elegidos: ids })
    else await pedir('select', { ids })
  } catch (error) {
    await consultas.invalidateQueries({ queryKey: claveEstado(persona) })
    throw error
  }
  await consultas.invalidateQueries({ queryKey: [CLAVE, persona, 'bloques'] })
}

// Dónde dejar las copias (null: no copiar). Las que ya estén en Google no se tocan.
export async function elegirCopia(persona: string, calendario: string | null): Promise<void> {
  if (import.meta.env.DEV && modoMaqueta) cambiarMisCalendariosDeMaqueta({ copiarEn: calendario })
  else await pedir('destination', { id: calendario })
  poner(persona, { copiarEn: calendario })
}

export async function desconectar(persona: string): Promise<void> {
  const sinNada = { conectado: false, elegidos: [], puedeCopiar: false, copiarEn: null }
  if (import.meta.env.DEV && modoMaqueta) cambiarMisCalendariosDeMaqueta(sinNada)
  else await pedir('disconnect')
  poner(persona, sinNada)
  for (const parte of ['calendarios', 'bloques', 'copias']) consultas.removeQueries({ queryKey: [CLAVE, persona, parte] })
}
