import { z } from 'zod'
import type { Tables } from '../../src/datos/base.ts'
import type { Contexto, Persona } from '../_puente/contexto.ts'
import { diaConSemana, diaEn, hoyEnCalifornia, leerDia } from '../_puente/formato.ts'
import { herramienta, sinError } from '../_puente/herramienta.ts'
import { Problema } from '../_puente/problema.ts'

// Tareas del viaje, como en la app (src/datos/tareas.ts, estadoTareas.ts y src/pantallas/tareas/). Una tarea puede
// llevar un grupo (en la base, tareas.tema). Todos ven todo, salvo las personales de otro. Todo cambio pasa por
// funciones de la base (20261110000000_tareas.sql y 20261213000000_grupos.sql), que revisan los permisos; los avisos
// («te asignaron una tarea») salen solos de la base.

type Tarea = Tables<'tareas'>
type Asignado = Tables<'asignados'>

// ---------- En qué está cada tarea: lo mismo que estadoDe() de la app, copiado (esa depende del navegador) ----------

type Modo = 'sin' | 'uno' | 'cada' | 'personal'

type Estado = {
  modo: Modo
  // Quiénes la tienen (ids), sin quienes ya no están en Puente, en el orden en que se asignaron
  personas: string[]
  mia: boolean
  tomadaPorMi: boolean
  // Basta con uno y personal: quién la marcó y cuándo
  hechaPor: { persona: string; en: string } | null
  hechas: number
  total: number
  miParteHecha: boolean
  completa: boolean
}

function estadoDe(tarea: Tarea, asignados: readonly Asignado[], yo: string, activos: ReadonlySet<string>): Estado {
  const todas = asignados.filter((a) => a.tarea === tarea.id).sort((a, b) => a.asignado_en.localeCompare(b.asignado_en))
  const filas = todas.filter((a) => activos.has(a.persona))
  const mia = filas.find((a) => a.persona === yo)
  const modo: Modo = tarea.personal ? 'personal' : todas.length === 0 ? 'sin' : tarea.cada_uno ? 'cada' : 'uno'
  // En "basta con uno" vale la primera marca, aunque quien la hizo ya no esté en Puente
  const marcadas = todas.filter((a) => a.hecha_en !== null).sort((a, b) => a.hecha_en!.localeCompare(b.hecha_en!))
  const hechaPor = modo === 'uno' || modo === 'personal' ? (marcadas[0] ? { persona: marcadas[0].persona, en: marcadas[0].hecha_en! } : null) : null
  const hechas = modo === 'cada' ? filas.filter((a) => a.hecha_en !== null).length : 0
  const total = modo === 'cada' ? filas.length : 0
  return {
    modo,
    personas: filas.map((a) => a.persona),
    mia: Boolean(mia),
    tomadaPorMi: Boolean(mia?.tomada),
    hechaPor,
    hechas,
    total,
    miParteHecha: modo === 'cada' ? Boolean(mia?.hecha_en) : hechaPor !== null,
    completa: modo === 'cada' ? total > 0 && hechas === total : hechaPor !== null,
  }
}

const DIA_MS = 86_400_000
const sumarDias = (dia: string, dias: number) => new Date(new Date(`${dia}T00:00:00Z`).getTime() + dias * DIA_MS).toISOString().slice(0, 10)

// El domingo de la semana de hoy: las semanas van de lunes a domingo
function finDeSemana(hoy: string): string {
  const dia = new Date(`${hoy}T00:00:00Z`).getUTCDay()
  return sumarDias(hoy, dia === 0 ? 0 : 7 - dia)
}

// Cuándo vence, como los grupos de la lista de la app
function cuando(para: string | null, hoy: string): 'atrasada' | 'esta_semana' | 'mas_adelante' | 'sin_fecha' {
  if (!para) return 'sin_fecha'
  if (para < hoy) return 'atrasada'
  return para <= finDeSemana(hoy) ? 'esta_semana' : 'mas_adelante'
}

// De la que vence antes a la que no tiene fecha; con la misma fecha, la más vieja primero
function porFecha(a: Tarea, b: Tarea): number {
  if (a.para !== b.para) {
    if (a.para === null) return 1
    if (b.para === null) return -1
    return a.para.localeCompare(b.para)
  }
  return a.creada_en.localeCompare(b.creada_en)
}

const MODOS = { sin: 'sin_asignar', uno: 'basta_con_uno', cada: 'cada_uno', personal: 'personal' } as const

// ---------- Lo que se cuenta de cada tarea ----------

// Los grupos vigentes, id → nombre. Una tarea cuyo grupo se borró se muestra sin grupo (grupoVigente de la app)
export async function gruposVigentes(ctx: Contexto): Promise<Map<string, string>> {
  return new Map(sinError(await ctx.base.from('temas').select('id, nombre').is('borrado_en', null)).map((t) => [t.id, t.nombre]))
}

async function grupoDe(ctx: Contexto, id: string): Promise<{ id: string; nombre: string }> {
  const nombre = (await gruposVigentes(ctx)).get(id)
  if (nombre === undefined) throw new Problema('Ese grupo ya no está. Los id salen de ver_grupos.')
  return { id, nombre }
}

// Quienes están en un grupo y siguen en Puente, por orden de llegada (delGrupo de NuevaTarea.tsx)
async function delGrupo(ctx: Contexto, grupo: string): Promise<string[]> {
  const [personas, filas] = await Promise.all([ctx.personas(), ctx.base.from('interesados').select('persona').eq('tema', grupo).order('desde')])
  const activos = activosDe(personas)
  return sinError(filas)
    .map((f) => f.persona)
    .filter((p) => activos.has(p))
}

async function quienes(ctx: Contexto, ids: readonly string[]) {
  return Promise.all(ids.map(async (id) => (await ctx.quien(id)) ?? { id, nombre: 'Alguien' }))
}

async function resumen(
  ctx: Contexto,
  tarea: Tarea,
  asignados: readonly Asignado[],
  yo: Persona,
  activos: ReadonlySet<string>,
  hoy: string,
  grupos: ReadonlyMap<string, string>,
) {
  const e = estadoDe(tarea, asignados, yo.id, activos)
  const marca = new Map(asignados.filter((a) => a.tarea === tarea.id).map((a) => [a.persona, a.hecha_en]))
  const gente = await quienes(ctx, e.personas)
  return {
    id: tarea.id,
    titulo: tarea.titulo,
    grupo: tarea.tema !== null && grupos.has(tarea.tema) ? { id: tarea.tema, nombre: grupos.get(tarea.tema) } : undefined,
    notas: tarea.notas,
    para: tarea.para,
    para_dia: tarea.para ? diaConSemana(tarea.para) : undefined,
    cuando: cuando(tarea.para, hoy),
    modo: MODOS[e.modo],
    personas: gente.map((p) => ({ ...p, hecha: Boolean(marca.get(p.id)) })),
    hecha: e.completa,
    avance: e.modo === 'cada' ? `${e.hechas} de ${e.total}` : undefined,
    hecha_por: e.hechaPor ? { ...((await ctx.quien(e.hechaPor.persona)) ?? { id: e.hechaPor.persona, nombre: 'Alguien' }), dia: diaEn(e.hechaPor.en) } : undefined,
    atrasada: tarea.para !== null && tarea.para < hoy && !e.completa,
    mia: e.mia,
    me_la_tome: e.tomadaPorMi,
    mi_parte_hecha: e.mia ? e.miParteHecha : undefined,
    creada_por: await ctx.quien(tarea.creada_por),
    // Quién puede cambiar o borrar: quien la creó (en la app también quien administra, pero desde Claude o ChatGPT nadie administra)
    puedes_cambiarla: tarea.creada_por === yo.id,
  }
}

const activosDe = (personas: readonly Persona[]) => new Set(personas.map((p) => p.id))

// Lo que se ve de una tarea después de tocarla: la fila y sus asignados de ahora
async function armar(ctx: Contexto, tarea: Tarea) {
  const [yo, personas, asignados, grupos] = await Promise.all([ctx.yo(), ctx.personas(), ctx.base.from('asignados').select('*').eq('tarea', tarea.id), gruposVigentes(ctx)])
  return resumen(ctx, tarea, sinError(asignados), yo, activosDe(personas), hoyEnCalifornia(ctx.ahora()), grupos)
}

// Una tarea que no esté borrada (y que se vea: las personales de otro no)
async function tareaPorId(ctx: Contexto, id: string): Promise<Tarea | null> {
  return sinError(await ctx.base.from('tareas').select('*').eq('id', id).is('borrada_en', null).maybeSingle())
}

async function despues(ctx: Contexto, id: string) {
  const tarea = await tareaPorId(ctx, id)
  return { listo: true, tarea: tarea ? await armar(ctx, tarea) : undefined }
}

// Para quién es: personas que siguen en Puente, y "cada uno" solo con dos o más (como en la app)
async function revisarGente(ctx: Contexto, yo: Persona, personal: boolean, cadaUno: boolean, personas: readonly string[]): Promise<string[]> {
  const gente = [...new Set(personas)]
  if (personal) {
    if (gente.some((id) => id !== yo.id)) throw new Problema('Una tarea personal es solo tuya: no puede llevar a otras personas.')
    return [yo.id]
  }
  const activos = activosDe(await ctx.personas())
  if (gente.some((id) => !activos.has(id))) throw new Problema('Una de esas personas no está en Puente. Los id de las personas salen de ver_personas.')
  if (cadaUno && gente.length < 2) throw new Problema('«Cada uno» solo cuenta con dos personas o más.')
  return gente
}

const ID_PERSONAS = z.array(z.string()).max(40).describe('Id de las personas (de ver_personas); vacío = sin asignar, cualquiera se la toma')

export const tareas = [
  herramienta({
    nombre: 'ver_tareas',
    titulo: 'Ver las tareas',
    descripcion:
      'Las tareas del viaje, de la que vence antes a la que no tiene fecha: para quién es (personas y quién ya la hizo), para cuándo, su grupo si tiene, si es personal, si es de cada uno («avance»: 2 de 5), quién la marcó hecha y si está atrasada. Por defecto salen las por hacer; con estado «hechas» o «todas» salen también las hechas, y con grupo solo las de ese grupo. Las personales de otra persona no salen. Los id sirven para las demás herramientas de tareas. Modos: sin_asignar (cualquiera se la toma con tomar_tarea), basta_con_uno (la hace uno de los asignados), cada_uno (cada asignado hace la suya) y personal.',
    tipo: 'leer',
    entrada: {
      estado: z.enum(['por_hacer', 'hechas', 'todas']).optional().describe('Por defecto, por_hacer'),
      solo_mias: z.boolean().optional().describe('Solo las tuyas (donde tienes parte); «hecha» mira entonces tu parte'),
      grupo: z.string().optional().describe('Solo las de este grupo (id de ver_grupos)'),
    },
    correr: async (args, ctx) => {
      const [yo, personas, deTareas, deAsignados, grupos] = await Promise.all([
        ctx.yo(),
        ctx.personas(),
        ctx.base.from('tareas').select('*').is('borrada_en', null).order('para', { nullsFirst: false }).order('creada_en'),
        ctx.base.from('asignados').select('*'),
        gruposVigentes(ctx),
      ])
      if (args.grupo !== undefined && !grupos.has(args.grupo)) throw new Problema('Ese grupo ya no está. Los id salen de ver_grupos.')
      const lista = sinError(deTareas)
      const asignados = sinError(deAsignados)
      const activos = activosDe(personas)
      const hoy = hoyEnCalifornia(ctx.ahora())
      const estado = args.estado ?? 'por_hacer'
      const elegidas = lista
        .filter((t) => {
          if (args.grupo !== undefined && t.tema !== args.grupo) return false
          const e = estadoDe(t, asignados, yo.id, activos)
          if (args.solo_mias && !e.mia) return false
          const hecha = args.solo_mias ? e.miParteHecha : e.completa
          return estado === 'todas' || (estado === 'hechas' ? hecha : !hecha)
        })
        .sort(porFecha)
      return { hoy: diaConSemana(hoy), total: elegidas.length, tareas: await Promise.all(elegidas.map((t) => resumen(ctx, t, asignados, yo, activos, hoy, grupos))) }
    },
  }),

  herramienta({
    nombre: 'crear_tarea',
    titulo: 'Crear una tarea',
    descripcion:
      'Crea una tarea con título, notas, para cuándo (un día, sin hora), grupo y para quién. Sin personas queda sin asignar y cualquiera se la toma; con grupo (id de ver_grupos) y sin personas, es para los que están en ese grupo, como en la app. Con varias personas basta con que una la haga; con cada_uno: true cada una hace la suya (solo con dos o más). Personal: solo tú la ves y es tuya, y no lleva grupo. A las personas que pones (que no seas tú) les llega un aviso.',
    tipo: 'cambiar',
    entrada: {
      titulo: z.string().max(300).describe('Qué hay que hacer'),
      notas: z.string().max(4000).optional().describe('Detalles'),
      para: z.string().optional().describe('Para qué día, AAAA-MM-DD (en California)'),
      personas: ID_PERSONAS.optional(),
      cada_uno: z.boolean().optional().describe('Que cada persona haga la suya (con dos o más)'),
      personal: z.boolean().optional().describe('Que solo tú la veas y sea tuya'),
      grupo: z.string().optional().describe('Id del grupo (de ver_grupos)'),
    },
    correr: async (args, ctx) => {
      const yo = await ctx.yo()
      const titulo = args.titulo.trim()
      if (!titulo) throw new Problema('Ponle un título a la tarea.')
      const para = args.para?.trim() ? leerDia(args.para, 'el día de la tarea') : null
      const personal = args.personal ?? false
      const cadaUno = args.cada_uno ?? false
      const grupoPedido = args.grupo?.trim() || null
      if (grupoPedido && personal) throw new Problema('Una tarea personal no lleva grupo: es solo tuya.')
      const grupo = grupoPedido ? await grupoDe(ctx, grupoPedido) : null
      // Como en la app, elegir un grupo la deja para los que están en él, si no se dice para quién
      const pedidas = args.personas ?? (grupo ? await delGrupo(ctx, grupo.id) : [])
      const personas = await revisarGente(ctx, yo, personal, cadaUno, pedidas)
      const notas = args.notas?.trim()
      // Lleva un id armado aquí: si se reintenta y la base ya la tiene, la devuelve sin duplicarla
      const id = crypto.randomUUID()
      const creada = sinError(
        await ctx.base.rpc('crear_tarea', { id, titulo, cada_uno: cadaUno, personal, personas, ...(notas ? { notas } : {}), ...(para ? { para } : {}), ...(grupo ? { tema: grupo.id } : {}) }),
      )
      return { listo: true, tarea: await armar(ctx, creada) }
    },
  }),

  herramienta({
    nombre: 'cambiar_tarea',
    titulo: 'Cambiar una tarea',
    descripcion:
      'Cambia una tarea: título, notas, para cuándo, grupo, para quién o cómo se hace. Manda solo lo que cambia; un texto vacío borra las notas, la fecha o el grupo. Cambiar el grupo no cambia para quién es: si debe ser para los del grupo, manda también personas. Hacerla personal le quita el grupo. Si cambias las personas, manda la lista completa: quien sigue conserva su marca y quien sale la pierde; a los nuevos les llega un aviso. Puede cambiarla quien la creó. El id sale de ver_tareas.',
    tipo: 'cambiar',
    entrada: {
      tarea: z.string().describe('Id de la tarea (de ver_tareas)'),
      titulo: z.string().max(300).optional(),
      notas: z.string().max(4000).optional().describe('Vacío las borra'),
      para: z.string().optional().describe('AAAA-MM-DD; vacío quita la fecha'),
      personas: ID_PERSONAS.optional(),
      cada_uno: z.boolean().optional(),
      personal: z.boolean().optional().describe('Solo quien la creó puede hacerla personal o dejar de serlo'),
      grupo: z.string().optional().describe('Id del grupo (de ver_grupos); vacío la deja sin grupo'),
    },
    correr: async (args, ctx) => {
      if ([args.titulo, args.notas, args.para, args.personas, args.cada_uno, args.personal, args.grupo].every((v) => v === undefined)) throw new Problema('No llegó nada que cambiar.')
      const yo = await ctx.yo()
      const actual = await tareaPorId(ctx, args.tarea)
      if (!actual) throw new Problema('Esa tarea ya no está. Los id salen de ver_tareas.')
      const asignados = sinError(await ctx.base.from('asignados').select('*').eq('tarea', actual.id))
      const estado = estadoDe(actual, asignados, yo.id, activosDe(await ctx.personas()))
      // Cambiar manda todo de nuevo: lo que no llegó se queda como estaba
      const titulo = args.titulo === undefined ? actual.titulo : args.titulo.trim()
      if (!titulo) throw new Problema('Ponle un título a la tarea.')
      const notas = args.notas === undefined ? actual.notas?.trim() : args.notas.trim()
      const para = args.para === undefined ? actual.para : args.para.trim() ? leerDia(args.para, 'el día de la tarea') : null
      const personal = args.personal ?? actual.personal
      const cadaUno = args.cada_uno ?? actual.cada_uno
      // El grupo cambia solo si llega (cambia_tema en la base). Uno nuevo tiene que estar vigente; el que ya tenía se
      // conserva aunque se haya borrado
      const grupo = args.grupo === undefined ? undefined : args.grupo.trim() || null
      if (grupo && personal) throw new Problema('Una tarea personal no lleva grupo: es solo de quien la creó.')
      if (grupo && grupo !== actual.tema) await grupoDe(ctx, grupo)
      const personas = await revisarGente(ctx, yo, personal, cadaUno && !personal, args.personas ?? estado.personas)
      const cambiada = sinError(
        await ctx.base.rpc('cambiar_tarea', {
          tarea: actual.id,
          titulo,
          cada_uno: cadaUno,
          personal,
          personas,
          ...(notas ? { notas } : {}),
          ...(para ? { para } : {}),
          ...(grupo === undefined ? {} : { cambia_tema: true, ...(grupo ? { tema: grupo } : {}) }),
        }),
      )
      return { listo: true, tarea: await armar(ctx, cambiada) }
    },
  }),

  herramienta({
    nombre: 'borrar_tarea',
    titulo: 'Borrar una tarea',
    descripcion:
      'Borra una tarea para todos (se esconde, y devolver_tarea la trae de vuelta). Puede borrarla quien la creó. Si solo quieres dejar de tenerla tú, usa soltar_tarea. El id sale de ver_tareas.',
    tipo: 'borrar',
    entrada: { tarea: z.string().describe('Id de la tarea (de ver_tareas)') },
    correr: async (args, ctx) => {
      sinError(await ctx.base.rpc('borrar_tarea', { tarea: args.tarea }))
      return { listo: true, tarea: args.tarea, para_deshacer: 'devolver_tarea con este id' }
    },
  }),

  herramienta({
    nombre: 'devolver_tarea',
    titulo: 'Devolver una tarea borrada',
    descripcion: 'Trae de vuelta una tarea que se borró (deshace borrar_tarea). Puede quien la creó. El id es el que devolvió borrar_tarea.',
    tipo: 'cambiar',
    entrada: { tarea: z.string().describe('Id de la tarea borrada (el que devolvió borrar_tarea)') },
    correr: async (args, ctx) => {
      sinError(await ctx.base.rpc('devolver_tarea', { tarea: args.tarea }))
      return despues(ctx, args.tarea)
    },
  }),

  herramienta({
    nombre: 'tomar_tarea',
    titulo: 'Tomar una tarea',
    descripcion: '«Me la tomo»: te quedas con una tarea que no tiene a nadie. Si otra persona se la tomó antes, avisa. Después la puedes soltar con soltar_tarea. El id sale de ver_tareas (modo sin_asignar).',
    tipo: 'cambiar',
    entrada: { tarea: z.string().describe('Id de la tarea (de ver_tareas)') },
    correr: async (args, ctx) => {
      sinError(await ctx.base.rpc('tomar_tarea', { tarea: args.tarea }))
      return despues(ctx, args.tarea)
    },
  }),

  herramienta({
    nombre: 'soltar_tarea',
    titulo: 'Soltar una tarea',
    descripcion: 'Dejas una tarea que te tomaste con tomar_tarea; vuelve a quedar sin asignar si no queda nadie. Solo quien se la tomó la puede soltar (a quien se la asignaron, no).',
    tipo: 'borrar',
    entrada: { tarea: z.string().describe('Id de la tarea (de ver_tareas)') },
    correr: async (args, ctx) => {
      sinError(await ctx.base.rpc('soltar_tarea', { tarea: args.tarea }))
      return despues(ctx, args.tarea)
    },
  }),

  herramienta({
    nombre: 'marcar_tarea',
    titulo: 'Marcar una tarea como hecha',
    descripcion:
      'Marca tu parte de una tarea como hecha (o la desmarca con hecha: false). Solo quienes la tienen la pueden marcar. En «cada_uno» marca solo la tuya; en «basta_con_uno» la tarea queda hecha para todos (si otra persona ya la marcó, queda como está), y desmarcar la deja por hacer para todos. El id sale de ver_tareas.',
    tipo: 'cambiar',
    entrada: {
      tarea: z.string().describe('Id de la tarea (de ver_tareas)'),
      hecha: z.boolean().optional().describe('true (por defecto) la marca hecha; false la desmarca'),
    },
    correr: async (args, ctx) => {
      sinError(await ctx.base.rpc('marcar_tarea', { tarea: args.tarea, hecha: args.hecha ?? true }))
      return despues(ctx, args.tarea)
    },
  }),
]
