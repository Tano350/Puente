import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database, Tables } from '../../src/datos/base.ts'
import { direccionDeLaBase, llavePublica } from './entorno.ts'
import { nombreDe } from './formato.ts'
import type { Pase } from './pase.ts'
import { Problema } from './problema.ts'

export type Base = SupabaseClient<Database>
export type Persona = Tables<'personas'>

// Lo que tiene cada herramienta al correr. "base" lleva el pase de la persona: la base aplica las mismas reglas (RLS
// y funciones) que en la app, y los avisos salen igual, desde la base. Lo de la persona se trae una vez por pedido.
export type Contexto = {
  base: Base
  // Quien conectó a Claude o ChatGPT
  yo: () => Promise<Persona>
  // Los que siguen en Puente (sin los sacados)
  personas: () => Promise<Persona[]>
  // { id, nombre } de una persona, para mostrar quién es quién; null si no hay
  quien: (id: string | null | undefined) => Promise<{ id: string; nombre: string } | null>
  ahora: () => Date
}

export function crearBase(pase: Pase): Base {
  return createClient<Database>(direccionDeLaBase(), llavePublica(), { accessToken: async () => pase.token })
}

export function crearContexto(usuario: string, base: Base, ahora: () => Date = () => new Date()): Contexto {
  let yo: Promise<Persona> | undefined
  let personas: Promise<Persona[]> | undefined
  const contexto: Contexto = {
    base,
    ahora,
    yo: () =>
      (yo ??= (async () => {
        const { data, error } = await base.from('personas').select('*').eq('usuario', usuario).is('sacada_en', null).maybeSingle()
        if (error) throw error
        if (!data) throw new Problema('Esta cuenta ya no está en Puente. Si es un error, habla con quien administra Puente.')
        return data
      })()),
    personas: () =>
      (personas ??= (async () => {
        const { data, error } = await base.from('personas').select('*').is('sacada_en', null)
        if (error) throw error
        return data
      })()),
    quien: async (id) => {
      if (!id) return null
      const persona = (await contexto.personas()).find((p) => p.id === id)
      return { id, nombre: persona ? nombreDe(persona) : 'Alguien que ya no está en Puente' }
    },
  }
  return contexto
}
