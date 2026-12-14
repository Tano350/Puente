// El dólar en pesos chilenos, para los gastos en pesos. Puente lleva todo en dólares; un gasto en pesos guarda además
// los pesos y el valor del dólar con que se pasaron. El dólar va en centavos de peso (1.029,09 → 102909), como los
// montos van en centavos de dólar: así las cuentas son con enteros y dan lo mismo que en la base
// (gastos_pesos_monto_check, en supabase/migrations/20261216000000_gastos_en_pesos.sql).
// El dólar del día es el dólar observado del Banco Central, que publica mindicador.cl; un día sin valor (fin de semana
// o feriado) usa el del último día hábil anterior. No depende de React ni del navegador: se prueba con node.

export type ValorDelDolar = { fecha: string; centavos: number }

// Lo razonable para un dólar escrito a mano, en centavos de peso: entre $ 100 y $ 10.000. Fuera de eso es un error de
// tipeo (un "1" o un "1029009"), no un dólar.
export const DOLAR_MINIMO = 10_000
export const DOLAR_MAXIMO = 1_000_000

export const dolarRazonable = (centavos: number) => centavos >= DOLAR_MINIMO && centavos <= DOLAR_MAXIMO

// La serie como la entrega mindicador.cl ({ serie: [{ fecha: '2026-12-11T03:00:00.000Z', valor: 1029.09 }, …] }),
// del día más nuevo al más viejo. La fecha viene a medianoche de Chile en UTC, así que sus primeros 10 caracteres
// son el día. Lo que no se entiende se salta.
export function leerSerie(respuesta: unknown): ValorDelDolar[] {
  const serie = typeof respuesta === 'object' && respuesta !== null && 'serie' in respuesta ? respuesta.serie : null
  if (!Array.isArray(serie)) return []
  const valores: ValorDelDolar[] = []
  for (const dato of serie as unknown[]) {
    if (typeof dato !== 'object' || dato === null) continue
    const { fecha, valor } = dato as { fecha?: unknown; valor?: unknown }
    if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(fecha) || typeof valor !== 'number' || !Number.isFinite(valor) || valor <= 0) continue
    valores.push({ fecha: fecha.slice(0, 10), centavos: Math.round(valor * 100) })
  }
  return valores.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0))
}

// El dólar de un día: el de ese día o, si no tiene, el del último día anterior que tenga. null si la serie no llega.
export function dolarDelDia(serie: ValorDelDolar[], fecha: string): ValorDelDolar | null {
  let mejor: ValorDelDolar | null = null
  for (const v of serie) if (v.fecha <= fecha && (!mejor || v.fecha > mejor.fecha)) mejor = v
  return mejor
}

// Pesos a centavos de dólar, al centavo más cercano (la mitad, hacia arriba): pesos × 10.000 / dólar en centavos de peso
export function aDolares(pesos: number, dolar: number): number {
  const a = BigInt(pesos) * 10_000n
  const b = BigInt(dolar)
  return Number((2n * a + b) / (2n * b))
}

// Montos exactos en pesos: la parte de cada uno en dólares, proporcional a sus pesos y sumando justo el total en
// dólares. Cada una recibe lo suyo sin fracción de centavo, y los centavos que faltan van a las de fracción más grande
// (a igual fracción, a las primeras de la lista). Si los pesos no suman el total (todavía se están escribiendo), cada
// parte se pasa por separado.
export function repartirEnDolares(partes: { persona: string; pesos: number }[], totalPesos: number, totalCentavos: number, dolar: number): { persona: string; monto: number; pesos: number }[] {
  const suma = partes.reduce((s, p) => s + p.pesos, 0)
  if (suma !== totalPesos || totalPesos <= 0) return partes.map((p) => ({ ...p, monto: aDolares(p.pesos, dolar) }))
  const total = BigInt(totalCentavos)
  const divisor = BigInt(totalPesos)
  const cuentas = partes.map((p, i) => {
    const exacto = BigInt(p.pesos) * total
    return { i, monto: Number(exacto / divisor), resto: exacto % divisor }
  })
  let faltan = totalCentavos - cuentas.reduce((s, c) => s + c.monto, 0)
  const porResto = [...cuentas].sort((a, b) => (a.resto === b.resto ? a.i - b.i : a.resto > b.resto ? -1 : 1))
  for (const c of porResto) {
    if (faltan <= 0) break
    c.monto += 1
    faltan -= 1
  }
  return partes.map((p, i) => ({ ...p, monto: cuentas[i].monto }))
}
