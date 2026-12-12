import type { Persona } from './consultas.ts'

// Las fechas de estadía de cada uno: días de California, sin hora. Van aparte (sin React ni Supabase) para poder
// probar con node lo que depende de ellas; grupo.ts las sigue exportando.

export type ConFechas = Persona & { llega: string; vuelve: string }

export function tieneFechas(persona: Persona): persona is ConFechas {
  return Boolean(persona.llega && persona.vuelve)
}

export function estaAlla(persona: Persona, dia: string): boolean {
  return tieneFechas(persona) && persona.llega <= dia && dia <= persona.vuelve
}
