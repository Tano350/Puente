import { z } from 'zod'
import type { Tables } from '../../src/datos/base.ts'
import { esYaMarcado, vistoHasta } from '../../src/datos/pagos.ts'
import { transferencias, type Transferencia } from '../../src/datos/saldar.ts'
import type { Contexto, Persona } from '../_puente/contexto.ts'
import { aCentavos, dolares, enZona, hoyEnCalifornia, leerDia, nombreDe, plata, revisarMontoAlto } from '../_puente/formato.ts'
import { herramienta, sinError } from '../_puente/herramienta.ts'
import { Problema } from '../_puente/problema.ts'
import { gruposVigentes } from './tareas.ts'

// Gastos: la lista, los saldos, anotar, cambiar, eliminar, saldar y marcar qué rindes. Hace lo mismo que la app
// (src/datos/gastos.ts y src/pantallas/gastos/), con las mismas funciones y tablas de la base. Las boletas (fotos)
// quedan fuera: ni se suben, ni se quitan, ni salen sus rutas; a lo más, si el gasto tiene una.

type Gasto = Tables<'gastos'>
type Parte = Tables<'partes'>
type Pago = Tables<'pagos'>
type Quien = { id: string; nombre: string }
type Division = 'iguales' | 'exactos' | 'solo'
type Reparto = { persona: string; monto: number }
// Los grupos vigentes, id → nombre
type Grupos = ReadonlyMap<string, string>

const CATEGORIAS = ['auto', 'tren', 'bici', 'comida', 'cafe', 'super', 'entrada', 'alojamiento', 'otro'] as const
type Categoria = (typeof CATEGORIAS)[number]
const DIVISIONES = ['iguales', 'exactos', 'solo'] as const
// Lo más que cabe en la base (centavos en un entero), como en AnotarBorrador.ts
const MAXIMO = 2_147_483_647

// ---------- Copiado de la app (esos archivos dependen de React o del navegador) ----------

// plano() de src/datos/grupo.ts: para buscar sin fijarse en tildes ni mayúsculas
function plano(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

// categoriaDe() de src/datos/gastos.ts: la categoría se adivina por lo que se escribe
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

// repartirIguales() de src/datos/gastos.ts: los centavos que sobran van a los primeros de la lista
export function repartirIguales(monto: number, personas: string[]): Reparto[] {
  const base = Math.floor(monto / personas.length)
  const sobran = monto - base * personas.length
  return personas.map((persona, i) => ({ persona, monto: base + (i < sobran ? 1 : 0) }))
}

// integrantes() de src/datos/grupo.ts: el orden de la lista de la app (tú primero, después los que entraron por
// nombre y al final los que no han entrado). Importa porque los centavos que sobran van a los primeros.
function enOrden(yo: Persona, personas: Persona[]): Persona[] {
  return [yo, ...personas.filter((p) => p.id !== yo.id)]
    .filter((p) => !p.sacada_en)
    .sort((a, b) => {
      if (a.id === yo.id || b.id === yo.id) return a.id === yo.id ? -1 : 1
      if (Boolean(a.entro_en) !== Boolean(b.entro_en)) return a.entro_en ? -1 : 1
      return a.entro_en ? nombreDe(a).localeCompare(nombreDe(b), 'es') : a.correo.localeCompare(b.correo)
    })
}

// presentes() de src/pantallas/gastos/reglas.ts: "Entre quiénes" parte con los que están allá ese día y los que no
// pusieron fechas; si nadie con fechas está allá, con todos
function presentes(gente: Persona[], fecha: string): string[] {
  const conFechas = (p: Persona) => Boolean(p.llega && p.vuelve)
  const alla = (p: Persona) => conFechas(p) && (p.llega ?? '') <= fecha && fecha <= (p.vuelve ?? '')
  if (!gente.some(alla)) return gente.map((p) => p.id)
  return gente.filter((p) => !conFechas(p) || alla(p)).map((p) => p.id)
}

// saldos() de src/datos/gastos.ts: lo que pagó cada uno menos su parte, más lo que transfirió menos lo que recibió.
// Positivo: le deben; negativo: debe. Los gastos "solo" no cuentan.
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

// comoSaldar() de src/datos/gastos.ts: si los saldos no cuadran (un gasto a medio cargar), todavía no hay nada
export function comoSaldar(saldo: Record<string, number>): Transferencia[] {
  if (Object.values(saldo).reduce((suma, monto) => suma + monto, 0) !== 0) return []
  return transferencias(saldo)
}

// conmigo() de src/datos/gastos.ts: tu relación con un gasto, como la muestra la lista
function conmigo(gasto: Gasto, suyas: Parte[], yo: string): { tipo: 'prestaste' | 'te_prestaron' | 'no_participas' | 'solo_tuyo'; monto: number } {
  if (gasto.division === 'solo') return { tipo: 'solo_tuyo', monto: gasto.monto }
  const mia = suyas.find((p) => p.persona === yo)?.monto ?? 0
  if (gasto.pagado_por === yo && mia === gasto.monto) return { tipo: 'solo_tuyo', monto: gasto.monto }
  if (gasto.pagado_por === yo) return { tipo: 'prestaste', monto: gasto.monto - mia }
  return mia > 0 ? { tipo: 'te_prestaron', monto: mia } : { tipo: 'no_participas', monto: 0 }
}

// montoQueRindes() de src/pantallas/gastos/RendicionDatos.ts: tu parte (en un gasto "solo", el total)
function montoQueRindes(gasto: Gasto, suyas: Parte[], yo: string): number {
  if (gasto.division === 'solo') return gasto.pagado_por === yo ? gasto.monto : 0
  return suyas.find((p) => p.persona === yo)?.monto ?? 0
}

// puedeCambiarGasto() de src/datos/gastos.ts, sin administrar: desde Claude o ChatGPT nadie administra
function puedoCambiar(gasto: Gasto, yo: string): boolean {
  if (gasto.division === 'solo') return gasto.pagado_por === yo
  return gasto.creado_por === yo || gasto.pagado_por === yo
}

// ---------- Lo común ----------

// { id, nombre } de cada persona que aparece, de una vez
async function nombrador(ctx: Contexto, ids: Iterable<string>): Promise<(id: string) => Quien> {
  const unicos = [...new Set(ids)]
  const quienes = await Promise.all(unicos.map((id) => ctx.quien(id)))
  const porId = new Map(unicos.map((id, i) => [id, quienes[i] ?? { id, nombre: 'Alguien que ya no está en Puente' }]))
  return (id) => porId.get(id) ?? { id, nombre: 'Alguien que ya no está en Puente' }
}

const partesDe = (gasto: string, partes: Parte[]) => partes.filter((p) => p.gasto === gasto)

// Para mostrar el grupo de estos gastos; si ninguno tiene, no se pregunta
const gruposDe = async (ctx: Contexto, lista: Gasto[]): Promise<Grupos> => (lista.some((g) => g.tema) ? gruposVigentes(ctx) : new Map())

// Un gasto como lo ve la persona: nunca la ruta de la boleta, solo si tiene una; con un grupo borrado, sin grupo
function ficha(g: Gasto, suyas: Parte[], yo: string, rendido: boolean, quien: (id: string) => Quien, grupos: Grupos) {
  const relacion = conmigo(g, suyas, yo)
  return {
    id: g.id,
    titulo: g.titulo,
    categoria: g.categoria,
    fecha: g.fecha,
    monto_usd: dolares(g.monto),
    // Si se anotó en pesos chilenos en la app: los pesos y el dólar con que se pasaron (el del día del gasto o uno a mano)
    ...(g.pesos != null ? { monto_clp: g.pesos, dolar_clp: Number(g.dolar), dolar_a_mano: g.dolar_a_mano } : {}),
    division: g.division,
    grupo: g.tema && grupos.has(g.tema) ? { id: g.tema, nombre: grupos.get(g.tema) } : undefined,
    pagado_por: quien(g.pagado_por),
    anotado_por: quien(g.creado_por),
    // En uno "solo" la única parte es tuya, entera
    partes: g.division === 'solo' ? undefined : suyas.map((p) => ({ ...quien(p.persona), monto_usd: dolares(p.monto), ...(p.pesos != null ? { monto_clp: p.pesos } : {}) })),
    mi_parte_usd: dolares(montoQueRindes(g, suyas, yo)),
    conmigo: relacion.tipo,
    conmigo_usd: dolares(relacion.monto),
    rendido,
    tiene_boleta: Boolean(g.boleta),
    puedo_cambiar: puedoCambiar(g, yo),
  }
}

// Los gastos que se ven, sin los eliminados, del más nuevo al más viejo (useGastos)
async function cargarGastos(ctx: Contexto, desde?: string, hasta?: string): Promise<Gasto[]> {
  let consulta = ctx.base.from('gastos').select('*').is('borrado_en', null)
  if (desde) consulta = consulta.gte('fecha', desde)
  if (hasta) consulta = consulta.lte('fecha', hasta)
  return sinError(await consulta.order('fecha', { ascending: false }).order('creado_en', { ascending: false }))
}

// Un gasto que todavía está (también para devolverlo, si se pide con eliminados)
async function unGasto(ctx: Contexto, id: string, eliminado = false): Promise<{ gasto: Gasto; partes: Parte[] }> {
  const [gasto, partes] = await Promise.all([
    ctx.base.from('gastos').select('*').eq('id', id).maybeSingle().then(sinError),
    ctx.base.from('partes').select('*').eq('gasto', id).then(sinError),
  ])
  if (!gasto || (!eliminado && gasto.borrado_en)) throw new Problema('No encontré ese gasto en Puente. Busca el id con ver_gastos.')
  return { gasto, partes }
}

// Monto en dólares a centavos, dentro de lo que cabe en la base
function centavos(usd: number, campo: string): number {
  const c = aCentavos(usd, campo)
  if (c > MAXIMO) throw new Problema(`${plata(c)} no cabe en Puente.`)
  return c
}

// Lo que se manda para repartir: quién paga, cómo se divide y la parte de cada uno, revisado como en la app
type Pedido = {
  yo: Persona
  gente: Persona[]
  total: number
  division: Division
  pagado_por: string | undefined
  entre: string[] | undefined
  partes: { persona: string; monto_usd: number }[] | undefined
}

function idsDelGrupo(ids: string[], gente: Persona[], que: string): string[] {
  const delGrupo = new Set(gente.map((p) => p.id))
  const fuera = ids.filter((id) => !delGrupo.has(id))
  if (fuera.length) throw new Problema(`${que}: ${fuera.join(', ')} no es nadie del grupo. Usa los id de ver_personas.`)
  if (new Set(ids).size !== ids.length) throw new Problema(`${que}: hay una persona repetida.`)
  return ids
}

function repartir({ yo, gente, total, division, pagado_por, entre, partes }: Pedido): { pagado_por: string; partes: Reparto[] } {
  if (division === 'solo') {
    if (pagado_por && pagado_por !== yo.id) throw new Problema('Un gasto «solo mío» lo pagas tú: no lleva pagado_por de otra persona.')
    return { pagado_por: yo.id, partes: [{ persona: yo.id, monto: total }] }
  }
  const pagador = pagado_por ?? yo.id
  idsDelGrupo([pagador], gente, 'Quien pagó')
  const orden = gente.map((p) => p.id)
  if (division === 'exactos') {
    if (!partes) throw new Problema('Con montos exactos, manda «partes»: cada persona con su monto_usd.')
    if (partes.length === 0) throw new Problema('Elige al menos una persona.')
    idsDelGrupo(
      partes.map((p) => p.persona),
      gente,
      'En las partes',
    )
    const enCentavos = partes.map((p) => ({ persona: p.persona, monto: p.monto_usd === 0 ? 0 : centavos(p.monto_usd, `la parte de ${nombreDe(gente.find((g) => g.id === p.persona) ?? yo)}`) }))
    const suma = enCentavos.reduce((s, p) => s + p.monto, 0)
    if (suma !== total) throw new Problema(`Las partes suman ${plata(suma)} y el gasto es de ${plata(total)}: tienen que sumar lo mismo.`)
    // En el orden de la lista, como las marca la app
    return { pagado_por: pagador, partes: orden.flatMap((id) => enCentavos.filter((p) => p.persona === id)) }
  }
  if (partes) throw new Problema('Con partes iguales, manda «entre» (los id de quienes se dividen el gasto); «partes» va con montos exactos.')
  if (!entre || entre.length === 0) throw new Problema('Elige al menos una persona.')
  idsDelGrupo(entre, gente, 'Entre quiénes')
  return { pagado_por: pagador, partes: repartirIguales(total, orden.filter((id) => entre.includes(id))) }
}

const DESCRIPCION_DIVISION =
  'iguales: el total se divide en partes iguales «entre» las personas que digas (los centavos que sobran van a los primeros de la lista de la app); ' +
  'exactos: cada uno con su monto en «partes», que deben sumar el total; solo: un gasto solo tuyo, que pagaste tú, no se divide y nadie más lo ve.'

const entradaReparto = {
  pagado_por: z.string().optional().describe('id de quien pagó (de ver_personas). Si no va, pagaste tú.'),
  division: z.enum(DIVISIONES).optional().describe(DESCRIPCION_DIVISION),
  entre: z.array(z.string()).max(50).optional().describe('Con «iguales»: los id de quienes se dividen el gasto (incluye a quien pagó si tiene parte).'),
  partes: z
    .array(z.object({ persona: z.string().describe('id de la persona'), monto_usd: z.number().min(0).describe('Su parte, en dólares') }))
    .max(50)
    .optional()
    .describe('Con «exactos»: la parte de cada uno en dólares; tienen que sumar el total.'),
  grupo: z.string().optional().describe('Id de un grupo en que estés, como «Casa Palo Alto» (de ver_grupos): solo clasifica, no cambia quién lo ve ni entre quiénes se divide. Al cambiar un gasto, vacío lo deja sin grupo'),
  categoria: z.enum(CATEGORIAS).optional().describe('El ícono del gasto. Si no va, se adivina por el título, como en la app.'),
  monto_confirmado: z.boolean().optional().describe('true solo después de que la persona confirme que un monto de más de US$ 1.000 está en dólares y no en pesos chilenos.'),
}

// Lo que se compara para saber si un cambio cambia algo (mismosDatos() de AnotarBorrador.ts)
function clave(d: { titulo: string; categoria: string; monto: number; fecha: string; pagado_por: string; division: string; partes: Reparto[] }): string {
  const partes = [...d.partes].sort((x, y) => x.persona.localeCompare(y.persona)).map((p) => [p.persona, p.monto])
  return JSON.stringify([d.titulo, d.categoria, d.monto, d.fecha, d.pagado_por, d.division, partes])
}

// Un gasto igual a uno que anotaste hace poco no se anota otra vez. Si Claude repetía la llamada (se cortó la
// respuesta, o se lo pidieron dos veces), quedaba dos veces y descuadraba los saldos de todos. «Igual» es todo lo que
// compara clave(), en un gasto tuyo, sin eliminar, de los últimos minutos. Con otro_igual: true se anota de todos modos.
const MINUTOS_REPETIDO = 10

async function repetido(ctx: Contexto, yo: string, nuevo: Parameters<typeof clave>[0]): Promise<{ gasto: Gasto; partes: Parte[] } | undefined> {
  const desde = new Date(ctx.ahora().getTime() - MINUTOS_REPETIDO * 60_000).toISOString()
  const recientes = sinError(
    await ctx.base
      .from('gastos')
      .select('*')
      .eq('creado_por', yo)
      .eq('monto', nuevo.monto)
      .eq('fecha', nuevo.fecha)
      .is('borrado_en', null)
      .gte('creado_en', desde)
      .order('creado_en', { ascending: false }),
  )
  if (recientes.length === 0) return undefined
  const partes = sinError(await ctx.base.from('partes').select('*').in('gasto', recientes.map((g) => g.id)))
  const buscada = clave(nuevo)
  for (const g of recientes) {
    const suyas = partes.filter((p) => p.gasto === g.id)
    if (clave({ ...g, partes: suyas }) === buscada) return { gasto: g, partes: suyas }
  }
  return undefined
}

// Lo que se responde cuando ya estaba: ese gasto, hace cuánto se anotó y cómo anotar otro igual
async function yaEstaba(ctx: Contexto, igual: { gasto: Gasto; partes: Parte[] }, yo: string) {
  const { gasto, partes } = igual
  const [rendiciones, quien, grupos] = await Promise.all([
    ctx.base.from('rendiciones').select('gasto').eq('gasto', gasto.id).then(sinError),
    nombrador(ctx, [gasto.pagado_por, gasto.creado_por, ...partes.map((p) => p.persona)]),
    gruposDe(ctx, [gasto]),
  ])
  const minutos = Math.max(0, Math.floor((ctx.ahora().getTime() - Date.parse(gasto.creado_en)) / 60_000))
  const hace = minutos < 1 ? 'hace menos de un minuto' : minutos === 1 ? 'hace 1 minuto' : `hace ${minutos} minutos`
  return {
    listo: true,
    ya_estaba: true,
    gasto: ficha(gasto, partes, yo, rendiciones.length > 0, quien, grupos),
    nota: `Este mismo gasto ya lo anotaste ${hace}, así que no se anotó otra vez. Si de verdad es otro igual, vuelve a llamar con otro_igual: true.`,
  }
}

// Los saldos y las transferencias que faltan, como en Saldos (SaldosDatos.ts)
async function cuentas(ctx: Contexto) {
  const [yo, personas, gastos, partes, pagos] = await Promise.all([
    ctx.yo(),
    ctx.personas(),
    cargarGastos(ctx),
    ctx.base.from('partes').select('*').then(sinError),
    ctx.base.from('pagos').select('*').is('borrado_en', null).order('creado_en').then(sinError),
  ])
  const gente = enOrden(yo, personas)
  const saldo = saldos(gastos, partes, pagos, gente.map((p) => p.id))
  const enGrupo = new Set(gente.map((p) => p.id))
  return { yo, gente, enGrupo, saldo, pagos, pendientes: comoSaldar(saldo) }
}

const idDeGasto = z.string().describe('id del gasto (de ver_gastos)')

export const gastos = [
  herramienta({
    nombre: 'ver_gastos',
    titulo: 'Ver los gastos',
    descripcion:
      'Los gastos del viaje que ves en Puente (en dólares), del más nuevo al más viejo: título, categoría, fecha (día en California), monto, quién pagó, quién lo anotó, su grupo si tiene, ' +
      'los pesos y el dólar si se anotó en pesos chilenos (monto_clp, dolar_clp), ' +
      'cómo se dividió y la parte de cada uno, tu parte, tu relación con el gasto (prestaste, te_prestaron, no_participas, solo_tuyo), si lo marcaste para rendir, ' +
      'si tiene boleta y si lo puedes cambiar. Trae también lo que gastaste tú y el grupo en esos gastos y lo que marcaste para rendir. ' +
      'Los id de aquí sirven para cambiar_gasto, borrar_gasto y rendir. Para lo que debe cada uno, usa ver_saldos.',
    tipo: 'leer',
    entrada: {
      desde: z.string().optional().describe('Desde este día, AAAA-MM-DD'),
      hasta: z.string().optional().describe('Hasta este día, AAAA-MM-DD'),
      solo_conmigo: z.boolean().optional().describe('true: solo los gastos en que tienes parte o que pagaste tú'),
      buscar: z.string().max(100).optional().describe('Texto que va en el título (sin fijarse en tildes ni mayúsculas)'),
      grupo: z.string().optional().describe('Solo los de este grupo (id de ver_grupos)'),
      limite: z.number().int().min(1).max(200).optional().describe('Cuántos gastos mostrar como máximo (30 si no va)'),
    },
    correr: async (args, ctx) => {
      const desde = args.desde ? leerDia(args.desde, 'desde') : undefined
      const hasta = args.hasta ? leerDia(args.hasta, 'hasta') : undefined
      if (desde && hasta && hasta < desde) throw new Problema('«hasta» no puede ser antes de «desde».')
      const [yo, lista, partes, rendiciones] = await Promise.all([
        ctx.yo(),
        cargarGastos(ctx, desde, hasta),
        ctx.base.from('partes').select('*').then(sinError),
        ctx.base.from('rendiciones').select('*').then(sinError),
      ])
      const rindo = new Set(rendiciones.filter((r) => r.persona === yo.id).map((r) => r.gasto))
      const buscado = args.buscar?.trim() ? plano(args.buscar.trim()) : null
      const elegidos = lista.filter((g) => {
        if (buscado && !plano(g.titulo).includes(buscado)) return false
        if (args.grupo && g.tema !== args.grupo) return false
        return !args.solo_conmigo || conmigo(g, partesDe(g.id, partes), yo.id).tipo !== 'no_participas'
      })
      // Los totales, como en Totales (TotalesDatos.ts), y lo marcado para rendir, sobre todos los de la lista
      let mios = 0
      let grupo = 0
      let rindes = 0
      let rendidos = 0
      let rendidosSinBoleta = 0
      for (const g of elegidos) {
        const suyas = partesDe(g.id, partes)
        const mia = montoQueRindes(g, suyas, yo.id)
        mios += mia
        if (g.division !== 'solo') grupo += g.monto
        if (rindo.has(g.id) && mia > 0) {
          rindes += mia
          rendidos += 1
          if (!g.boleta) rendidosSinBoleta += 1
        }
      }
      const mostrados = elegidos.slice(0, args.limite ?? 30)
      const [quien, grupos] = await Promise.all([
        nombrador(
          ctx,
          mostrados.flatMap((g) => [g.pagado_por, g.creado_por, ...partesDe(g.id, partes).map((p) => p.persona)]),
        ),
        gruposDe(ctx, mostrados),
      ])
      return {
        hoy_en_california: hoyEnCalifornia(ctx.ahora()),
        cuantos: elegidos.length,
        mostrados: mostrados.length,
        gastos: mostrados.map((g) => ficha(g, partesDe(g.id, partes), yo.id, rindo.has(g.id), quien, grupos)),
        totales: { gastaste_tu_usd: dolares(mios), gasto_el_grupo_usd: dolares(grupo) },
        vas_a_rendir: { gastos: rendidos, total_usd: dolares(rindes), sin_boleta: rendidosSinBoleta },
      }
    },
  }),

  herramienta({
    nombre: 'ver_saldos',
    titulo: 'Ver los saldos',
    descripcion:
      'Cuánto le deben o debe cada uno en los gastos compartidos (saldo_usd positivo: le deben; negativo: debe), tu saldo, ' +
      'las transferencias que faltan para quedar todos en cero (las menos posibles, como en «Cómo saldar» de la app) y los pagos ya marcados. ' +
      'Una transferencia tuya dice con qué herramienta se marca: marcar_pagado (le pagaste tú) o marcar_recibido (te pagaron). ' +
      'Los id de los pagos marcados sirven para deshacer_pago.',
    tipo: 'leer',
    entrada: {},
    correr: async (_, ctx) => {
      const { yo, enGrupo, saldo, pagos, pendientes } = await cuentas(ctx)
      const de = (id: string) => saldo[id] ?? 0
      const visibles = Object.keys(saldo).filter((id) => enGrupo.has(id) || de(id) !== 0)
      const quien = await nombrador(ctx, [...visibles, ...pagos.flatMap((p) => [p.de, p.a, p.marcado_por])])
      const nombre = (id: string) => quien(id).nombre
      const cuadra = Object.values(saldo).reduce((s, x) => s + x, 0) === 0
      const tuya = (x: Transferencia) => x.de === yo.id || x.a === yo.id
      const ordenadas = [...pendientes].sort((a, b) => Number(tuya(b)) - Number(tuya(a)) || b.monto - a.monto || nombre(a.de).localeCompare(nombre(b.de), 'es'))
      const mio = de(yo.id)
      return {
        mi_saldo_usd: dolares(mio),
        situacion: mio < 0 ? 'debes' : mio > 0 ? 'te_deben' : 'al_dia',
        saldos: visibles
          .map((id) => ({ ...quien(id), saldo_usd: dolares(de(id)) }))
          .sort((a, b) => b.saldo_usd - a.saldo_usd || a.nombre.localeCompare(b.nombre, 'es')),
        por_saldar: ordenadas.map((x) => ({
          de: quien(x.de),
          a: quien(x.a),
          monto_usd: dolares(x.monto),
          // Como en la app: "Saldar" solo a quien sigue en el grupo; "Me pagó", de cualquiera
          se_marca_con: x.de === yo.id && enGrupo.has(x.a) ? 'marcar_pagado' : x.a === yo.id ? 'marcar_recibido' : undefined,
        })),
        pagos_marcados: pagos.map((p) => ({
          id: p.id,
          de: quien(p.de),
          a: quien(p.a),
          monto_usd: dolares(p.monto),
          marcado_por: quien(p.marcado_por),
          marcado_en: enZona(p.creado_en),
          puedes_deshacer: p.marcado_por === yo.id,
        })),
        nota: cuadra ? undefined : 'Los saldos no cuadran todavía (algo se está guardando). Vuelve a mirar en un rato.',
      }
    },
  }),

  herramienta({
    nombre: 'anotar_gasto',
    titulo: 'Anotar un gasto',
    descripcion:
      'Anota un gasto del viaje en dólares, como «Nuevo gasto» en la app. Si la boleta está en pesos chilenos, conviértelo a dólares antes. ' +
      `División: ${DESCRIPCION_DIVISION} ` +
      'Si no mandas «entre» con iguales, se divide entre los que están en California ese día (como parte la app): mejor pregúntale a la persona entre quiénes. ' +
      `Los id de las personas salen de ver_personas. Uno igual a otro que anotaste en los últimos ${MINUTOS_REPETIDO} minutos no se anota de nuevo (sale ya_estaba). ` +
      'No avisa a nadie. La boleta se agrega en la app.',
    tipo: 'cambiar',
    entrada: {
      titulo: z.string().max(200).describe('Qué fue: «Uber al aeropuerto», «Cena en Palo Alto»'),
      monto_usd: z.number().describe('El total, en dólares (hasta dos decimales)'),
      fecha: z.string().optional().describe('Día del gasto en California, AAAA-MM-DD. Si no va, hoy.'),
      ...entradaReparto,
      otro_igual: z.boolean().optional().describe('true solo si de verdad es otro gasto, igual a uno que anotaste hace pocos minutos'),
    },
    correr: async (args, ctx) => {
      const [yo, personas] = await Promise.all([ctx.yo(), ctx.personas()])
      const titulo = args.titulo.trim()
      if (!titulo) throw new Problema('Falta qué fue el gasto (el título).')
      const total = centavos(args.monto_usd, 'el monto')
      const fecha = args.fecha ? leerDia(args.fecha, 'la fecha') : hoyEnCalifornia(ctx.ahora())
      const gente = enOrden(yo, personas)
      const division: Division = args.division ?? (args.partes ? 'exactos' : 'iguales')
      const entre = division === 'iguales' && !args.entre && !args.partes ? presentes(gente, fecha) : args.entre
      const { pagado_por, partes } = repartir({ yo, gente, total, division, pagado_por: args.pagado_por, entre, partes: args.partes })
      // Puente anota en dólares: más de US$ 1.000 puede estar en pesos
      revisarMontoAlto(total, args.monto_confirmado)
      const categoria = args.categoria ?? categoriaDe(titulo)
      const nuevo = { titulo, categoria, monto: total, fecha, pagado_por, division, partes }
      if (!args.otro_igual) {
        const igual = await repetido(ctx, yo.id, nuevo)
        if (igual) return yaEstaba(ctx, igual, yo.id)
      }
      // El id va desde aquí, como en la app (su cola sin señal reusa el mismo al reintentar). Cada llamada de Claude
      // trae uno nuevo: lo que evita que quede dos veces es repetido()
      const grupo = args.grupo?.trim()
      const gasto = sinError(await ctx.base.rpc('anotar_gasto', { id: crypto.randomUUID(), ...nuevo, ...(grupo ? { grupo } : {}) }))
      const suyas = partes.map((p) => ({ gasto: gasto.id, ...p, pesos: null }))
      const quien = await nombrador(ctx, [gasto.pagado_por, gasto.creado_por, ...partes.map((p) => p.persona)])
      return { listo: true, gasto: ficha(gasto, suyas, yo.id, false, quien, await gruposDe(ctx, [gasto])) }
    },
  }),

  herramienta({
    nombre: 'cambiar_gasto',
    titulo: 'Cambiar un gasto',
    descripcion:
      'Cambia un gasto (título, monto, fecha, quién pagó, cómo se divide, categoría, grupo), como «Editar» en la app. Manda solo lo que cambia. ' +
      'Si cambias el monto con partes iguales, se vuelve a dividir entre los mismos; con montos exactos, manda las «partes» nuevas. ' +
      `División: ${DESCRIPCION_DIVISION} ` +
      'Lo cambian quien lo anotó y quien pagó. El id sale de ver_gastos; los de las personas, de ver_personas. No avisa a nadie.',
    tipo: 'cambiar',
    entrada: {
      gasto: idDeGasto,
      titulo: z.string().max(200).optional(),
      monto_usd: z.number().optional().describe('El total nuevo, en dólares'),
      fecha: z.string().optional().describe('Día del gasto en California, AAAA-MM-DD'),
      ...entradaReparto,
    },
    correr: async (args, ctx) => {
      const [yo, personas, { gasto, partes: antes }, rendiciones] = await Promise.all([
        ctx.yo(),
        ctx.personas(),
        unGasto(ctx, args.gasto),
        ctx.base.from('rendiciones').select('gasto').eq('gasto', args.gasto).then(sinError),
      ])
      const rendido = rendiciones.length > 0
      const gente = enOrden(yo, personas)
      const enGrupo = new Set(gente.map((p) => p.id))
      const titulo = args.titulo === undefined ? gasto.titulo : args.titulo.trim()
      if (!titulo) throw new Problema('El título no puede quedar vacío.')
      const total = args.monto_usd === undefined ? gasto.monto : centavos(args.monto_usd, 'el monto')
      const fecha = args.fecha === undefined ? gasto.fecha : leerDia(args.fecha, 'la fecha')
      const divisionAntes = DIVISIONES.find((d) => d === gasto.division) ?? 'iguales'
      const division: Division = args.division ?? (args.partes ? 'exactos' : divisionAntes)
      // La categoría sigue al título, salvo que la hayan elegido a mano (borradorDe() de AnotarBorrador.ts)
      const categoriaAntes = CATEGORIAS.find((c) => c === gasto.categoria) ?? 'otro'
      const elegidaAMano = categoriaAntes !== categoriaDe(gasto.titulo)
      const categoria = args.categoria ?? (titulo !== gasto.titulo && !elegidaAMano ? categoriaDe(titulo) : categoriaAntes)
      // Como en la app, quien ya no está en el grupo sale de la lista al editar
      const siguen = antes.filter((p) => enGrupo.has(p.persona))
      let entre = args.entre
      let partesPedidas = args.partes
      if (division === 'iguales' && !entre && !partesPedidas) entre = siguen.map((p) => p.persona)
      if (division === 'exactos' && !partesPedidas && !args.entre && divisionAntes === 'exactos') {
        partesPedidas = siguen.map((p) => ({ persona: p.persona, monto_usd: dolares(p.monto) }))
      }
      const pagadoPor = division === 'solo' ? args.pagado_por : (args.pagado_por ?? gasto.pagado_por)
      const reparto = repartir({ yo, gente, total, division, pagado_por: pagadoPor, entre, partes: partesPedidas })
      // Mismas personas y mismo total en partes iguales: cada uno conserva su parte (cuentaDe() de AnotarBorrador.ts)
      const mismas =
        division === 'iguales' &&
        divisionAntes === 'iguales' &&
        gasto.monto === total &&
        antes.length === reparto.partes.length &&
        antes.every((p) => reparto.partes.some((x) => x.persona === p.persona))
      const partes = mismas ? reparto.partes.map((x) => ({ persona: x.persona, monto: antes.find((p) => p.persona === x.persona)?.monto ?? x.monto })) : reparto.partes
      const guardado = { titulo: gasto.titulo, categoria: categoriaAntes, monto: gasto.monto, fecha: gasto.fecha, pagado_por: gasto.pagado_por, division: divisionAntes, partes: antes }
      const nuevo = { titulo, categoria, monto: total, fecha, pagado_por: reparto.pagado_por, division, partes }
      // El grupo va solo si llega y es otro, como en la app
      const grupo = args.grupo === undefined ? gasto.tema : args.grupo.trim() || null
      const otroGrupo = (grupo ?? null) !== (gasto.tema ?? null)
      if (clave(nuevo) === clave(guardado) && !otroGrupo) {
        const quien = await nombrador(ctx, [gasto.pagado_por, gasto.creado_por, ...antes.map((p) => p.persona)])
        return { listo: true, sin_cambios: true, gasto: ficha(gasto, antes, yo.id, rendido, quien, await gruposDe(ctx, [gasto])) }
      }
      // No se vuelve a preguntar por los pesos si el monto no cambió
      revisarMontoAlto(total, args.monto_confirmado, gasto.monto)
      // Un gasto anotado en pesos los conserva si el monto sigue igual; en montos exactos, además, cada parte tiene que
      // seguir igual (así se saben sus pesos). Si no, queda solo en dólares, como al cambiarlo desde la app de antes.
      const pesosDeParte = (x: Reparto) => (divisionAntes === 'exactos' ? (antes.find((p) => p.persona === x.persona && p.monto === x.monto)?.pesos ?? null) : null)
      const conPesos = partes.map((x) => ({ ...x, pesos: division === 'exactos' ? pesosDeParte(x) : null }))
      const enPesos =
        gasto.pesos != null &&
        gasto.dolar != null &&
        total === gasto.monto &&
        (division !== 'exactos' || (conPesos.every((p) => p.pesos !== null) && conPesos.reduce((s, p) => s + (p.pesos ?? 0), 0) === gasto.pesos))
          ? { pesos: gasto.pesos, dolar: gasto.dolar, dolar_a_mano: gasto.dolar_a_mano }
          : null
      const enviadas = enPesos && division === 'exactos' ? conPesos : partes
      const conGrupo = otroGrupo ? { actualizar_grupo: true, ...(grupo ? { grupo } : {}) } : {}
      const cambiado = sinError(await ctx.base.rpc('cambiar_gasto', { gasto: gasto.id, ...nuevo, partes: enviadas, ...enPesos, ...conGrupo }))
      const suyas = (enPesos ? conPesos : partes.map((x) => ({ ...x, pesos: null }))).map((p) => ({ gasto: cambiado.id, ...p }))
      const quien = await nombrador(ctx, [cambiado.pagado_por, cambiado.creado_por, ...partes.map((p) => p.persona)])
      const sinPesos = gasto.pesos != null && !enPesos
      return {
        listo: true,
        gasto: ficha(cambiado, suyas, yo.id, rendido, quien, await gruposDe(ctx, [cambiado])),
        ...(sinPesos ? { nota: 'Estaba anotado en pesos chilenos; con este cambio queda solo en dólares.' } : {}),
      }
    },
  }),

  herramienta({
    nombre: 'borrar_gasto',
    titulo: 'Eliminar un gasto',
    descripcion:
      'Elimina un gasto, como «Eliminar» en la app: deja de verse y de contar en los saldos de todos los que tenían parte. ' +
      'Se puede deshacer con devolver_gasto y el mismo id. Lo eliminan quien lo anotó y quien pagó. El id sale de ver_gastos.',
    tipo: 'borrar',
    entrada: { gasto: idDeGasto },
    correr: async (args, ctx) => {
      const { gasto } = await unGasto(ctx, args.gasto)
      sinError(await ctx.base.rpc('borrar_gasto', { gasto: gasto.id }))
      return { listo: true, gasto: { id: gasto.id, titulo: gasto.titulo, monto_usd: dolares(gasto.monto) }, para_deshacer: 'devolver_gasto con este id' }
    },
  }),

  herramienta({
    nombre: 'devolver_gasto',
    titulo: 'Devolver un gasto eliminado',
    descripcion: 'Deshace borrar_gasto: el gasto vuelve tal como estaba, con sus partes. El id es el del gasto que se eliminó (lo devolvió borrar_gasto).',
    tipo: 'cambiar',
    entrada: { gasto: z.string().describe('id del gasto eliminado') },
    correr: async (args, ctx) => {
      const { gasto } = await unGasto(ctx, args.gasto, true)
      if (!gasto.borrado_en) return { listo: true, gasto: { id: gasto.id, titulo: gasto.titulo }, nota: 'Ese gasto no estaba eliminado.' }
      sinError(await ctx.base.rpc('devolver_gasto', { gasto: gasto.id }))
      return { listo: true, gasto: { id: gasto.id, titulo: gasto.titulo, monto_usd: dolares(gasto.monto) } }
    },
  }),

  herramienta({
    nombre: 'marcar_pagado',
    titulo: 'Marcar que le pagué a alguien',
    descripcion:
      'Marca que le transferiste a alguien lo que le debes según «Cómo saldar», como «Saldar» en la app: se marca la transferencia entera que sale en ver_saldos. ' +
      'Úsala cuando la persona ya hizo la transferencia. Le llega un aviso a quien recibe. Se deshace con deshacer_pago.',
    tipo: 'cambiar',
    entrada: {
      a: z.string().describe('id de a quién le pagaste (de ver_saldos o ver_personas)'),
      monto_usd: z.number().optional().describe('El monto que viste en ver_saldos, para revisar que no haya cambiado'),
    },
    correr: async (args, ctx) => {
      const { yo, enGrupo, pagos, pendientes } = await cuentas(ctx)
      if (args.a === yo.id) throw new Problema('No te puedes pagar a ti.')
      if (!enGrupo.has(args.a)) throw new Problema('Esa persona no está en el grupo: no se le puede marcar un pago.')
      const quien = await nombrador(ctx, [yo.id, args.a])
      const x = pendientes.find((t) => t.de === yo.id && t.a === args.a)
      if (!x) throw new Problema(`Según Puente no le debes nada a ${quien(args.a).nombre}. Mira ver_saldos.`)
      if (args.monto_usd !== undefined && Math.round(args.monto_usd * 100) !== x.monto) {
        throw new Problema(`Lo que le debes a ${quien(args.a).nombre} ahora es ${plata(x.monto)}, y Puente marca la transferencia entera. Confírmalo con la persona.`)
      }
      return marcar(ctx, 'pague', args.a, x.monto, vistoHasta(pagos), quien)
    },
  }),

  herramienta({
    nombre: 'marcar_recibido',
    titulo: 'Marcar que alguien me pagó',
    descripcion:
      'Marca que alguien te transfirió lo que te debía según «Cómo saldar», como «Me pagó» en la app: se marca la transferencia entera que sale en ver_saldos. ' +
      'Le llega un aviso a quien te pagó. Se deshace con deshacer_pago.',
    tipo: 'cambiar',
    entrada: {
      de: z.string().describe('id de quién te pagó (de ver_saldos)'),
      monto_usd: z.number().optional().describe('El monto que viste en ver_saldos, para revisar que no haya cambiado'),
    },
    correr: async (args, ctx) => {
      const { yo, pagos, pendientes } = await cuentas(ctx)
      if (args.de === yo.id) throw new Problema('No te puedes pagar a ti.')
      const quien = await nombrador(ctx, [yo.id, args.de])
      const x = pendientes.find((t) => t.de === args.de && t.a === yo.id)
      if (!x) throw new Problema(`Según Puente ${quien(args.de).nombre} no te debe nada. Mira ver_saldos.`)
      if (args.monto_usd !== undefined && Math.round(args.monto_usd * 100) !== x.monto) {
        throw new Problema(`Lo que te debe ${quien(args.de).nombre} ahora es ${plata(x.monto)}, y Puente marca la transferencia entera. Confírmalo con la persona.`)
      }
      return marcar(ctx, 'recibi', args.de, x.monto, vistoHasta(pagos), quien)
    },
  }),

  herramienta({
    nombre: 'deshacer_pago',
    titulo: 'Deshacer un pago marcado',
    descripcion:
      'Deshace un pago marcado con marcar_pagado o marcar_recibido: la deuda vuelve a los saldos de los dos. Solo lo deshace quien lo marcó. ' +
      'El id sale de marcar_pagado, marcar_recibido o de pagos_marcados en ver_saldos.',
    tipo: 'borrar',
    entrada: { pago: z.string().describe('id del pago') },
    correr: async (args, ctx) => {
      const pago = sinError(await ctx.base.from('pagos').select('*').eq('id', args.pago).maybeSingle())
      if (!pago) throw new Problema('No encontré ese pago en Puente. Busca el id en ver_saldos.')
      if (pago.borrado_en) throw new Problema('Ese pago ya estaba deshecho.')
      sinError(await ctx.base.rpc('deshacer_pago', { pago: pago.id }))
      const quien = await nombrador(ctx, [pago.de, pago.a])
      return { listo: true, pago: { id: pago.id, de: quien(pago.de), a: quien(pago.a), monto_usd: dolares(pago.monto) } }
    },
  }),

  herramienta({
    nombre: 'rendir',
    titulo: 'Marcar un gasto para rendir',
    descripcion:
      'Marca (rendido: true) o desmarca (false) un gasto en tu rendición, como en la lista de la rendición de la app. Lo que rindes de cada gasto es tu parte ' +
      '(en uno solo tuyo, el total); solo se rinden gastos en que tienes parte. Es personal: nadie más lo ve. El PDF de la rendición se descarga en la app. ' +
      'El id sale de ver_gastos.',
    tipo: 'cambiar',
    entrada: { gasto: idDeGasto, rendido: z.boolean().describe('true para rendirlo, false para sacarlo de la rendición') },
    correr: async (args, ctx) => {
      const [yo, { gasto, partes }] = await Promise.all([ctx.yo(), unGasto(ctx, args.gasto)])
      const rindes = montoQueRindes(gasto, partes, yo.id)
      if (args.rendido && rindes === 0) throw new Problema('No tienes parte en ese gasto: no lo puedes rendir.')
      // Marcar o desmarcar dos veces deja lo mismo (como rendir() de la app)
      if (args.rendido) sinError(await ctx.base.from('rendiciones').upsert({ gasto: gasto.id }, { onConflict: 'gasto,persona', ignoreDuplicates: true }))
      else sinError(await ctx.base.from('rendiciones').delete().eq('gasto', gasto.id))
      return { listo: true, gasto: { id: gasto.id, titulo: gasto.titulo }, rendido: args.rendido, rindes_usd: dolares(rindes) }
    },
  }),
]

// marcar_pagado y marcar_recibido (guardarPago() de src/datos/gastos.ts). "visto": el pago más nuevo que se tenía a
// la vista al calcular la transferencia; si entre esas dos personas hay uno posterior, la base no lo marca otra vez.
async function marcar(ctx: Contexto, lado: 'pague' | 'recibi', otro: string, monto: number, visto: string, quien: (id: string) => Quien) {
  const respuesta =
    lado === 'pague'
      ? await ctx.base.rpc('marcar_pagado', { a: otro, monto, visto_hasta: visto })
      : await ctx.base.rpc('marcar_recibido', { de: otro, monto, visto_hasta: visto })
  if (respuesta.error && esYaMarcado(respuesta.error)) {
    throw new Problema('Esa transferencia ya estaba marcada (quizás la marcó la otra persona). Vuelve a mirar ver_saldos.')
  }
  const pago = sinError(respuesta)
  return {
    listo: true,
    pago: { id: pago.id, de: quien(pago.de), a: quien(pago.a), monto_usd: dolares(pago.monto), marcado_en: enZona(pago.creado_en) },
    aviso: `A ${quien(otro).nombre} le llega un aviso.`,
    para_deshacer: 'deshacer_pago con el id del pago',
  }
}
