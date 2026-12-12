import type { Persona } from '../../datos/consultas.ts'
import { estaAlla, tieneFechas } from '../../datos/estadia.ts'
import type { Gasto, Parte } from '../../datos/gastos.ts'

// Reglas de Gastos que no dependen de la pantalla. Se prueban con node (reglas.test.ts).

// Con quiénes parte "Entre quiénes": los que están allá el día del gasto y los que no pusieron fechas (no se sabe que
// no estén). Antes o después del viaje, cuando nadie con fechas está allá ese día, parte con todos: también con quien
// paga, que ya puso las suyas.
export function presentes(gente: Persona[], fecha: string): string[] {
  if (!gente.some((p) => estaAlla(p, fecha))) return gente.map((p) => p.id)
  return gente.filter((p) => !tieneFechas(p) || estaAlla(p, fecha)).map((p) => p.id)
}

// Desde cuánto se pregunta antes de anotar: US$ 1.000, en centavos. Ataja los montos escritos en pesos, porque Puente
// anota en dólares.
export const MONTO_ALTO = 100_000

// Se pregunta si el monto pasa de US$ 1.000 y no es el que el gasto ya tenía: al editar otra cosa no se vuelve a preguntar
export function preguntarMonto(total: number, antes?: number): boolean {
  return total > MONTO_ALTO && total !== antes
}

// Los gastos compartidos que pagaste sin tener parte. En tu rendición va tu parte de cada gasto, así que estos no
// aparecen; la rendición los nombra para que no parezca que faltan.
export function pagadosSinParte<G extends Pick<Gasto, 'id' | 'pagado_por' | 'division'>>(gastos: G[], partes: Pick<Parte, 'gasto' | 'persona' | 'monto'>[], yo: string): G[] {
  const conParte = new Set(partes.filter((p) => p.persona === yo && p.monto > 0).map((p) => p.gasto))
  return gastos.filter((g) => g.division !== 'solo' && g.pagado_por === yo && !conParte.has(g.id))
}
