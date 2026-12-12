import { z } from 'zod'
import type { Tables } from '../../src/datos/base.ts'
import type { Contexto, Persona } from '../_puente/contexto.ts'
import { herramienta, sinError } from '../_puente/herramienta.ts'
import { Problema } from '../_puente/problema.ts'

// Grupos (Casa Palo Alto, Fintech, IA…), como en la app (src/datos/intereses.ts y src/pantallas/grupo/). En la base se
// llaman temas, y quienes están, interesados. Cualquiera crea uno o se suma («Me sumo»), los del grupo suman a otros
// («Sumar a alguien») y cada uno sale solo («Salir del grupo»). Todos ven todo. Todo cambio pasa por funciones de la
// base (20261124000000_intereses.sql y 20261213000000_grupos.sql), que revisan los permisos; el aviso «te sumó a…» sale
// solo de la base.

type Tema = Tables<'temas'>
type Interesado = Tables<'interesados'>

const NOMBRE_MAX = 40
const TRATA_MAX = 160

const ID_GRUPO = z.string().describe('Id del grupo (de ver_grupos)')

const mismoNombre = (a: string, b: string) => a.trim().toLocaleLowerCase('es') === b.trim().toLocaleLowerCase('es')

// Quién puede cambiar o borrar un grupo: quien lo creó (en la app también quien administra, pero desde Claude o ChatGPT nadie administra)
const puedeCambiar = (t: Tema, yo: Persona) => t.creado_por === yo.id

const estaDentro = (interesados: readonly Interesado[], tema: string, persona: string) => interesados.some((i) => i.tema === tema && i.persona === persona)

function repetido(nombre: string) {
  return new Problema(`Ya hay un grupo que se llama ${nombre.trim()}.`)
}

// Si otra persona lo creó justo antes, la base responde "repetido": se cuenta igual que arriba
function conNombreRepetido(e: unknown, nombre: string): unknown {
  return typeof e === 'object' && e !== null && (e as { hint?: string }).hint === 'repetido' ? repetido(nombre) : e
}

// Nombre y de qué trata, ya revisados
function revisar(nombre: string, deQueTrata: string | null): { nombre: string; deQueTrata: string | null } {
  const limpio = nombre.trim()
  if (!limpio) throw new Problema('Ponle un nombre al grupo.')
  if (limpio.length > NOMBRE_MAX) throw new Problema(`El nombre del grupo es muy largo: tiene que tener ${NOMBRE_MAX} letras o menos.`)
  if (deQueTrata && deQueTrata.length > TRATA_MAX) throw new Problema(`«De qué trata» es muy largo: una línea de ${TRATA_MAX} letras o menos.`)
  return { nombre: limpio, deQueTrata }
}

async function temasVigentes(ctx: Contexto): Promise<Tema[]> {
  return sinError(await ctx.base.from('temas').select('*').is('borrado_en', null))
}

async function interesadosDe(ctx: Contexto, tema: string): Promise<Interesado[]> {
  return sinError(await ctx.base.from('interesados').select('*').eq('tema', tema).order('desde'))
}

async function quienes(ctx: Contexto, ids: readonly string[]) {
  return Promise.all(ids.map(async (id) => (await ctx.quien(id)) ?? { id, nombre: 'Alguien' }))
}

// Primero los grupos en que estás, después los demás; cada parte por nombre (gruposParaElegir de la app)
function enOrden(lista: readonly Tema[], interesados: readonly Interesado[], yo: string): Tema[] {
  const porNombre = (a: Tema, b: Tema) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })
  const mios = lista.filter((t) => estaDentro(interesados, t.id, yo)).sort(porNombre)
  return [...mios, ...lista.filter((t) => !mios.includes(t)).sort(porNombre)]
}

// Un grupo y quiénes están (solo quienes siguen en Puente), por orden de llegada y con quién sumó a quién
async function armar(ctx: Contexto, tema: Tema, interesados: readonly Interesado[]) {
  const [yo, personas] = await Promise.all([ctx.yo(), ctx.personas()])
  const activos = new Set(personas.map((p) => p.id))
  const gente = interesados.filter((i) => i.tema === tema.id && activos.has(i.persona)).sort((a, b) => a.desde.localeCompare(b.desde))
  const dentro = estaDentro(interesados, tema.id, yo.id)
  return {
    id: tema.id,
    nombre: tema.nombre,
    de_que_trata: tema.de_que_trata,
    estas_dentro: dentro,
    cuantos: gente.length,
    personas: await Promise.all(
      gente.map(async (i) => {
        const persona = (await ctx.quien(i.persona)) ?? { id: i.persona, nombre: 'Alguien' }
        return i.sumado_por ? { ...persona, sumado_por: (await ctx.quien(i.sumado_por)) ?? undefined } : persona
      }),
    ),
    creado_por: await ctx.quien(tema.creado_por),
    puedes_cambiarlo: puedeCambiar(tema, yo),
    // Suman a otros los del grupo (en la app también quien administra)
    puedes_sumar_a_otros: dentro,
  }
}

// Lo que se ve de un grupo después de tocarlo (undefined si ya no está)
async function despues(ctx: Contexto, id: string) {
  const tema = (await temasVigentes(ctx)).find((t) => t.id === id)
  return { listo: true, grupo: tema ? await armar(ctx, tema, await interesadosDe(ctx, id)) : undefined }
}

const PERSONAS = z.array(z.string()).min(1).max(40)

export const grupos = [
  herramienta({
    nombre: 'ver_grupos',
    titulo: 'Ver los grupos',
    descripcion:
      'Los grupos del viaje (Casa Palo Alto, Fintech, IA…): de qué trata cada uno, quiénes están (y quién sumó a quién), si estás tú y quién lo creó. Primero en los que estás, cada parte por nombre. Los id sirven para las demás herramientas de grupos, para las tareas de un grupo (ver_tareas y crear_tarea) y para los eventos que van primero a los de un grupo. Las personas del viaje salen de ver_personas.',
    tipo: 'leer',
    entrada: { solo_mios: z.boolean().optional().describe('Solo los grupos en que estás') },
    correr: async (args, ctx) => {
      const yo = await ctx.yo()
      const [deTemas, deInteresados] = await Promise.all([ctx.base.from('temas').select('*').is('borrado_en', null), ctx.base.from('interesados').select('*').order('desde')])
      const interesados = sinError(deInteresados)
      const lista = enOrden(sinError(deTemas), interesados, yo.id).filter((t) => !args.solo_mios || estaDentro(interesados, t.id, yo.id))
      return { total: lista.length, grupos: await Promise.all(lista.map((t) => armar(ctx, t, interesados))) }
    },
  }),

  herramienta({
    nombre: 'crear_grupo',
    titulo: 'Crear un grupo',
    descripcion:
      'Crea un grupo (por ejemplo «Casa Palo Alto» o «Fintech») y quedas dentro. El nombre es obligatorio (hasta 40 letras) y no puede repetir el de otro grupo; «de qué trata» es una línea opcional. Para sumar a otros, después usa sumar_a_grupo.',
    tipo: 'cambiar',
    entrada: {
      nombre: z.string().max(100).describe('Nombre corto del grupo'),
      de_que_trata: z.string().max(400).optional().describe('De qué se trata, en una línea'),
    },
    correr: async (args, ctx) => {
      const { nombre, deQueTrata } = revisar(args.nombre, args.de_que_trata?.trim() || null)
      if ((await temasVigentes(ctx)).some((t) => mismoNombre(t.nombre, nombre))) throw repetido(nombre)
      // Lleva un id armado aquí: si se reintenta y la base ya lo tiene, lo devuelve sin duplicarlo
      const id = crypto.randomUUID()
      let creado: Tema
      try {
        creado = sinError(await ctx.base.rpc('crear_tema', { id, nombre, ...(deQueTrata ? { de_que_trata: deQueTrata } : {}) }))
      } catch (e) {
        throw conNombreRepetido(e, nombre)
      }
      return { listo: true, grupo: await armar(ctx, creado, await interesadosDe(ctx, creado.id)) }
    },
  }),

  herramienta({
    nombre: 'cambiar_grupo',
    titulo: 'Cambiar un grupo',
    descripcion:
      'Cambia el nombre o de qué trata un grupo (hasta 40 letras de nombre, sin repetir el de otro). Manda solo lo que cambia; «de qué trata» vacío lo borra. Puede quien lo creó. El id sale de ver_grupos.',
    tipo: 'cambiar',
    entrada: {
      grupo: ID_GRUPO,
      nombre: z.string().max(100).optional(),
      de_que_trata: z.string().max(400).optional().describe('Vacío lo borra'),
    },
    correr: async (args, ctx) => {
      if (args.nombre === undefined && args.de_que_trata === undefined) throw new Problema('No llegó nada que cambiar.')
      const vigentes = await temasVigentes(ctx)
      const actual = vigentes.find((t) => t.id === args.grupo)
      if (!actual) throw new Problema('Ese grupo ya no está. Los id salen de ver_grupos.')
      // Cambiar manda los dos de nuevo: lo que no llegó se queda como estaba
      const { nombre, deQueTrata } = revisar(args.nombre ?? actual.nombre, args.de_que_trata === undefined ? actual.de_que_trata : args.de_que_trata.trim() || null)
      if (vigentes.some((t) => t.id !== actual.id && mismoNombre(t.nombre, nombre))) throw repetido(nombre)
      let cambiado: Tema
      try {
        cambiado = sinError(await ctx.base.rpc('cambiar_tema', { tema: actual.id, nombre, ...(deQueTrata ? { de_que_trata: deQueTrata } : {}) }))
      } catch (e) {
        throw conNombreRepetido(e, nombre)
      }
      return { listo: true, grupo: await armar(ctx, cambiado, await interesadosDe(ctx, cambiado.id)) }
    },
  }),

  herramienta({
    nombre: 'borrar_grupo',
    titulo: 'Borrar un grupo',
    descripcion:
      'Borra un grupo para todos (se esconde, y devolver_grupo lo trae de vuelta). Puede quien lo creó. Sus tareas quedan, pero sin grupo mientras esté borrado. Los eventos que todavía eran solo para los de ese grupo se abren a todos, y eso avisa a los demás; devuelve cuántos se abrieron. Dentro del primer minuto, devolver_grupo los vuelve a cerrar. El id sale de ver_grupos.',
    tipo: 'borrar',
    entrada: { grupo: ID_GRUPO },
    correr: async (args, ctx) => {
      const eventosAbiertos = sinError(await ctx.base.rpc('borrar_tema', { tema: args.grupo }))
      return { listo: true, grupo: args.grupo, eventos_abiertos: eventosAbiertos, para_deshacer: 'devolver_grupo con este id' }
    },
  }),

  herramienta({
    nombre: 'devolver_grupo',
    titulo: 'Devolver un grupo borrado',
    descripcion:
      'Trae de vuelta un grupo que se borró (deshace borrar_grupo), con quienes estaban y sus tareas. Si pasó menos de un minuto, los eventos que el borrado abrió vuelven a ser solo para el grupo; después quedan abiertos. Falla si ya hay otro grupo con ese nombre. Puede quien lo creó. El id es el que devolvió borrar_grupo.',
    tipo: 'cambiar',
    entrada: { grupo: z.string().describe('Id del grupo borrado (el que devolvió borrar_grupo)') },
    correr: async (args, ctx) => {
      try {
        sinError(await ctx.base.rpc('devolver_tema', { tema: args.grupo }))
      } catch (e) {
        // La base dice "repetido" si otro grupo vigente ya tiene este nombre
        if (typeof e === 'object' && e !== null && (e as { hint?: string }).hint === 'repetido') {
          throw new Problema('Ya hay otro grupo con el mismo nombre: cámbiale el nombre a ese antes de devolver este.')
        }
        throw e
      }
      return despues(ctx, args.grupo)
    },
  }),

  herramienta({
    nombre: 'sumarme_a_grupo',
    titulo: 'Sumarme a un grupo',
    descripcion:
      '«Me sumo»: entras a un grupo. Con eso puedes sumarte a los eventos que van primero para ese grupo y sumar a otros con sumar_a_grupo. Repetirlo no hace nada. El id sale de ver_grupos.',
    tipo: 'cambiar',
    entrada: { grupo: ID_GRUPO },
    correr: async (args, ctx) => {
      sinError(await ctx.base.rpc('me_interesa', { tema: args.grupo }))
      return despues(ctx, args.grupo)
    },
  }),

  herramienta({
    nombre: 'sumar_a_grupo',
    titulo: 'Sumar a alguien a un grupo',
    descripcion:
      '«Sumar a alguien»: sumas a otras personas a un grupo en que estás (si no estás, primero sumarme_a_grupo). A cada una le llega el aviso «te sumó a…»; quienes ya estaban siguen igual. Devuelve a quiénes sumaste: con esos id, deshacer_sumar_a_grupo los saca, solo dentro del primer minuto. Los id de las personas salen de ver_personas.',
    tipo: 'cambiar',
    entrada: {
      grupo: ID_GRUPO,
      personas: PERSONAS.describe('Id de las personas a sumar (de ver_personas)'),
    },
    correr: async (args, ctx) => {
      const [yo, personas, vigentes] = await Promise.all([ctx.yo(), ctx.personas(), temasVigentes(ctx)])
      const grupo = vigentes.find((t) => t.id === args.grupo)
      if (!grupo) throw new Problema('Ese grupo ya no está. Los id salen de ver_grupos.')
      if (!estaDentro(await interesadosDe(ctx, grupo.id), grupo.id, yo.id)) {
        throw new Problema('Solo los del grupo pueden sumar a otros. Si la persona quiere, primero súmate con sumarme_a_grupo.')
      }
      // Como en la app: personas que siguen en Puente, sin ti (tú te sumas con sumarme_a_grupo)
      const activos = new Set(personas.map((p) => p.id))
      const pedidas = [...new Set(args.personas)].filter((id) => id !== yo.id)
      if (pedidas.some((id) => !activos.has(id))) throw new Problema('Una de esas personas no está en Puente. Los id de las personas salen de ver_personas.')
      if (pedidas.length === 0) throw new Problema('Elige al menos a una persona que no seas tú. Para sumarte tú, usa sumarme_a_grupo.')
      const sumados = sinError(await ctx.base.rpc('sumar_a_tema', { tema: grupo.id, personas: pedidas }))
      const yaEstaban = pedidas.filter((id) => !sumados.includes(id))
      return {
        listo: true,
        sumaste: await quienes(ctx, sumados),
        ya_estaban: yaEstaban.length ? await quienes(ctx, yaEstaban) : undefined,
        para_deshacer: sumados.length ? 'deshacer_sumar_a_grupo con este grupo y los id de «sumaste», dentro del primer minuto' : undefined,
        grupo: await armar(ctx, grupo, await interesadosDe(ctx, grupo.id)),
      }
    },
  }),

  herramienta({
    nombre: 'deshacer_sumar_a_grupo',
    titulo: 'Deshacer sumar a un grupo',
    descripcion:
      'Saca de un grupo a quienes acabas de sumar con sumar_a_grupo (manda los id que devolvió). Sirve solo dentro del primer minuto y solo con quienes sumaste tú; después cada uno sale solo con salir_de_grupo.',
    tipo: 'borrar',
    entrada: {
      grupo: ID_GRUPO,
      personas: PERSONAS.describe('Los id que devolvió sumar_a_grupo'),
    },
    correr: async (args, ctx) => {
      const pedidas = [...new Set(args.personas)]
      // Quiénes estaban antes, para contar solo a los que de verdad salieron
      const antes = await interesadosDe(ctx, args.grupo)
      const estaban = pedidas.filter((id) => estaDentro(antes, args.grupo, id))
      sinError(await ctx.base.rpc('deshacer_sumar', { tema: args.grupo, personas: pedidas }))
      const ahora = await interesadosDe(ctx, args.grupo)
      const sacados = estaban.filter((id) => !estaDentro(ahora, args.grupo, id))
      // La base no dice que no: si pasó el minuto (o no los sumaste tú), simplemente no saca a nadie
      if (sacados.length === 0) {
        throw new Problema('No se sacó a nadie: pasó más de un minuto desde que los sumaste, o no los sumaste tú. Ahora cada uno sale solo, con salir_de_grupo.')
      }
      const siguen = estaban.filter((id) => estaDentro(ahora, args.grupo, id))
      const tema = (await temasVigentes(ctx)).find((t) => t.id === args.grupo)
      return {
        listo: true,
        sacaste: await quienes(ctx, sacados),
        siguen: siguen.length ? await quienes(ctx, siguen) : undefined,
        grupo: tema ? await armar(ctx, tema, ahora) : undefined,
      }
    },
  }),

  herramienta({
    nombre: 'salir_de_grupo',
    titulo: 'Salir de un grupo',
    descripcion:
      '«Salir del grupo»: sales de un grupo. Tus tareas y los eventos a los que ya vas no cambian; dejas de poder sumarte por tu cuenta a los que van primero para ese grupo. Cada uno sale solo: a otra persona no se la saca. Para volver, sumarme_a_grupo. El id sale de ver_grupos.',
    tipo: 'borrar',
    entrada: { grupo: ID_GRUPO },
    correr: async (args, ctx) => {
      sinError(await ctx.base.rpc('ya_no_me_interesa', { tema: args.grupo }))
      return despues(ctx, args.grupo)
    },
  }),
]
