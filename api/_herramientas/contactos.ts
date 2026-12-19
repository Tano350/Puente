import { z } from 'zod'
import type { Tables, TablesUpdate } from '../../src/datos/base.ts'
import type { Contexto, Persona } from '../_puente/contexto.ts'
import { diaEn, enZona, leerDia } from '../_puente/formato.ts'
import { herramienta, sinError } from '../_puente/herramienta.ts'
import { Problema } from '../_puente/problema.ts'

// Contactos del viaje y sus notas, como en la app (src/datos/contactos.ts y src/pantallas/contactos/).
// Todos ven todo, salvo lo personal, que ve solo quien lo creó (la base lo esconde). Aquí sí sale el dato del contacto
// (su correo, LinkedIn o teléfono): es lo que la persona ve en la app. Nunca salen correos ni fotos de las personas.

type Contacto = Tables<'contactos'>
type Nota = Tables<'notas'>

// Las cinco etapas de la línea, en orden; "descartado" va aparte
const ETAPAS = ['por_contactar', 'contactado', 'respondio', 'reunion_agendada', 'reunion_hecha'] as const
const TODAS = [...ETAPAS, 'descartado'] as const
type Etapa = (typeof TODAS)[number]
const CANALES = ['correo', 'linkedin', 'telefono'] as const
type Canal = (typeof CANALES)[number]

const CORREO_VALIDO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
// Un enlace cualquiera o "linkedin.com/in/…", con o sin www
const LINKEDIN_VALIDO = /^(https?:\/\/\S+\.\S+|([\w-]+\.)*linkedin\.com\/\S+)$/i

// El mismo texto sin tildes, mayúsculas ni espacios de más (para buscar y para el aviso de "ya existe")
const plano = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ')

// Quién puede cambiar un contacto: quien lo creó y su responsable (en la app también quien administra, pero desde Claude o ChatGPT nadie administra). crear_evento también lo usa.
export const puedeCambiar = (c: Contacto, yo: Persona) => c.creado_por === yo.id || c.responsable === yo.id

// Pasar a "Reunión agendada" desde antes es agendar la reunión, y eso se hace creando el evento con el contacto
// (crear_evento con contacto)
export function seAgenda(desde: Etapa, hacia: Etapa): boolean {
  return hacia === 'reunion_agendada' && ETAPAS.findIndex((e) => e === desde) < ETAPAS.indexOf('reunion_agendada')
}

function revisarDato(canal: Canal, dato: string) {
  if (canal === 'correo' && !CORREO_VALIDO.test(dato)) throw new Problema('Escribe el correo completo, como nombre@empresa.com.')
  if (canal === 'linkedin' && !LINKEDIN_VALIDO.test(dato)) throw new Problema('Escribe el enlace completo, como linkedin.com/in/nombre.')
}

// Qué es un dato, mirándolo; null si no se sabe
function deducirCanal(dato: string): Canal | null {
  if (dato.includes('@')) return 'correo'
  if (/linkedin\.com/i.test(dato)) return 'linkedin'
  if (/^[+\d][\d\s().-]{5,}$/.test(dato)) return 'telefono'
  return null
}

// Si no dijeron el canal, se deduce del dato; si no se puede, se pregunta
function canalDe(dato: string, canal: Canal | null | undefined): Canal {
  const c = canal ?? deducirCanal(dato)
  if (!c) throw new Problema('No sé si ese dato es un correo, un LinkedIn o un teléfono: dime el canal.')
  return c
}

async function ficha(c: Contacto, ctx: Contexto, yo: Persona, notas?: number) {
  return {
    id: c.id,
    nombre: c.nombre,
    organizacion: c.organizacion,
    canal: c.canal,
    dato: c.dato,
    etapa: c.etapa,
    etapa_desde: diaEn(c.etapa_en),
    ...(c.siguiente_paso ? { proximo_paso: c.siguiente_paso, proximo_paso_para: c.siguiente_fecha ?? undefined } : {}),
    responsable: await ctx.quien(c.responsable),
    asignado_por: await ctx.quien(c.asignado_por),
    personal: c.personal,
    creado_por: await ctx.quien(c.creado_por),
    puedes_cambiarlo: puedeCambiar(c, yo),
    notas,
  }
}

async function contactoPorId(ctx: Contexto, id: string): Promise<Contacto> {
  const c = sinError(await ctx.base.from('contactos').select('*').eq('id', id).maybeSingle())
  if (!c) throw new Problema('No encontré ese contacto. Los id salen de ver_contactos; los personales de otra persona no se ven.')
  return c
}

// Una nota lleva un id armado aquí, como en la app
async function insertarNota(ctx: Contexto, contacto: string, texto: string, personal: boolean): Promise<Nota> {
  const nota = { id: crypto.randomUUID(), contacto, texto, personal, creada_en: ctx.ahora().toISOString() }
  return sinError(await ctx.base.from('notas').insert(nota).select('*').single())
}

// Quién queda a cargo: lo personal siempre es de quien lo crea; si no, quien se diga (o quien ya estaba)
async function aCargo(ctx: Contexto, yo: Persona, personal: boolean, responsable: string | undefined, actual: string): Promise<string> {
  if (personal) {
    if (responsable && responsable !== yo.id) throw new Problema('Un contacto personal es siempre tuyo: no se le puede dar a otra persona.')
    return yo.id
  }
  const id = responsable ?? actual
  if (!(await ctx.personas()).some((p) => p.id === id)) throw new Problema('Ese responsable no está en Puente. Los id de las personas salen de ver_personas.')
  return id
}

// Qué sigue con el contacto y para cuándo. Como en la app, sin paso no hay día: al quitar el paso se va también el suyo.
function pasoDe(c: Contacto, pedido: { proximo_paso?: string; proximo_paso_para?: string }): Pick<TablesUpdate<'contactos'>, 'siguiente_paso' | 'siguiente_fecha'> {
  if (pedido.proximo_paso === undefined && pedido.proximo_paso_para === undefined) return {}
  const siguiente_paso = pedido.proximo_paso === undefined ? c.siguiente_paso : pedido.proximo_paso.trim() || null
  const dia = pedido.proximo_paso_para?.trim()
  if (!siguiente_paso) {
    if (dia) throw new Problema('Falta decir cuál es el próximo paso, no solo para cuándo.')
    return { siguiente_paso: null, siguiente_fecha: null }
  }
  return { siguiente_paso, siguiente_fecha: dia === undefined ? c.siguiente_fecha : dia ? leerDia(dia, 'el día del próximo paso') : null }
}

const ETAPA = z.enum(TODAS).describe('por_contactar, contactado, respondio, reunion_agendada, reunion_hecha o descartado')

export const contactos = [
  herramienta({
    nombre: 'ver_contactos',
    titulo: 'Ver los contactos',
    descripcion:
      'Los contactos del viaje (personas de fuera con las que el grupo quiere hablar): nombre, organización, canal y dato, etapa (por_contactar → contactado → respondio → reunion_agendada → reunion_hecha, o descartado), el próximo paso si lo tiene (proximo_paso y para qué día), responsable y cuántas notas tiene cada uno. Los personales de otra persona no salen. Se puede filtrar por etapa, por responsable, por los tuyos o por una palabra. Los id sirven para ver_contacto, cambiar_contacto y las notas.',
    tipo: 'leer',
    entrada: {
      etapa: ETAPA.optional(),
      responsable: z.string().optional().describe('Id de la persona a cargo (de ver_personas)'),
      solo_mios: z.boolean().optional().describe('Solo los que están a tu cargo'),
      buscar: z.string().max(100).optional().describe('Una palabra del nombre o de la organización'),
    },
    correr: async (args, ctx) => {
      const yo = await ctx.yo()
      const [lista, deNotas] = await Promise.all([ctx.base.from('contactos').select('*').order('nombre'), ctx.base.from('notas').select('contacto')])
      const todos = sinError(lista)
      const notas = sinError(deNotas)
      const conteo = new Map<string, number>()
      for (const n of notas) conteo.set(n.contacto, (conteo.get(n.contacto) ?? 0) + 1)
      const palabra = args.buscar ? plano(args.buscar) : ''
      const responsable = args.solo_mios ? yo.id : args.responsable
      const visibles = todos
        .filter((c) => !args.etapa || c.etapa === args.etapa)
        .filter((c) => !responsable || c.responsable === responsable)
        .filter((c) => !palabra || plano(`${c.nombre} ${c.organizacion ?? ''}`).includes(palabra))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
      const por_etapa: Record<string, number> = {}
      for (const c of visibles) por_etapa[c.etapa] = (por_etapa[c.etapa] ?? 0) + 1
      return { total: visibles.length, por_etapa, contactos: await Promise.all(visibles.map((c) => ficha(c, ctx, yo, conteo.get(c.id) ?? 0))) }
    },
  }),

  herramienta({
    nombre: 'ver_contacto',
    titulo: 'Ver un contacto',
    descripcion:
      'Un contacto con todo su detalle: sus datos, la reunión si ya salió una y todas sus notas (con autor, si son personales y si son tuyas; las personales de otra persona no salen). El id sale de ver_contactos.',
    tipo: 'leer',
    entrada: { contacto: z.string().describe('Id del contacto (de ver_contactos)') },
    correr: async (args, ctx) => {
      const yo = await ctx.yo()
      const c = await contactoPorId(ctx, args.contacto)
      const conReunion = c.etapa === 'reunion_agendada' || c.etapa === 'reunion_hecha'
      const [deNotas, deEventos] = await Promise.all([
        ctx.base.from('notas').select('*').eq('contacto', c.id).order('creada_en'),
        conReunion ? ctx.base.from('eventos').select('id, titulo, inicio').eq('contacto', c.id).is('cancelado_en', null).order('inicio') : Promise.resolve(null),
      ])
      const notas = sinError(deNotas)
      // La reunión es el último evento que salió del contacto
      const reunion = deEventos ? sinError(deEventos).at(-1) : undefined
      return {
        ...(await ficha(c, ctx, yo, notas.length)),
        reunion: reunion ? { id: reunion.id, titulo: reunion.titulo, inicio: enZona(reunion.inicio) } : undefined,
        notas: await Promise.all(
          notas.map(async (n) => ({ id: n.id, texto: n.texto, autor: await ctx.quien(n.autor), personal: n.personal, mia: n.autor === yo.id, creada: enZona(n.creada_en) })),
        ),
      }
    },
  }),

  herramienta({
    nombre: 'crear_contacto',
    titulo: 'Agregar un contacto',
    descripcion:
      'Agrega un contacto al viaje; parte en «Por contactar». Solo el nombre es obligatorio. El responsable es quien se encarga (tú, si no dices otro; si es otra persona, le llega un aviso). Si es personal, solo tú lo ves y queda a tu cargo. Puede llevar una primera nota. Si ya había un contacto con ese nombre, lo crea igual y lo avisa en «ya_habia».',
    tipo: 'cambiar',
    entrada: {
      nombre: z.string().max(200).describe('Nombre de la persona con la que se quiere hablar'),
      organizacion: z.string().max(200).optional().describe('Empresa u organización'),
      dato: z.string().max(300).optional().describe('Su correo, el enlace de su LinkedIn o su teléfono'),
      canal: z.enum(CANALES).optional().describe('Qué es el dato; si falta se deduce'),
      responsable: z.string().optional().describe('Id de quien se encarga (de ver_personas); tú, si no dices'),
      personal: z.boolean().optional().describe('Que solo tú lo veas'),
      nota: z.string().max(4000).optional().describe('Una primera nota'),
    },
    correr: async (args, ctx) => {
      const yo = await ctx.yo()
      const nombre = args.nombre.trim()
      if (!nombre) throw new Problema('Ponle un nombre al contacto.')
      const personal = args.personal ?? false
      const responsable = await aCargo(ctx, yo, personal, args.responsable, yo.id)
      const dato = args.dato?.trim() || null
      const canal = dato ? canalDe(dato, args.canal) : null
      if (dato && canal) revisarDato(canal, dato)
      // Como la app, avisa si ya hay otro con ese nombre, pero no lo impide
      const parecidos = sinError(await ctx.base.from('contactos').select('id, nombre, responsable')).filter((c) => plano(c.nombre) === plano(nombre))
      const datos = { nombre, organizacion: args.organizacion?.trim() || null, canal, dato, responsable, personal }
      const creado = sinError(await ctx.base.from('contactos').insert(datos).select('*').single())
      // El contacto ya quedó: si la nota falla no se reporta error, para que reintentar no lo duplique
      let nota: string | undefined
      if (args.nota?.trim()) {
        try {
          await insertarNota(ctx, creado.id, args.nota.trim(), personal)
        } catch {
          nota = 'El contacto quedó, pero la nota no se pudo guardar: agrégala con escribir_nota_de_contacto.'
        }
      }
      return {
        listo: true,
        contacto: await ficha(creado, ctx, yo, nota || !args.nota?.trim() ? 0 : 1),
        nota,
        ya_habia: parecidos.length ? await Promise.all(parecidos.map(async (c) => ({ id: c.id, nombre: c.nombre, responsable: await ctx.quien(c.responsable) }))) : undefined,
      }
    },
  }),

  herramienta({
    nombre: 'cambiar_contacto',
    titulo: 'Cambiar un contacto',
    descripcion:
      'Cambia un contacto: nombre, organización, dato y canal, quién se encarga, si es personal, su próximo paso, o su etapa (por_contactar, contactado, respondio, reunion_agendada, reunion_hecha, descartado). Manda solo lo que cambia; un texto vacío borra organización, dato o próximo paso. Pueden cambiarlo quien lo creó y su responsable. Si pasas el contacto a otra persona, le llega un aviso. Para agendar la reunión no basta cambiar la etapa: crea la reunión con crear_evento y este contacto, y el contacto pasa a «reunion_agendada». Para dejarlo de lado, etapa «descartado». El id sale de ver_contactos.',
    tipo: 'cambiar',
    entrada: {
      contacto: z.string().describe('Id del contacto (de ver_contactos)'),
      nombre: z.string().max(200).optional(),
      organizacion: z.string().max(200).optional().describe('Vacío la borra'),
      dato: z.string().max(300).optional().describe('Correo, enlace de LinkedIn o teléfono; vacío lo borra'),
      canal: z.enum(CANALES).optional().describe('Qué es el dato'),
      responsable: z.string().optional().describe('Id de quien se encarga (de ver_personas)'),
      personal: z.boolean().optional().describe('Que solo tú lo veas (solo quien lo creó puede cambiarlo)'),
      etapa: ETAPA.optional(),
      proximo_paso: z.string().max(200).optional().describe('Qué sigue con este contacto: «Mandarle la presentación». Vacío lo quita, con su día'),
      proximo_paso_para: z.string().optional().describe('Para qué día es el próximo paso, AAAA-MM-DD; vacío lo deja sin día'),
    },
    correr: async (args, ctx) => {
      const yo = await ctx.yo()
      const actual = await contactoPorId(ctx, args.contacto)
      const nombre = args.nombre === undefined ? actual.nombre : args.nombre.trim()
      if (!nombre) throw new Problema('Ponle un nombre al contacto.')
      const personal = args.personal ?? actual.personal
      if (personal !== actual.personal && actual.creado_por !== yo.id) throw new Problema('Solo quien creó el contacto puede hacerlo personal o dejar de serlo.')
      const responsable = await aCargo(ctx, yo, personal, args.responsable, actual.responsable)
      const dato = args.dato === undefined ? actual.dato : args.dato.trim() || null
      // Un dato nuevo se mira por lo que es; si no se sabe, se queda el canal que tenía
      const canal = dato ? canalDe(dato, args.canal ?? (args.dato === undefined ? actual.canal : (deducirCanal(dato) ?? actual.canal))) : null
      if (dato && canal) revisarDato(canal, dato)
      const nuevos = { nombre, organizacion: args.organizacion === undefined ? actual.organizacion : args.organizacion.trim() || null, canal, dato, responsable, personal, ...pasoDe(actual, args) }
      // Como la app, se manda solo lo que cambió
      const cambios = Object.fromEntries(Object.entries(nuevos).filter(([campo, valor]) => valor !== actual[campo as keyof Contacto])) as TablesUpdate<'contactos'>
      if (args.etapa && args.etapa !== actual.etapa) {
        if (seAgenda(actual.etapa, args.etapa)) {
          throw new Problema('Para agendar la reunión, créala con crear_evento y este contacto: así el contacto pasa a «Reunión agendada».')
        }
        cambios.etapa = args.etapa
      }
      if (Object.keys(cambios).length === 0) throw new Problema('Ese contacto ya está así: no hay nada que cambiar.')
      const nuevo = sinError(await ctx.base.from('contactos').update(cambios).eq('id', actual.id).select('*').single())
      return { listo: true, contacto: await ficha(nuevo, ctx, yo) }
    },
  }),

  herramienta({
    nombre: 'borrar_contacto',
    titulo: 'Borrar un contacto',
    descripcion:
      'Borra un contacto con todas sus notas, para siempre. Solo puede quien lo creó, y en la app solo sirve para deshacer un contacto recién agregado. Para dejar de seguir a alguien, usa cambiar_contacto con etapa «descartado».',
    tipo: 'borrar',
    entrada: { contacto: z.string().describe('Id del contacto (de ver_contactos)') },
    correr: async (args, ctx) => {
      const borrados = sinError(await ctx.base.from('contactos').delete().eq('id', args.contacto).select('id'))
      if (borrados.length === 0) {
        throw new Problema('No se borró: ese contacto no está, o no lo creaste tú (solo quien lo creó lo puede borrar). Para dejarlo de lado, cámbialo a «descartado».')
      }
      return { listo: true }
    },
  }),

  herramienta({
    nombre: 'escribir_nota_de_contacto',
    titulo: 'Escribir una nota en un contacto',
    descripcion:
      'Agrega una nota a un contacto (lo que se habló, lo que sigue). Las notas son del grupo, salvo las personales, que solo ve quien las escribió. Se pueden escribir en cualquier contacto que se vea. El id del contacto sale de ver_contactos.',
    tipo: 'cambiar',
    entrada: {
      contacto: z.string().describe('Id del contacto (de ver_contactos)'),
      texto: z.string().max(4000).describe('La nota'),
      personal: z.boolean().optional().describe('Que solo tú la veas'),
    },
    correr: async (args, ctx) => {
      const yo = await ctx.yo()
      const texto = args.texto.trim()
      if (!texto) throw new Problema('La nota está vacía.')
      const nota = await insertarNota(ctx, args.contacto, texto, args.personal ?? false)
      return { listo: true, nota: { id: nota.id, texto: nota.texto, autor: await ctx.quien(yo.id), personal: nota.personal, creada: enZona(nota.creada_en) } }
    },
  }),

  herramienta({
    nombre: 'borrar_nota_de_contacto',
    titulo: 'Borrar una nota',
    descripcion: 'Borra una nota que tú escribiste en un contacto; las de otras personas no se pueden borrar. El id de la nota sale de ver_contacto.',
    tipo: 'borrar',
    entrada: { nota: z.string().describe('Id de la nota (de ver_contacto)') },
    correr: async (args, ctx) => {
      const borradas = sinError(await ctx.base.from('notas').delete().eq('id', args.nota).select('id'))
      if (borradas.length === 0) throw new Problema('No se borró: esa nota no está, o no la escribiste tú (solo puedes borrar las tuyas).')
      return { listo: true }
    },
  }),
]
