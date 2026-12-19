import type { Persona } from '../../datos/consultas.ts'
import { aDolares, repartirEnDolares, type ValorDelDolar } from '../../datos/dolar.ts'
import { hoyEnCalifornia } from '../../datos/fechas.ts'
import {
  aCentavos,
  aPesos,
  CATEGORIAS,
  categoriaDe,
  centavosDelDolar,
  cifraPesos,
  plata,
  repartirIguales,
  type Categoria,
  type DatosGasto,
  type Division,
  type Gasto,
  type Parte,
} from '../../datos/gastos.ts'
import { primerNombre } from '../../datos/nombres.ts'
import type { Textos } from '../../textos.ts'
import { presentes } from './reglas.ts'

// Lo que se va llenando en "Nuevo gasto" o al editar uno. Los montos van como se escriben y pasan a centavos al anotar.
// Un gasto se puede escribir en pesos: se pasa a dólares con el dólar del día o con uno escrito a mano.

export type Moneda = 'dolares' | 'pesos'

export type Borrador = {
  titulo: string
  categoria: Categoria
  // Elegida a mano: ya no cambia con lo que se escribe
  categoriaFija: boolean
  // En qué se escriben el monto y los montos exactos
  moneda: Moneda
  monto: string
  fecha: string
  pagadoPor: string
  division: Division
  elegidos: string[]
  // Elegidos a mano: ya no cambian con la fecha
  elegidosFijos: boolean
  // Lo que se escribió para cada uno en montos exactos; queda aunque lo desmarquen
  exactos: Record<string, string>
  // En pesos: el dólar escrito a mano, en centavos de peso (null: el del día)
  dolarAMano: number | null
  // Al editar un gasto en pesos anotado con el dólar del día: ese dólar, que sigue mientras el gasto sea del mismo día
  // (así cambiar otra cosa no le cambia los montos). "fecha" es la del gasto.
  dolarGuardado: { fecha: string; centavos: number } | null
  // El grupo (null: ninguno)
  tema: string | null
}

export type Errores = { titulo?: string; monto?: string; dolar?: string; personas?: string; partes?: string[]; cuadra?: boolean }

// Lo que sale del borrador. En dólares (centavos): el total, si es un monto, y la parte de cada uno; "suma" es la de
// los montos exactos, en la moneda en que se escriben. En pesos, además: lo escrito, si es un monto, y el dólar con
// que se pasa (en centavos de peso; null mientras no haya). En dólares, esos dos van en null.
export type Cuenta = {
  total: number | null
  marcados: string[]
  pagador: string
  partes: { persona: string; monto: number; pesos: number | null }[]
  suma: number
  pesos: number | null
  dolar: number | null
}

const DIVISIONES = ['iguales', 'exactos', 'solo'] as const satisfies readonly Division[]
// Lo más que cabe en la base (centavos o pesos en un entero)
const MAXIMO = 2_147_483_647

// "US$ 1.234,56" sin "US$", como va en los campos
export const sinMoneda = (centavos: number) => plata(centavos).replace(/US\$\s?/, '')

// En los campos de monto solo caben cifras, puntos y comas
export const soloMonto = (texto: string) => texto.replace(/[^\d.,]/g, '')

const montoDe = (texto: string): number | null => {
  const centavos = aCentavos(texto)
  return centavos !== null && centavos <= MAXIMO ? centavos : null
}

const pesosDe = (texto: string): number | null => {
  const pesos = aPesos(texto)
  return pesos !== null && pesos <= MAXIMO ? pesos : null
}

// Lo escrito en un campo de monto: centavos en dólares, pesos en pesos
const leerEn = (moneda: Moneda) => (moneda === 'pesos' ? pesosDe : montoDe)

// Al salir del campo, el monto queda como "38,40" (en pesos, como "45.000")
export function ordenarMonto(texto: string, moneda: Moneda = 'dolares'): string {
  const valor = leerEn(moneda)(texto)
  if (valor === null) return texto
  return moneda === 'pesos' ? cifraPesos(valor) : sinMoneda(valor)
}

// Al cambiar de moneda queda el mismo número ("45000" en dólares pasa a ser $ 45.000): lo que se corrige es la
// moneda, no el monto. Lo que no se lee en la otra moneda queda como está (y la revisión al anotar lo marca).
export function enOtraMoneda(texto: string, moneda: Moneda): string {
  if (moneda === 'pesos') {
    const centavos = montoDe(texto)
    return centavos !== null && centavos % 100 === 0 ? cifraPesos(centavos / 100) : texto
  }
  const pesos = pesosDe(texto)
  return pesos !== null && pesos * 100 <= MAXIMO ? sinMoneda(pesos * 100) : texto
}

// "gente": las personas de la lista, en orden. Parte con quienes están allá hoy (antes o después del viaje, con todos).
export function borradorNuevo(yo: string, gente: Persona[]): Borrador {
  const fecha = hoyEnCalifornia()
  return {
    titulo: '',
    categoria: 'otro',
    categoriaFija: false,
    moneda: 'dolares',
    monto: '',
    fecha,
    pagadoPor: yo,
    division: 'iguales',
    elegidos: presentes(gente, fecha),
    elegidosFijos: false,
    exactos: {},
    dolarAMano: null,
    dolarGuardado: null,
    tema: null,
  }
}

// Los de tu último gasto compartido (el último que anotaste), en el orden de la lista; null si no hay
export function ultimoGrupo(gastos: Gasto[], partes: Parte[], yo: string, orden: string[]): string[] | null {
  const ultimo = gastos.filter((g) => g.creado_por === yo && g.division !== 'solo').reduce<Gasto | null>((a, g) => (!a || g.creado_en > a.creado_en ? g : a), null)
  if (!ultimo) return null
  const suyas = new Set(partes.filter((p) => p.gasto === ultimo.id).map((p) => p.persona))
  const grupo = orden.filter((id) => suyas.has(id))
  return grupo.length ? grupo : null
}

// Al editar parte con lo que tiene el gasto. Si la categoría no es la que se adivina del título, la eligieron a mano.
// Uno en pesos se edita en pesos (salvo que en montos exactos falten los pesos de alguien: entonces, en dólares).
export function borradorDe(gasto: Gasto, partes: Parte[]): Borrador {
  const categoria = CATEGORIAS.find((c) => c === gasto.categoria) ?? 'otro'
  const division = DIVISIONES.find((d) => d === gasto.division) ?? 'iguales'
  const dolar = centavosDelDolar(gasto)
  const enPesos = dolar !== null && gasto.pesos != null && (division !== 'exactos' || partes.every((p) => p.pesos != null))
  return {
    titulo: gasto.titulo,
    categoria,
    categoriaFija: categoria !== categoriaDe(gasto.titulo),
    moneda: enPesos ? 'pesos' : 'dolares',
    monto: enPesos && gasto.pesos != null ? cifraPesos(gasto.pesos) : sinMoneda(gasto.monto),
    fecha: gasto.fecha,
    pagadoPor: gasto.pagado_por,
    division,
    elegidos: partes.map((p) => p.persona),
    elegidosFijos: true,
    exactos: division === 'exactos' ? Object.fromEntries(partes.map((p) => [p.persona, enPesos ? cifraPesos(p.pesos ?? 0) : sinMoneda(p.monto)])) : {},
    dolarAMano: enPesos && gasto.dolar_a_mano ? dolar : null,
    dolarGuardado: enPesos && !gasto.dolar_a_mano && dolar !== null ? { fecha: gasto.fecha, centavos: dolar } : null,
    tema: gasto.tema ?? null,
  }
}

// Lo que el gasto tenía guardado, para ver si cambió algo
export function datosGuardados(gasto: Gasto, partes: Parte[]): DatosGasto {
  const dolar = centavosDelDolar(gasto)
  return {
    titulo: gasto.titulo,
    categoria: CATEGORIAS.find((c) => c === gasto.categoria) ?? 'otro',
    monto: gasto.monto,
    fecha: gasto.fecha,
    pagado_por: gasto.pagado_por,
    division: DIVISIONES.find((d) => d === gasto.division) ?? 'iguales',
    partes: partes.map(({ persona, monto, pesos }) => ({ persona, monto, pesos: pesos ?? null })),
    pesos: dolar !== null ? gasto.pesos : null,
    dolar: dolar !== null ? dolar / 100 : null,
    dolar_a_mano: dolar !== null && Boolean(gasto.dolar_a_mano),
    tema: gasto.tema ?? null,
  }
}

// El dólar con que se pasan los pesos, en centavos de peso: el escrito a mano; si no, el que ya tenía el gasto (si
// sigue siendo del mismo día) o el del día. null si todavía no hay.
export function dolarEnUso(b: Borrador, delDia: ValorDelDolar | null): number | null {
  if (b.dolarAMano !== null) return b.dolarAMano
  if (b.dolarGuardado && b.dolarGuardado.fecha === b.fecha) return b.dolarGuardado.centavos
  return delDia?.centavos ?? null
}

// "orden": los ids de la lista. Al editar, si siguen las mismas personas y el mismo total en partes iguales,
// cada uno conserva su parte (los centavos sobrantes no se cambian de dueño). "delDia": el dólar del día del gasto.
// En pesos, los montos exactos de cada uno se pasan a dólares de modo que sumen justo el total.
export function cuentaDe(b: Borrador, orden: string[], yo: string, antes?: DatosGasto, delDia: ValorDelDolar | null = null): Cuenta {
  const enPesos = b.moneda === 'pesos'
  const leer = leerEn(b.moneda)
  const escrito = leer(b.monto)
  const dolar = enPesos ? dolarEnUso(b, delDia) : null
  const total = !enPesos ? escrito : escrito !== null && dolar !== null ? aDolares(escrito, dolar) : null
  const marcados = orden.filter((id) => b.elegidos.includes(id))
  const pagador = b.division === 'solo' ? yo : b.pagadoPor
  const escritos = marcados.map((persona) => ({ persona, valor: leer(b.exactos[persona] ?? '') ?? 0 }))
  const suma = escritos.reduce((s, p) => s + p.valor, 0)
  let partes: Cuenta['partes'] = []
  if (b.division === 'solo') partes = [{ persona: yo, monto: total ?? 0, pesos: null }]
  else if (b.division === 'exactos') {
    if (!enPesos) partes = escritos.map(({ persona, valor }) => ({ persona, monto: valor, pesos: null }))
    else if (dolar === null) partes = escritos.map(({ persona, valor }) => ({ persona, monto: 0, pesos: valor }))
    else partes = repartirEnDolares(escritos.map(({ persona, valor }) => ({ persona, pesos: valor })), escrito ?? 0, total ?? 0, dolar)
  } else if (marcados.length > 0) {
    const mismas = antes?.division === 'iguales' && antes.monto === total && antes.partes.length === marcados.length && antes.partes.every((p) => marcados.includes(p.persona))
    partes = mismas
      ? marcados.map((persona) => ({ persona, monto: antes.partes.find((p) => p.persona === persona)?.monto ?? 0, pesos: null }))
      : repartirIguales(total ?? 0, marcados).map((p) => ({ ...p, pesos: null }))
  }
  return { total, marcados, pagador, partes, suma, pesos: enPesos ? escrito : null, dolar }
}

export function validar(b: Borrador, c: Cuenta, t: Textos['gastos']['anotar']): Errores {
  const enPesos = b.moneda === 'pesos'
  const leer = leerEn(b.moneda)
  // Lo escrito, en su moneda
  const escrito = enPesos ? c.pesos : c.total
  const sinMonto = !b.monto.trim() || escrito === 0
  const exactos = b.division === 'exactos'
  return {
    titulo: b.titulo.trim() ? undefined : t.faltaQue,
    monto: sinMonto ? t.faltaMonto : escrito === null ? (enPesos ? t.pesosRaro : t.montoRaro) : c.total === 0 ? t.muyPoco : undefined,
    dolar: enPesos && c.dolar === null ? t.faltaDolar : undefined,
    personas: b.division !== 'solo' && c.marcados.length === 0 ? t.faltaPersona : undefined,
    partes: exactos ? c.marcados.filter((id) => (b.exactos[id] ?? '').trim() && leer(b.exactos[id] ?? '') === null) : undefined,
    cuadra: exactos && escrito !== null && c.marcados.length > 0 && c.suma !== escrito,
  }
}

export const hayErrores = (e: Errores) => Boolean(e.titulo || e.monto || e.dolar || e.personas || e.partes?.length || e.cuadra)

// Lo que se anota; solo con un borrador sin errores
export function datosDe(b: Borrador, c: Cuenta): DatosGasto {
  const dolar = b.moneda === 'pesos' && c.pesos !== null ? c.dolar : null
  return {
    titulo: b.titulo.trim(),
    categoria: b.categoria,
    monto: c.total ?? 0,
    fecha: b.fecha,
    pagado_por: c.pagador,
    division: b.division,
    partes: c.partes,
    pesos: dolar !== null ? c.pesos : null,
    dolar: dolar !== null ? dolar / 100 : null,
    dolar_a_mano: dolar !== null && b.dolarAMano !== null,
    tema: b.tema,
  }
}

export function mismosDatos(a: DatosGasto, b: DatosGasto): boolean {
  const clave = (d: DatosGasto) =>
    JSON.stringify([
      d.titulo,
      d.categoria,
      d.monto,
      d.fecha,
      d.pagado_por,
      d.division,
      d.pesos ?? null,
      d.dolar ?? null,
      d.pesos != null && d.dolar_a_mano,
      d.tema ?? null,
      [...d.partes].sort((x, y) => x.persona.localeCompare(y.persona)).map((p) => [p.persona, p.monto, p.pesos ?? null]),
    ])
  return clave(a) === clave(b)
}

// El primer nombre de cada uno; con dos del mismo nombre, va también la inicial del apellido
export function nombresCortos(personas: Persona[]): Map<string, string> {
  const primeros = personas.map((p) => primerNombre(p))
  return new Map(
    personas.map((p, i) => {
      const apellido = p.nombre?.trim().split(/\s+/).slice(1).pop()
      const repetido = primeros.indexOf(primeros[i]) !== primeros.lastIndexOf(primeros[i])
      return [p.id, apellido && repetido ? `${primeros[i]} ${apellido[0]}.` : primeros[i]]
    }),
  )
}
