import { useQuery } from '@tanstack/react-query'
import type { Tables } from './base.ts'
import { consultas } from './consultas.ts'
import { datosDeMaqueta, modoMaqueta } from './maqueta.ts'
import { supabase } from './supabase.ts'

export type Sede = Tables<'eventos_mapa'>
export type PuntoMapa = Pick<Sede, 'latitud' | 'longitud'>
const clave = (usuario: string) => ['eventos-mapa', usuario] as const

// Puntos sintéticos solo disponibles en el modo de pruebas.
const semillas: readonly Sede[] = [
  { evento: 'reunion-ana', latitud: 37.78, longitud: -122.40 },
  { evento: 'plug', latitud: 37.38, longitud: -122.01 },
  { evento: 'google', latitud: 37.43, longitud: -122.085 },
  { evento: 'sequoia', latitud: 37.42, longitud: -122.21 },
]
const pruebas = new Map<string, PuntoMapa | null>()

function locales() {
  return datosDeMaqueta().eventos.flatMap((e) => {
    if (e.cancelado_en) return []
    const punto = pruebas.has(e.id) ? pruebas.get(e.id) : semillas.find((s) => s.evento === e.id)
    return punto ? [{ evento: e.id, latitud: punto.latitud, longitud: punto.longitud }] : []
  })
}

export function useSedes(usuario: string) {
  return useQuery({
    queryKey: clave(usuario),
    enabled: Boolean(usuario),
    queryFn: async (): Promise<Sede[]> => {
      if (import.meta.env.DEV && modoMaqueta) return locales()
      const { data, error } = await supabase.from('eventos_mapa').select('evento,latitud,longitud')
      if (error) throw error
      return data ?? []
    },
    // No persistir recintos en la caché offline.
    meta: { sensible: true },
  })
}

export async function guardarSede(usuario: string, evento: string, punto: PuntoMapa | null) {
  if (import.meta.env.DEV && modoMaqueta) pruebas.set(evento, punto)
  else {
    const { error } = punto
      ? await supabase.from('eventos_mapa').upsert({ evento, ...punto })
      : await supabase.from('eventos_mapa').delete().eq('evento', evento)
    if (error) throw error
  }
  await consultas.invalidateQueries({ queryKey: clave(usuario) })
}
