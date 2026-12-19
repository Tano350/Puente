import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { esFirmaPdf, esRutaPdf, leerPdfBoleta } from './boletaPdf.ts'
import { boletaEnDispositivo, guardarBoletaDeDireccion } from './boletasEnDispositivo.ts'
import type { Json, Tables } from './base.ts'
import { consultas } from './consultas.ts'
import { leerFoto } from './fotos.ts'
import { plano } from './grupo.ts'
import { dolarDelAñoAnterior, dolarDelDia, leerSerie, pedirAñoAnterior, type ValorDelDolar } from './dolar.ts'
import { conBoleta, conGasto, conPartes, conRendicion, ordenDeGastos } from './enEspera.ts'
import { boletaDeMaqueta, cambiarGastosDeMaqueta, dolarDeMaqueta, gastosDeMaqueta, modoMaqueta, personaDeMaqueta } from './maqueta.ts'
import { esYaMarcado, vistoHasta } from './pagos.ts'
import { supabase } from './supabase.ts'
import { transferencias, type Transferencia } from './saldar.ts'
import {
  asegurarSesion,
  boletaGuardada,
  cambiarPendiente,
  conPendientes,
  escribir,
  guardarBoleta,
  miId,
  pendientesDe,
  registrarEscritura,
  soltarBoleta,
  soltarPendiente,
  type BoletaGuardada,
} from './sinSenal.ts'

// Gastos del viaje: todo en dólares, guardado en centavos. Un gasto "solo" es de una persona: no se divide y solo
// ella lo ve. Anotar y cambiar pasan por funciones de la base que revisan que las partes sumen el total.
// Un gasto se puede anotar en pesos chilenos: se pasa a dólares con el dólar del día (o uno escrito a mano) y guarda
// también los pesos y ese dólar (dolar.ts).
// Sin señal se puede anotar (con foto) y marcar qué rindes: queda en espera y sube después (sinSenal.ts).

export type Gasto = Tables<'gastos'>
export type Parte = Tables<'partes'>
export type Pago = Tables<'pagos'>
export type Rendicion = Tables<'rendiciones'>
export type Division = 'iguales' | 'exactos' | 'solo'
export const CATEGORIAS = ['auto', 'tren', 'bici', 'comida', 'cafe', 'super', 'entrada', 'alojamiento', 'otro'] as const
export type Categoria = (typeof CATEGORIAS)[number]
export type { Transferencia }
export { esYaMarcado }

// El dólar de un gasto en pesos, en centavos de peso (la base lo guarda con dos decimales); null en uno en dólares. Lo
// guardado antes de los pesos no trae esos campos.
export const centavosDelDolar = (gasto: Gasto): number | null =>
  gasto.pesos != null && gasto.dolar != null ? Math.round(Number(gasto.dolar) * 100) : null

// ---------- Plata ----------
// Formato y lectura de montos según el idioma (en plata.ts, que se prueba aparte)
export { aCentavos, aPesos, cifraDolar, cifraPesos, plata, plataPesos, signoPesos, valorDolar } from './plata.ts'
export type { ValorDelDolar }

// Partes iguales: los centavos que sobran van a los primeros de la lista, para que la suma dé exacta
export function repartirIguales(monto: number, personas: string[]): { persona: string; monto: number }[] {
  const base = Math.floor(monto / personas.length)
  const sobran = monto - base * personas.length
  return personas.map((persona, i) => ({ persona, monto: base + (i < sobran ? 1 : 0) }))
}

// El ícono se elige solo según lo que se escribe (y se puede cambiar)
const PISTAS: [Categoria, RegExp][] = [
  ['auto', /uber|lyft|taxi|auto|estacionamiento|bencina|gasolina|peaje/],
  ['tren', /caltrain|tren|bart|metro|muni|bus\b|micro/],
  ['bici', /bici|bike|scooter|patineta/],
  ['cafe', /cafe|coffee|starbucks|philz|blue bottle/],
  ['comida', /cena|almuerzo|desayuno|comida|restaurant|pizza|burger|sushi|taco|food|once/],
  ['super', /super|walmart|trader|safeway|costco|whole foods|target|farmacia|cvs|walgreens/],
  ['entrada', /entrada|ticket|museo|museum|tour|parque|park|concierto|partido/],
  ['alojamiento', /airbnb|hotel|hostal|hostel|motel|alojamiento|arriendo|lodging|\binn\b/],
]
export function categoriaDe(titulo: string): Categoria {
  const t = plano(titulo)
  return PISTAS.find(([, pista]) => pista.test(t))?.[0] ?? 'otro'
}

// ---------- Lo que hay ----------
// Los gastos que ves, sin los eliminados, del más nuevo al más viejo
export function useGastos() {
  return useQuery({
    queryKey: ['gastos'],
    queryFn: async (): Promise<Gasto[]> => {
      if (import.meta.env.DEV && modoMaqueta) {
        return conPendientes(
          'gastos',
          gastosDeMaqueta()
            .gastos.filter((g) => !g.borrado_en)
            .sort(ordenDeGastos),
        )
      }
      const { data, error } = await supabase.from('gastos').select('*').is('borrado_en', null).order('fecha', { ascending: false }).order('creado_en', { ascending: false })
      if (error) throw error
      return conPendientes('gastos', data)
    },
  })
}

// Las partes de los gastos que ves (las de los eliminados también, para deshacer)
export function usePartes() {
  return useQuery({
    queryKey: ['partes'],
    queryFn: async (): Promise<Parte[]> => {
      if (import.meta.env.DEV && modoMaqueta) return conPendientes('partes', gastosDeMaqueta().partes)
      const { data, error } = await supabase.from('partes').select('*')
      if (error) throw error
      return conPendientes('partes', data)
    },
  })
}

export function usePagos() {
  return useQuery({
    queryKey: ['pagos'],
    queryFn: async (): Promise<Pago[]> => {
      if (import.meta.env.DEV && modoMaqueta) return gastosDeMaqueta().pagos.filter((p) => !p.borrado_en)
      const { data, error } = await supabase.from('pagos').select('*').is('borrado_en', null).order('creado_en')
      if (error) throw error
      return data
    },
  })
}

// Los gastos que rindes (solo los tuyos)
export function useRendiciones() {
  return useQuery({
    queryKey: ['rendiciones'],
    queryFn: async (): Promise<Rendicion[]> => {
      if (import.meta.env.DEV && modoMaqueta) return conPendientes('rendiciones', gastosDeMaqueta().rendiciones)
      const { data, error } = await supabase.from('rendiciones').select('*')
      if (error) throw error
      return conPendientes('rendiciones', data)
    },
  })
}

// ---------- El dólar en pesos ----------
// El dólar observado de cada día (del Banco Central de Chile), que publica mindicador.cl. Se pide la serie de un año y
// queda guardada en el dispositivo con las demás consultas: sin señal sirve la última que se trajo. A mindicador.cl solo
// se le pide el año; no va nada de nadie.
function useSerieDelDolar(año: number, pedir: boolean) {
  return useQuery({
    queryKey: ['dolar', año],
    enabled: pedir,
    // Cada día hábil suma un valor. Una serie vacía (a comienzos de año, o la que quedó guardada de una respuesta con
    // error) se vuelve a pedir cada vez
    staleTime: (consulta) => (consulta.state.data?.length ? 6 * 60 * 60_000 : 0),
    queryFn: async (): Promise<ValorDelDolar[]> => {
      if (import.meta.env.DEV && modoMaqueta) return dolarDeMaqueta(año)
      // Con mala señal no se espera para siempre: se puede escribir a mano
      const control = new AbortController()
      const reloj = window.setTimeout(() => control.abort(), 10_000)
      try {
        const respuesta = await fetch(`https://mindicador.cl/api/dolar/${año}`, { signal: control.signal })
        if (!respuesta.ok) throw new Error(`mindicador.cl respondió ${respuesta.status}`)
        // Un error con 200 no se guarda como si fuera la serie, ni borra la que ya había
        const serie = leerSerie(await respuesta.json())
        if (!serie) throw new Error('mindicador.cl no trajo la serie del dólar')
        return serie
      } finally {
        window.clearTimeout(reloj)
      }
    },
  })
}

// El dólar para la fecha de un gasto: el de ese día o el del último día hábil antes. A comienzos de año, mientras no hay
// dólar del año nuevo, sirve el de fin del anterior (solo de una semana antes o menos). Solo se pide con "pedir" (un
// gasto en pesos); "buscando": todavía no hay con qué responder.
export function useDolarDelDia(fecha: string, pedir: boolean): { dolar: ValorDelDolar | null; buscando: boolean } {
  const valida = /^\d{4}-\d{2}-\d{2}$/.test(fecha)
  const año = valida ? Number(fecha.slice(0, 4)) : 0
  const este = useSerieDelDolar(año, valida && pedir)
  const deEste = este.data ? dolarDelDia(este.data, fecha) : null
  const trayendo = (consulta: { isPending: boolean; fetchStatus: string }) => consulta.isPending && consulta.fetchStatus === 'fetching'
  const anterior = useSerieDelDolar(año - 1, valida && pedir && !deEste && !trayendo(este) && pedirAñoAnterior(fecha))
  const deAnterior = !deEste && anterior.data ? dolarDelAñoAnterior(anterior.data, fecha) : null
  return { dolar: deEste ?? deAnterior, buscando: valida && pedir && !deEste && (trayendo(este) || trayendo(anterior)) }
}

// ---------- Cuentas ----------
export function partesDe(gasto: string, partes: Parte[]): Parte[] {
  return partes.filter((p) => p.gasto === gasto)
}

// Saldo de cada uno, en centavos: lo que pagó menos su parte, más lo que transfirió menos lo que recibió.
// Positivo: le deben; negativo: debe. Los gastos "solo" no cuentan. Todos los de "personas" aparecen, aunque sea en 0.
export function saldos(gastos: Gasto[], partes: Parte[], pagos: Pago[], personas: string[]): Record<string, number> {
  const saldo: Record<string, number> = Object.fromEntries(personas.map((p) => [p, 0]))
  const sumar = (persona: string, monto: number) => (saldo[persona] = (saldo[persona] ?? 0) + monto)
  const compartidos = new Map(gastos.filter((g) => g.division !== 'solo').map((g) => [g.id, g]))
  for (const g of compartidos.values()) sumar(g.pagado_por, g.monto)
  for (const p of partes) if (compartidos.has(p.gasto)) sumar(p.persona, -p.monto)
  for (const p of pagos) {
    sumar(p.de, p.monto)
    sumar(p.a, -p.monto)
  }
  return saldo
}

// Cómo saldar: las menos transferencias posibles. Los gastos y sus partes se cargan por separado, así que por un
// instante los saldos pueden no cuadrar (un gasto nuevo sin sus partes): entonces todavía no hay nada que mostrar.
export function comoSaldar(saldo: Record<string, number>): Transferencia[] {
  if (Object.values(saldo).reduce((suma, monto) => suma + monto, 0) !== 0) return []
  return transferencias(saldo)
}

// Lo cambian quien lo anotó, quien pagó o quien administra; uno "solo", únicamente su dueño (como en la base)
export function puedeCambiarGasto(gasto: Gasto, yo: { id: string; administra: boolean }): boolean {
  if (gasto.division === 'solo') return gasto.pagado_por === yo.id
  return gasto.creado_por === yo.id || gasto.pagado_por === yo.id || yo.administra
}

// La foto de la boleta la cambia quien puede cambiar el gasto y, además, cualquiera con parte en él (menos en uno
// "solo" o eliminado) mientras no haya foto o la que hay la puso esa persona: nadie pisa la foto de otro. Una foto
// anterior a "boleta_por" (o si la base aún no manda la columna) no tiene quién la puso: queda para los de siempre.
export function puedeCambiarBoleta(gasto: Gasto, yo: { id: string; administra: boolean }, tengoParte: boolean): boolean {
  if (puedeCambiarGasto(gasto, yo)) return true
  if (gasto.division === 'solo' || gasto.borrado_en || !tengoParte) return false
  return !gasto.boleta || (gasto.boleta_por ?? null) === yo.id
}

// Tu relación con un gasto, como la muestra la lista: "prestaste" (pagaste y otros te deben), "te prestaron"
// (pagó otro y tienes parte), "no participas" o "solo tuyo". El monto va en centavos.
export type Conmigo = { tipo: 'prestaste' | 'teprestaron' | 'noparticipas' | 'solotuyo'; monto: number }
export function conmigo(gasto: Gasto, partes: Parte[], yo: string): Conmigo {
  if (gasto.division === 'solo') return { tipo: 'solotuyo', monto: gasto.monto }
  const mia = partesDe(gasto.id, partes).find((p) => p.persona === yo)?.monto ?? 0
  // Pagado por ti y entero tuyo sin ser "Solo mío" (por ejemplo, montos exactos solo para ti): no prestaste nada
  if (gasto.pagado_por === yo && mia === gasto.monto) return { tipo: 'solotuyo', monto: gasto.monto }
  if (gasto.pagado_por === yo) return { tipo: 'prestaste', monto: gasto.monto - mia }
  return mia > 0 ? { tipo: 'teprestaron', monto: mia } : { tipo: 'noparticipas', monto: 0 }
}

// ---------- Anotar, cambiar y eliminar ----------
export type DatosGasto = {
  // El grupo (null: ninguno). Al cambiar un gasto, sin este dato el grupo queda como esté en la base.
  tema?: string | null
  titulo: string
  categoria: Categoria
  monto: number
  fecha: string
  pagado_por: string
  division: Division
  // Las partes de cada uno (en "solo" se ignoran: es entero de quien pagó). En montos exactos de un gasto en pesos,
  // cada una lleva también sus pesos.
  partes: { persona: string; monto: number; pesos?: number | null }[]
  // En pesos: los que se escribieron, el dólar con que se pasaron (pesos por dólar, con dos decimales, como en la base)
  // y si ese dólar se escribió a mano. En dólares, pesos y dólar van en null.
  pesos: number | null
  dolar: number | null
  dolar_a_mano: boolean
}

const recargar = (...claves: string[]) => Promise.all(claves.map((clave) => consultas.invalidateQueries({ queryKey: [clave] })))
const ahoraIso = () => new Date().toISOString()

type ParteFinal = { persona: string; monto: number; pesos: number | null }

// Las partes como quedan en la base: los pesos de cada una van solo en montos exactos de un gasto en pesos
function partesFinales(datos: DatosGasto): ParteFinal[] {
  if (datos.division === 'solo') return [{ persona: datos.pagado_por, monto: datos.monto, pesos: null }]
  const conPesos = datos.pesos != null && datos.division === 'exactos'
  return datos.partes.map((p) => ({ persona: p.persona, monto: p.monto, pesos: conPesos ? (p.pesos ?? null) : null }))
}

// Los pesos del gasto como quedan en la base: sin pesos no hay dólar ni "a mano"
function pesosDe(datos: DatosGasto): Pick<Gasto, 'pesos' | 'dolar' | 'dolar_a_mano'> {
  return datos.pesos != null && datos.dolar != null ? { pesos: datos.pesos, dolar: datos.dolar, dolar_a_mano: datos.dolar_a_mano } : { pesos: null, dolar: null, dolar_a_mano: false }
}

// Para anotar_gasto y cambiar_gasto. Un gasto en dólares no los manda: así anotarlo no depende de que la base ya
// tenga los pesos. Lo anotado sin señal antes de que hubiera pesos no los trae (se lee como en dólares).
function argumentosPesos(gasto: { pesos?: number | null; dolar?: number | null; dolar_a_mano?: boolean }) {
  return gasto.pesos != null && gasto.dolar != null ? { pesos: gasto.pesos, dolar: gasto.dolar, dolar_a_mano: gasto.dolar_a_mano ?? false } : {}
}

function argumentosPartes(partes: { persona: string; monto: number; pesos?: number | null }[]): Json {
  return partes.map(({ persona, monto, pesos }) => (pesos != null ? { persona, monto, pesos } : { persona, monto }))
}

// Anotar funciona sin señal: el gasto lleva un id creado aquí y, si la base ya lo tiene (un reintento), lo devuelve
// sin duplicarlo. Sin señal devuelve al tiro el gasto como se verá; sube cuando vuelva la señal.
type Anotar = { gasto: Gasto; partes: Parte[] }
registrarEscritura<Anotar, Gasto>('anotarGasto', {
  hacer: async ({ gasto, partes }) => {
    if (import.meta.env.DEV && modoMaqueta) {
      // Como la base: si ya está, no se duplica
      if (!gastosDeMaqueta().gastos.some((g) => g.id === gasto.id)) cambiarGastosDeMaqueta((d) => ({ ...d, gastos: [gasto, ...d.gastos], partes: [...d.partes, ...partes] }))
      return gastosDeMaqueta().gastos.find((g) => g.id === gasto.id) ?? gasto
    }
    await asegurarSesion()
    const { id, titulo, categoria, monto, fecha, pagado_por, division } = gasto
    const datos = { id, titulo, categoria, monto, fecha, pagado_por, division, ...argumentosPesos(gasto), partes: argumentosPartes(partes) }
    const primero = await supabase.rpc('anotar_gasto', gasto.tema ? { ...datos, grupo: gasto.tema } : datos)
    // Si borraron el grupo (o saliste de él) mientras el gasto esperaba la señal, se anota igual, sin grupo
    const { data, error } = gasto.tema && primero.error?.code === '42501' ? await supabase.rpc('anotar_gasto', datos) : primero
    if (!error) return data
    // Dos intentos a la vez (dos pestañas): si ya quedó, vale
    if (error.code === '23505') {
      const ya = await supabase.from('gastos').select('*').eq('id', id).maybeSingle()
      if (ya.data) return ya.data
    }
    throw error
  },
  sobre: {
    gastos: (lista: Gasto[], { gasto }) => conGasto(lista, gasto),
    partes: (lista: Parte[], { partes }) => conPartes(lista, partes),
  },
  id: ({ gasto }) => gasto.id,
  recargar: ['gastos', 'partes'],
})

export function anotarGasto(datos: DatosGasto): Promise<Gasto> {
  const ahora = ahoraIso()
  const gasto: Gasto = {
    id: crypto.randomUUID(),
    tema: datos.tema ?? null,
    titulo: datos.titulo.trim(),
    categoria: datos.categoria,
    monto: datos.monto,
    fecha: datos.fecha,
    pagado_por: datos.pagado_por,
    division: datos.division,
    boleta: null,
    boleta_por: null,
    creado_por: miId(),
    creado_en: ahora,
    cambiado_en: ahora,
    borrado_en: null,
    ...pesosDe(datos),
  }
  const partes = partesFinales(datos).map((p) => ({ gasto: gasto.id, ...p }))
  return escribir<Anotar, Gasto>('anotarGasto', { gasto, partes }, gasto)
}

// Cambiar necesita señal, salvo un gasto anotado sin señal que todavía no sube: se corrige lo que espera
export async function cambiarGasto(id: string, datos: DatosGasto): Promise<Gasto> {
  const corregido = cambiarPendiente<Anotar>(
    'anotarGasto',
    (v) => v.gasto.id === id,
    ({ gasto }) => ({
      gasto: {
        ...gasto,
        tema: datos.tema === undefined ? gasto.tema : datos.tema,
        titulo: datos.titulo.trim(),
        categoria: datos.categoria,
        monto: datos.monto,
        fecha: datos.fecha,
        pagado_por: datos.pagado_por,
        division: datos.division,
        ...pesosDe(datos),
        cambiado_en: ahoraIso(),
      },
      partes: partesFinales(datos).map((p) => ({ gasto: id, ...p })),
    }),
  )
  if (corregido) {
    // La foto espera aparte (subirBoleta): el gasto que se ve y se devuelve sigue con la foto que espera, así quitarla
    // al corregir la saca de la espera
    const fotoEnEspera = pendientesDe<Boleta>('subirBoleta').find((v) => v.gasto === id)
    const antes = consultas.getQueryData<Gasto[]>(['gastos'])?.find((g) => g.id === id)
    const visto: Gasto = { ...corregido.gasto, boleta: fotoEnEspera?.ruta ?? antes?.boleta ?? corregido.gasto.boleta }
    consultas.setQueryData<Gasto[]>(['gastos'], (lista) => lista && conGasto(lista.filter((g) => g.id !== id), visto))
    consultas.setQueryData<Parte[]>(['partes'], (lista) => lista && [...lista.filter((p) => p.gasto !== id), ...corregido.partes])
    return visto
  }
  let cambiado: Gasto
  if (import.meta.env.DEV && modoMaqueta) {
    const antes = gastosDeMaqueta().gastos.find((g) => g.id === id)
    if (!antes) throw new Error('No existe ese gasto')
    const { titulo, categoria, monto, fecha, pagado_por, division } = datos
    cambiado = { ...antes, tema: datos.tema === undefined ? antes.tema : datos.tema, titulo, categoria, monto, fecha, pagado_por, division, ...pesosDe(datos), cambiado_en: ahoraIso() }
    cambiarGastosDeMaqueta((d) => ({
      ...d,
      gastos: d.gastos.map((g) => (g.id === id ? cambiado : g)),
      partes: [...d.partes.filter((p) => p.gasto !== id), ...partesFinales(datos).map((p) => ({ gasto: id, ...p }))],
    }))
  } else {
    const { titulo, categoria, monto, fecha, pagado_por, division } = datos
    const { data, error } = await supabase.rpc('cambiar_gasto', {
      gasto: id,
      titulo,
      categoria,
      monto,
      fecha,
      pagado_por,
      division,
      ...argumentosPesos(pesosDe(datos)),
      ...(datos.tema === undefined ? {} : { actualizar_grupo: true, ...(datos.tema ? { grupo: datos.tema } : {}) }),
      partes: argumentosPartes(partesFinales(datos)),
    })
    if (error) throw error
    cambiado = data
  }
  await recargar('gastos', 'partes')
  return cambiado
}

// Lo anotado sin señal que se eliminó antes de subir, para poder devolverlo (Deshacer)
const soltados = new Map<string, { anotado: Anotar; boleta: Boleta | null; foto: BoletaGuardada | null }>()

// Si el gasto todavía no sube, eliminarlo es sacarlo de la espera (con su foto y su rendición): no hace falta señal
async function soltarGasto(id: string): Promise<boolean> {
  const anotado = soltarPendiente<Anotar>('anotarGasto', (v) => v.gasto.id === id)
  if (!anotado) return false
  const boleta = soltarPendiente<Boleta>('subirBoleta', (v) => v.gasto === id)
  soltados.set(id, { anotado, boleta, foto: boleta && (await boletaGuardada(id)) })
  while (soltarPendiente<Rendir>('rendir', (v) => v.gasto === id));
  await soltarBoleta(id)
  consultas.setQueryData<Gasto[]>(['gastos'], (lista) => lista?.filter((g) => g.id !== id))
  consultas.setQueryData<Parte[]>(['partes'], (lista) => lista?.filter((p) => p.gasto !== id))
  consultas.setQueryData<Rendicion[]>(['rendiciones'], (lista) => lista?.filter((r) => r.gasto !== id))
  return true
}

// Eliminar deja el gasto aparte; "devolver" lo deshace
export async function borrarGasto(id: string): Promise<void> {
  if (await soltarGasto(id)) return
  if (import.meta.env.DEV && modoMaqueta) {
    cambiarGastosDeMaqueta((d) => ({ ...d, gastos: d.gastos.map((g) => (g.id === id ? { ...g, borrado_en: ahoraIso() } : g)) }))
  } else {
    const { error } = await supabase.rpc('borrar_gasto', { gasto: id })
    if (error) throw error
  }
  await recargar('gastos')
}

export async function devolverGasto(id: string): Promise<void> {
  const soltado = soltados.get(id)
  if (soltado) {
    soltados.delete(id)
    await escribir<Anotar, Gasto>('anotarGasto', soltado.anotado, soltado.anotado.gasto)
    if (soltado.boleta && soltado.foto) {
      await guardarBoleta(id, soltado.foto)
      await escribir<Boleta, void>('subirBoleta', soltado.boleta, undefined)
    }
    return
  }
  if (import.meta.env.DEV && modoMaqueta) {
    cambiarGastosDeMaqueta((d) => ({ ...d, gastos: d.gastos.map((g) => (g.id === id ? { ...g, borrado_en: null } : g)) }))
  } else {
    const { error } = await supabase.rpc('devolver_gasto', { gasto: id })
    if (error) throw error
  }
  await recargar('gastos')
}

// ---------- El comprobante ----------
// Una foto, achicada a 1600 px por lado en JPEG, o un PDF, que va tal cual (boletaPdf.ts). Va a un espacio privado.
export async function prepararBoleta(archivo: Blob): Promise<Blob> {
  if (esFirmaPdf(new Uint8Array(await archivo.slice(0, 5).arrayBuffer())) || archivo.type === 'application/pdf') {
    await leerPdfBoleta(archivo)
    return archivo.slice(0, archivo.size, 'application/pdf')
  }
  if (archivo.size > 25 * 1024 * 1024) throw new Error('La imagen es demasiado grande')
  const imagen = await leerFoto(archivo)
  const escala = Math.min(1, 1600 / Math.max(imagen.width, imagen.height))
  const lienzo = document.createElement('canvas')
  lienzo.width = Math.round(imagen.width * escala)
  lienzo.height = Math.round(imagen.height * escala)
  lienzo.getContext('2d')?.drawImage(imagen, 0, 0, lienzo.width, lienzo.height)
  imagen.close()
  return new Promise((listo, falla) => lienzo.toBlob((blob) => (blob ? listo(blob) : falla(new Error('No se pudo preparar la foto'))), 'image/jpeg', 0.82))
}

// Sube la foto a la carpeta del gasto y la deja puesta; borra la que hubiera antes. Sin señal la foto espera en el
// dispositivo (con el id del gasto) y se sube cuando vuelve la señal; la ruta se elige antes, así reintentar no la
// duplica. Mientras espera, la boleta se ve desde el dispositivo.
// "anteriorPor": quién puso la foto que ya estaba (para devolverla tal cual si esta se suelta antes de subir); lo
// que quedó en espera antes de que existiera no lo trae, y se lee como null.
type Boleta = { gasto: string; ruta: string; anterior: string | null; anteriorPor?: string | null }
// En la maqueta, lo que se sube queda aquí
const boletasDeMaqueta = new Map<string, Blob>()
registrarEscritura<Boleta, void>('subirBoleta', {
  hacer: async ({ gasto, ruta, anterior }) => {
    const guardada = await boletaGuardada(gasto)
    // Si la foto ya no está o la cambiaron por otra (que también espera), esta no sube
    if (guardada?.ruta !== ruta) return
    if (import.meta.env.DEV && modoMaqueta) {
      boletasDeMaqueta.set(ruta, guardada.foto)
      cambiarGastosDeMaqueta((d) => ({ ...d, gastos: d.gastos.map((g) => (g.id === gasto ? { ...g, boleta: ruta, boleta_por: miId() } : g)) }))
    } else {
      await asegurarSesion()
      const subida = await supabase.storage.from('boletas').upload(ruta, guardada.foto, { contentType: esRutaPdf(ruta) ? 'application/pdf' : 'image/jpeg', cacheControl: '3600' })
      if (subida.error && !yaExiste(subida.error)) throw subida.error
      const { error } = await supabase.rpc('poner_boleta', { gasto, ruta })
      if (error) throw error
      if (anterior && anterior !== ruta) await supabase.storage.from('boletas').remove([anterior])
    }
    await soltarBoleta(gasto)
  },
  // La foto en espera es mía: así "Deshacer" sigue permitido para quien la puso
  sobre: { gastos: (lista: Gasto[], { gasto, ruta }) => conBoleta(lista, gasto, ruta, miId()) },
  id: ({ gasto }) => `boleta:${gasto}`,
  recargar: ['gastos'],
})

// Un reintento de una foto que ya había subido
function yaExiste(error: { message?: string; statusCode?: string | number }): boolean {
  return String(error.statusCode) === '409' || /already exists|duplicate/i.test(error.message ?? '')
}

export async function subirBoleta(gasto: Gasto, foto: Blob): Promise<void> {
  const ruta = `${gasto.id}/${crypto.randomUUID()}.${foto.type === 'application/pdf' ? 'pdf' : 'jpg'}`
  // Si otra foto de este gasto esperaba, la de antes sigue siendo la que estaba en la base
  const previa = pendientesDe<Boleta>('subirBoleta').find((v) => v.gasto === gasto.id)
  const anterior = previa ? previa.anterior : gasto.boleta
  const anteriorPor = previa ? (previa.anteriorPor ?? null) : (gasto.boleta_por ?? null)
  await guardarBoleta(gasto.id, { ruta, foto })
  await escribir<Boleta, void>('subirBoleta', { gasto: gasto.id, ruta, anterior, anteriorPor }, undefined)
}

export async function quitarBoleta(gasto: Gasto): Promise<void> {
  // Una foto que todavía no subía se suelta sin señal; si había otra antes en la base, esa se quita como siempre
  const esperaba = soltarPendiente<Boleta>('subirBoleta', (v) => v.gasto === gasto.id)
  if (esperaba) {
    await soltarBoleta(gasto.id)
    consultas.setQueryData<Gasto[]>(['gastos'], (lista) => lista && conBoleta(lista, gasto.id, esperaba.anterior, esperaba.anteriorPor ?? null))
    if (!esperaba.anterior) return
    gasto = { ...gasto, boleta: esperaba.anterior, boleta_por: esperaba.anteriorPor ?? null }
  }
  if (import.meta.env.DEV && modoMaqueta) {
    cambiarGastosDeMaqueta((d) => ({ ...d, gastos: d.gastos.map((g) => (g.id === gasto.id ? { ...g, boleta: null, boleta_por: null } : g)) }))
  } else {
    const { error } = await supabase.rpc('poner_boleta', { gasto: gasto.id })
    if (error) throw error
    if (gasto.boleta) await supabase.storage.from('boletas').remove([gasto.boleta])
  }
  await recargar('gastos')
}

// Quita la foto y devuelve una copia, para que "Deshacer" la vuelva a subir. Si la foto no se puede leer, no la
// quita: así quitarla siempre se puede deshacer.
export async function quitarBoletaConCopia(gasto: Gasto): Promise<Blob> {
  if (!gasto.boleta) throw new Error('El gasto no tiene foto')
  const copia = await copiaDeBoleta(gasto.boleta)
  await quitarBoleta(gasto)
  return copia
}

async function copiaDeBoleta(ruta: string): Promise<Blob> {
  const local = await fotoLocal(ruta)
  if (local) return local
  if (import.meta.env.DEV && modoMaqueta) return (await fetch(boletaDeMaqueta())).blob()
  const { data, error } = await supabase.storage.from('boletas').download(ruta)
  if (error) throw error
  return data
}

// La foto que ya está en el dispositivo: la que todavía espera subir o una que se abrió antes con señal
async function fotoLocal(ruta: string): Promise<Blob | null> {
  const guardada = await boletaGuardada(ruta.split('/')[0] ?? '')
  if (guardada?.ruta === ruta) return guardada.foto
  const deMaqueta = import.meta.env.DEV && modoMaqueta ? boletasDeMaqueta.get(ruta) : undefined
  return deMaqueta ?? boletaEnDispositivo(ruta)
}

// Una dirección para ver la boleta; la foto que está en el dispositivo se ve de ahí (también sin señal). Con señal
// y sin copia, usa una dirección firmada (el espacio es privado) y deja la foto guardada para después. Las fotos
// del dispositivo viajan como Blob en la consulta, y la dirección `blob:` se crea y se libera aquí.
export function useUrlBoleta(ruta: string | null) {
  const consulta = useQuery({
    queryKey: ['boleta', ruta],
    enabled: Boolean(ruta),
    staleTime: 50 * 60_000,
    // Puede traer la foto entera (Blob): se suelta de la memoria al rato de dejar de verla (no se guarda en el
    // dispositivo con las consultas; la foto ya queda aparte, en boletasEnDispositivo.ts)
    gcTime: 5 * 60_000,
    // Sin señal también busca: la foto puede estar guardada aquí
    networkMode: 'always',
    queryFn: async (): Promise<string | Blob> => {
      const local = await fotoLocal(ruta ?? '')
      if (local) return local
      if (import.meta.env.DEV && modoMaqueta) return boletaDeMaqueta()
      const { data, error } = await supabase.storage.from('boletas').createSignedUrl(ruta ?? '', 3600, esRutaPdf(ruta) ? { download: 'comprobante.pdf' } : {})
      if (error) throw error
      void guardarBoletaDeDireccion(ruta ?? '', data.signedUrl)
      return data.signedUrl
    },
  })
  const foto = consulta.data instanceof Blob ? consulta.data : null
  const [conDireccion, setConDireccion] = useState<{ foto: Blob; url: string } | null>(null)
  useEffect(() => {
    if (!foto) return
    const url = URL.createObjectURL(foto)
    setConDireccion({ foto, url })
    return () => URL.revokeObjectURL(url)
  }, [foto])
  const data = typeof consulta.data === 'string' ? consulta.data : conDireccion?.foto === foto ? conDireccion?.url : undefined
  return { ...consulta, data }
}

// Direcciones para bajar varias boletas a la vez (la rendición), en el mismo orden que las rutas
export async function urlsDeBoletas(rutas: string[]): Promise<string[]> {
  if (!rutas.length) return []
  // Las que ya están en el dispositivo no se piden a la base; su dirección `blob:` se libera al rato
  const fotos = await Promise.all(rutas.map(fotoLocal))
  const locales = fotos.map((foto) => {
    if (!foto) return null
    const url = URL.createObjectURL(foto)
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000)
    return url
  })
  const faltan = rutas.filter((_, i) => !locales[i])
  let firmadas: { path: string | null; signedUrl: string | null }[] = []
  if (import.meta.env.DEV && modoMaqueta) firmadas = faltan.map((ruta) => ({ path: ruta, signedUrl: boletaDeMaqueta() }))
  else if (faltan.length) {
    const { data, error } = await supabase.storage.from('boletas').createSignedUrls(faltan, 600)
    if (error) throw error
    firmadas = data
  }
  return rutas.map((ruta, i) => {
    const direccion = locales[i] ?? firmadas.find((d) => d.path === ruta)?.signedUrl
    if (!direccion) throw new Error(`No se encontró la boleta ${ruta}`)
    return direccion
  })
}

// ---------- Saldar ----------
// Quien transfiere lo marca como pagado ("Saldar") y quien recibe, como recibido ("Me pagó"). Lo deshace quien lo marcó.
// Para no marcar dos veces la misma transferencia, va el pago más nuevo a la vista (pagos.ts); si ya estaba marcado,
// se recargan los pagos antes de avisar, así se ve cómo quedó.

async function guardarPago(lado: 'pague' | 'recibi', otro: string, monto: number): Promise<Pago> {
  let pago: Pago
  if (import.meta.env.DEV && modoMaqueta) {
    const yo = personaDeMaqueta().id
    const [de, a] = lado === 'pague' ? [yo, otro] : [otro, yo]
    pago = { id: `pago-${Date.now()}`, de, a, monto, marcado_por: yo, creado_en: ahoraIso(), borrado_en: null }
    cambiarGastosDeMaqueta((d) => ({ ...d, pagos: [...d.pagos, pago] }))
  } else {
    const visto_hasta = vistoHasta(consultas.getQueryData<Pago[]>(['pagos']))
    const { data, error } =
      lado === 'pague'
        ? await supabase.rpc('marcar_pagado', { a: otro, monto, visto_hasta })
        : await supabase.rpc('marcar_recibido', { de: otro, monto, visto_hasta })
    if (error) {
      if (esYaMarcado(error)) await recargar('pagos')
      throw error
    }
    pago = data
  }
  await recargar('pagos')
  return pago
}

export const marcarPagado = (a: string, monto: number): Promise<Pago> => guardarPago('pague', a, monto)
export const marcarRecibido = (de: string, monto: number): Promise<Pago> => guardarPago('recibi', de, monto)

export async function deshacerPago(id: string): Promise<void> {
  if (import.meta.env.DEV && modoMaqueta) {
    cambiarGastosDeMaqueta((d) => ({ ...d, pagos: d.pagos.map((p) => (p.id === id ? { ...p, borrado_en: ahoraIso() } : p)) }))
  } else {
    const { error } = await supabase.rpc('deshacer_pago', { pago: id })
    if (error) throw error
  }
  await recargar('pagos')
}

// ---------- Rendición ----------
// Marcar qué rindes funciona sin señal; marcar o desmarcar dos veces deja lo mismo
type Rendir = { gasto: string; si: boolean; persona: string; marcado_en: string }
registrarEscritura<Rendir, void>('rendir', {
  hacer: async ({ gasto, si, persona, marcado_en }) => {
    if (import.meta.env.DEV && modoMaqueta) {
      cambiarGastosDeMaqueta((d) => ({ ...d, rendiciones: conRendicion(d.rendiciones, { gasto, si, persona, marcado_en }) }))
      return
    }
    await asegurarSesion()
    if (si) {
      const { error } = await supabase.from('rendiciones').upsert({ gasto }, { onConflict: 'gasto,persona', ignoreDuplicates: true })
      if (error) throw error
    } else {
      const { error } = await supabase.from('rendiciones').delete().eq('gasto', gasto)
      if (error) throw error
    }
  },
  sobre: { rendiciones: (lista: Rendicion[], cambio) => conRendicion(lista, cambio) },
  id: ({ gasto }) => `rendicion:${gasto}`,
  recargar: ['rendiciones'],
})

export function rendir(gasto: string, si: boolean): Promise<void> {
  return escribir<Rendir, void>('rendir', { gasto, si, persona: miId(), marcado_en: ahoraIso() }, undefined)
}
