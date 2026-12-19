import { z } from 'zod'
import type { Tables, TablesInsert, TablesUpdate } from '../../src/datos/base.ts'
import type { Contexto, Persona } from '../_puente/contexto.ts'
import { diaConSemana, diaEn, enZona, hoyEnCalifornia, leerDia, leerMomento, momento, type Zona } from '../_puente/formato.ts'
import { herramienta, mensajeDeError, sinError, type Herramienta } from '../_puente/herramienta.ts'
import { Problema } from '../_puente/problema.ts'
import { puedeCambiar, seAgenda } from './contactos.ts'

// Agenda: eventos, quiénes van (y la lista de espera), tus ratos ocupados y las notas de reunión.
// Como en la app (src/datos/eventos.ts y src/pantallas/agenda/): la misma función de la base o la misma tabla, con los
// mismos argumentos. Lo que la base ya revisa (quién organiza, cupos, que estés allá ese día…) lo dice ella misma, con
// un mensaje para la persona. Nada de Google Calendar ni de administrar, y nunca salen correos ni fotos. De la agenda de los demás
// solo salen sus ratos ocupados (agendas() ya deja afuera lo de Google si el pase es de una IA).

type Evento = Tables<'eventos'>
type Asistente = Tables<'asistentes'>

// Los cupos van de 1 a los 14 del grupo (CUPOS en CrearBorrador.ts); la base deja hasta 99
const CUPOS = { min: 1, max: 14 }
const TIPOS = ['visita', 'reunion', 'comida', 'otro'] as const
const MODOS = ['para_todos', 'con_cupo', 'cerrado'] as const
// Lo más que se mira de una vez en ver_agenda: los eventos y sus notas caben en una respuesta
const MAX_DIAS = 92
const DIAS_POR_OMISION = 28
// agendas() de la base acepta como mucho 45 días de una vez
const MAX_MS_AGENDAS = 45 * 24 * 3600 * 1000

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// El id de algo, con un mensaje claro si no tiene la forma de uno (en vez del error de la base)
function idDe(valor: string, que: string, de: string): string {
  const id = valor.trim()
  if (!UUID.test(id)) throw new Problema(`«${valor}» no es un id de ${que} de Puente. Los id salen de ${de}.`)
  return id
}

const ZONA = z.enum(['california', 'chile']).optional().describe('Zona de las horas: california (por omisión) o chile. Se guardan en UTC y salen en esta zona.')
const EVENTO = z.string().describe('Id del evento (sale de ver_agenda)')
const PERSONA = z.string().describe('Id de la persona (sale de ver_personas)')

const limpio = (t: string | undefined) => (t === undefined ? undefined : t.trim() || null)

function sumarDias(dia: string, dias: number): string {
  const fecha = new Date(`${dia}T12:00:00Z`)
  fecha.setUTCDate(fecha.getUTCDate() + dias)
  return fecha.toISOString().slice(0, 10)
}

// Sin los campos vacíos: la respuesta queda corta
function compacto<T extends Record<string, unknown>>(objeto: T): Partial<T> {
  return Object.fromEntries(Object.entries(objeto).filter(([, v]) => v !== null && v !== undefined)) as Partial<T>
}

// ¿Es todavía solo para los de su grupo? (soloParaTema en src/datos/eventos.ts)
const soloParaTema = (e: Pick<Evento, 'tema' | 'abierto_en' | 'modo'>) => e.tema !== null && e.abierto_en === null && e.modo !== 'cerrado'

// ¿Está allá el día del evento? (el día en California, dentro de su estadía; estaAllaEse en la app)
function estaAlla(p: Pick<Persona, 'llega' | 'vuelve'>, inicio: string): boolean {
  const dia = diaEn(inicio, 'california')
  return Boolean(p.llega && p.vuelve && p.llega <= dia && dia <= p.vuelve)
}

// Quiénes van y quiénes esperan, en orden de llegada (asistentesDe en la app)
function asistentesDe(evento: string, asistentes: Asistente[]) {
  const del = asistentes.filter((a) => a.evento === evento).sort((a, b) => a.desde.localeCompare(b.desde))
  return { van: del.filter((a) => a.estado === 'va'), espera: del.filter((a) => a.estado === 'espera') }
}

// Lo propio de un evento, sin gente: lo que devuelven crear_evento, cambiar_evento y compañía
function fila(e: Evento, zona: Zona) {
  return compacto({
    id: e.id,
    titulo: e.titulo,
    tipo: e.tipo,
    dia: diaConSemana(diaEn(e.inicio, zona)),
    empieza: enZona(e.inicio, zona),
    termina: enZona(e.fin, zona),
    lugar: e.lugar,
    direccion: e.direccion,
    notas: e.notas,
    modo: e.modo,
    cupos: e.cupos,
    grupo: e.tema,
    solo_para_ese_grupo: soloParaTema(e) || undefined,
  })
}

async function eventoDe(ctx: Contexto, id: string): Promise<Evento> {
  const evento = sinError(await ctx.base.from('eventos').select('*').eq('id', idDe(id, 'un evento', 'ver_agenda')).maybeSingle())
  if (!evento) throw new Problema('Ese evento no está en Puente. Los id salen de ver_agenda.')
  return evento
}

async function contactoDe(ctx: Contexto, id: string): Promise<Tables<'contactos'>> {
  const contacto = sinError(await ctx.base.from('contactos').select('*').eq('id', idDe(id, 'un contacto', 'ver_contactos')).maybeSingle())
  if (!contacto) throw new Problema('Ese contacto no está en Puente (o es personal de otra persona). Los id salen de ver_contactos.')
  return contacto
}

async function personaDe(ctx: Contexto, id: string): Promise<{ id: string; nombre: string }> {
  const limpia = idDe(id, 'una persona', 'ver_personas')
  if (!(await ctx.personas()).some((p) => p.id === limpia)) throw new Problema('Esa persona no está en Puente. Los id salen de ver_personas.')
  return (await ctx.quien(limpia))!
}

async function nombres(ctx: Contexto, asistentes: Asistente[]) {
  return (await Promise.all(asistentes.map((a) => ctx.quien(a.persona)))).flatMap((q) => (q ? [q] : []))
}

export const eventos: Herramienta[] = [
  herramienta({
    nombre: 'ver_agenda',
    titulo: 'Ver el calendario',
    descripcion:
      'El Calendario: los eventos no cancelados de un rango de días (por omisión, desde hoy y 4 semanas) con tipo, horas, lugar, notas, quién organiza, modo (para_todos, con_cupo con sus cupos, o cerrado: solo van los que suma quien organiza), quiénes van y quiénes esperan en la lista de espera (en orden), cómo estás tú (va, en_espera o no), el contacto o el grupo si tiene y las notas de reunión. También tus ratos ocupados del rango (con privado) y los ratos ocupados de los demás en ese rango, con su nombre, las horas y el título o «Ocupado» si es privado o si esa persona aún no toca «Entendido» en el aviso del Calendario de la app; de lo de Google Calendar de nadie sale nada. Los ratos de los demás cubren como mucho 45 días desde el primero (si pides más, lo dice en ratos_de_los_demas_hasta). Aquí salen los id de los eventos y de los ratos ocupados para las demás herramientas. Las horas están en California (o en Chile, con zona).',
    tipo: 'leer',
    entrada: {
      desde: z.string().optional().describe('Primer día, AAAA-MM-DD (por omisión, hoy)'),
      hasta: z.string().optional().describe(`Último día, AAAA-MM-DD (por omisión, ${DIAS_POR_OMISION} días después del primero; como mucho ${MAX_DIAS} días en total)`),
      zona: ZONA,
    },
    correr: async (args, ctx) => {
      const zona: Zona = args.zona ?? 'california'
      const ahora = ctx.ahora()
      const primero = args.desde === undefined ? diaEn(ahora, zona) : leerDia(args.desde, 'el día de inicio')
      const ultimo = args.hasta === undefined ? sumarDias(primero, DIAS_POR_OMISION - 1) : leerDia(args.hasta, 'el último día')
      if (ultimo < primero) throw new Problema('El último día no puede ser antes del primero.')
      if (sumarDias(primero, MAX_DIAS - 1) < ultimo) throw new Problema(`Mira como mucho ${MAX_DIAS} días de una vez.`)
      const desde = momento(primero, '00:00', zona)
      const hasta = momento(sumarDias(ultimo, 1), '00:00', zona)

      const yo = await ctx.yo()
      // La base mira como mucho 45 días de los ratos de los demás: si el rango es más largo, se recorta
      const tope = new Date(Date.parse(desde) + MAX_MS_AGENDAS).toISOString()
      const recortado = Date.parse(hasta) > Date.parse(tope)
      const [lista, ocupados, deLosDemas] = await Promise.all([
        ctx.base.from('eventos').select('*').is('cancelado_en', null).lt('inicio', hasta).gt('fin', desde).order('inicio'),
        ctx.base.from('ocupados').select('*').eq('persona', yo.id).lt('inicio', hasta).gt('fin', desde).order('inicio'),
        ctx.base.rpc('agendas', { desde, hasta: recortado ? tope : hasta }),
      ])
      const eventosDelRango = sinError(lista)
      const ratos = sinError(ocupados)
      // Solo los ratos de otras personas: lo tuyo ya sale arriba y lo de Google no es para las IA
      const ratosDeOtros = (sinError(deLosDemas) ?? []).filter((r) => r.origen === 'rato' && r.persona !== yo.id)

      const ids = eventosDelRango.map((e) => e.id)
      const pasados = eventosDelRango.filter((e) => Date.parse(e.fin) < ahora.getTime()).map((e) => e.id)
      const contactos = [...new Set(eventosDelRango.flatMap((e) => (e.contacto ? [e.contacto] : [])))]
      const temas = [...new Set(eventosDelRango.flatMap((e) => (e.tema ? [e.tema] : [])))]
      const [asistentes, notas, losContactos, losTemas] = await Promise.all([
        ids.length ? ctx.base.from('asistentes').select('*').in('evento', ids).order('desde') : null,
        pasados.length ? ctx.base.from('notas_reunion').select('*').in('evento', pasados) : null,
        contactos.length ? ctx.base.from('contactos').select('id, nombre, organizacion').in('id', contactos) : null,
        temas.length ? ctx.base.from('temas').select('id, nombre').in('id', temas) : null,
      ])
      const todosLosAsistentes = asistentes ? sinError(asistentes) : []
      const todasLasNotas = notas ? sinError(notas) : []
      const contactoDe = new Map((losContactos ? sinError(losContactos) : []).map((c) => [c.id, c]))
      const temaDe = new Map((losTemas ? sinError(losTemas) : []).map((t) => [t.id, t.nombre]))

      const salida = []
      for (const e of eventosDelRango) {
        const { van, espera } = asistentesDe(e.id, todosLosAsistentes)
        const puesto = espera.findIndex((a) => a.persona === yo.id)
        const voy = van.some((a) => a.persona === yo.id)
        const delEvento = todasLasNotas
          .filter((n) => n.evento === e.id)
          .sort((a, b) => (a.autor === yo.id ? -1 : b.autor === yo.id ? 1 : b.escrita_en.localeCompare(a.escrita_en)))
        const contacto = e.contacto ? contactoDe.get(e.contacto) : undefined
        salida.push({
          ...fila(e, zona),
          organiza: await ctx.quien(e.organizador),
          cupos_libres: e.modo === 'con_cupo' ? Math.max(0, (e.cupos ?? 0) - van.length) : undefined,
          van: await nombres(ctx, van),
          en_espera: espera.length ? await nombres(ctx, espera) : undefined,
          yo: voy ? 'va' : puesto >= 0 ? 'en_espera' : 'no',
          mi_puesto_en_la_espera: puesto >= 0 ? puesto + 1 : undefined,
          estas_alla_ese_dia: !voy ? estaAlla(yo, e.inicio) : undefined,
          ya_paso: Date.parse(e.fin) < ahora.getTime() || undefined,
          puedes_cambiarlo: e.organizador === yo.id || undefined,
          contacto: e.contacto ? (contacto ? compacto({ id: contacto.id, nombre: contacto.nombre, organizacion: contacto.organizacion }) : { id: e.contacto }) : undefined,
          grupo: e.tema ? { id: e.tema, nombre: temaDe.get(e.tema) ?? null, solo_para_ese_grupo: soloParaTema(e) } : undefined,
          notas_de_reunion: delEvento.length
            ? await Promise.all(
                delEvento.map(async (n) => compacto({ autor: await ctx.quien(n.autor), es_mia: n.autor === yo.id || undefined, aprendi: n.aprendi, sigue: n.sigue, escrita: enZona(n.escrita_en, zona) })),
              )
            : undefined,
        })
      }
      return {
        zona,
        hoy_en_california: diaConSemana(hoyEnCalifornia(ahora)),
        desde: primero,
        hasta: ultimo,
        eventos: salida.map(compacto),
        ratos_ocupados: ratos.map((o) => ({ id: o.id, titulo: o.titulo, privado: o.privado, empieza: enZona(o.inicio, zona), termina: enZona(o.fin, zona) })),
        ratos_ocupados_de_los_demas: await Promise.all(
          ratosDeOtros.map(async (r) => ({ persona: await ctx.quien(r.persona), titulo: r.titulo ?? 'Ocupado', empieza: enZona(r.inicio, zona), termina: enZona(r.fin, zona) })),
        ),
        ratos_de_los_demas_hasta: recortado ? diaEn(tope, zona) : undefined,
      }
    },
  }),

  herramienta({
    nombre: 'ir_a_evento',
    titulo: 'Ir a un evento',
    descripcion:
      'Te anota en un evento: en uno para todos confirma que vas; en uno con cupo toma un lugar. Falla, con el motivo, si ese día no estás allá, si el evento es cerrado (solo suma quien organiza), si ya pasó, si no quedan cupos (ahí usa esperar_evento) o si todavía es solo para los de su grupo. El id sale de ver_agenda. No avisa a nadie.',
    tipo: 'cambiar',
    entrada: { evento: EVENTO },
    correr: async (args, ctx) => {
      const evento = idDe(args.evento, 'un evento', 'ver_agenda')
      sinError(await ctx.base.rpc('ir', { evento }))
      return { listo: true, evento, yo: 'va' }
    },
  }),

  herramienta({
    nombre: 'esperar_evento',
    titulo: 'Anotarte en la lista de espera',
    descripcion:
      'Te anota en la lista de espera de un evento con cupo que está lleno; si alguien suelta o se agrandan los cupos, entran por orden de llegada y te llega un aviso. Falla si el evento no tiene cupos, si ese día no estás allá o si todavía es solo para los de su grupo. Devuelve tu puesto. El id sale de ver_agenda.',
    tipo: 'cambiar',
    entrada: { evento: EVENTO },
    correr: async (args, ctx) => {
      const evento = idDe(args.evento, 'un evento', 'ver_agenda')
      const puesto = sinError(await ctx.base.rpc('esperar', { evento }))
      return { listo: true, evento, yo: 'en_espera', puesto }
    },
  }),

  herramienta({
    nombre: 'no_ir_a_evento',
    titulo: 'Dejar de ir a un evento',
    descripcion:
      'Te saca de un evento (o de su lista de espera). Si soltaste un cupo, entra el primero de la lista de espera y a esa persona le llega un aviso. En un evento cerrado, para volver tiene que sumarte quien organiza. El id sale de ver_agenda.',
    tipo: 'borrar',
    entrada: { evento: EVENTO },
    correr: async (args, ctx) => {
      const evento = idDe(args.evento, 'un evento', 'ver_agenda')
      sinError(await ctx.base.rpc('no_ir', { evento }))
      return { listo: true, evento, yo: 'no' }
    },
  }),

  herramienta({
    nombre: 'crear_evento',
    titulo: 'Crear un evento',
    descripcion:
      'Crea un evento en el Calendario; tú lo organizas y vas. A los demás les llega un aviso de evento nuevo. Horas como "2027-01-12 18:30" en California (o en Chile, con zona). Modos: para_todos (sin cupo, cada uno confirma), con_cupo (por orden de llegada, con lista de espera; pide cupos de 1 a 14) o cerrado (solo van los que sumas tú). grupo (id de ver_grupos) hace que el evento sea primero solo para los de ese grupo, hasta que lo abras a todos; no va con cerrado. sumar son ids de personas (de ver_personas) a quienes sumar de una vez, y les llega un aviso. contacto (id de ver_contactos) la deja como la reunión con ese contacto, como «Agendar reunión» en la app: por omisión es tipo reunion y con_cupo de 4, y el contacto pasa a «reunion_agendada» si estaba antes y lo creaste o te toca. Devuelve el id del evento.',
    tipo: 'cambiar',
    entrada: {
      titulo: z.string().max(200).describe('Nombre del evento'),
      inicio: z.string().describe('Cuándo empieza: "2027-01-12 18:30"'),
      fin: z.string().describe('Cuándo termina: "2027-01-12 19:30"'),
      zona: ZONA,
      tipo: z.enum(TIPOS).optional().describe('visita, reunion, comida u otro (por omisión, otro)'),
      lugar: z.string().max(200).optional().describe('Nombre del lugar'),
      direccion: z.string().max(300).optional().describe('Dirección, para "Cómo llegar"'),
      modo: z.enum(MODOS).optional().describe('para_todos (por omisión), con_cupo o cerrado'),
      cupos: z.number().int().min(CUPOS.min).max(CUPOS.max).optional().describe('Cuántos lugares, de 1 a 14. Solo con modo con_cupo, donde es obligatorio'),
      grupo: z.string().optional().describe('Id del grupo (de ver_grupos) al que va primero el evento. No va con modo cerrado'),
      notas: z.string().max(2000).optional().describe('Notas del evento'),
      sumar: z.array(PERSONA).max(20).optional().describe('Ids de personas a sumar de una vez (en un evento cerrado, los que van)'),
      contacto: z.string().optional().describe('Id del contacto, si es la reunión con él (sale de ver_contactos)'),
    },
    correr: async (args, ctx) => {
      const zona: Zona = args.zona ?? 'california'
      const yo = await ctx.yo()
      const titulo = args.titulo.trim()
      if (!titulo) throw new Problema('El evento necesita un nombre.')
      const inicio = leerMomento(args.inicio, zona, 'el inicio')
      const fin = leerMomento(args.fin, zona, 'el término')
      if (Date.parse(fin) <= Date.parse(inicio)) throw new Problema('El término tiene que ser después del inicio.')
      // La reunión con un contacto parte, como en la app, como Reunión con cupo para 4 (borradorInicial en CrearBorrador.ts)
      const contacto = args.contacto === undefined ? null : await contactoDe(ctx, args.contacto)
      const modo = args.modo ?? (contacto ? 'con_cupo' : 'para_todos')
      const cupos = args.cupos ?? (contacto && modo === 'con_cupo' ? 4 : undefined)
      if (modo === 'con_cupo' && cupos === undefined) throw new Problema(`Un evento con cupo necesita cupos, de ${CUPOS.min} a ${CUPOS.max}.`)
      if (modo !== 'con_cupo' && args.cupos !== undefined) throw new Problema('Solo un evento con modo con_cupo lleva cupos.')
      if (modo === 'cerrado' && args.grupo !== undefined) throw new Problema('Un evento cerrado no puede ir primero a los de un grupo: ahí van solo los que sumas.')
      const tema = args.grupo === undefined ? null : idDe(args.grupo, 'un grupo', 'ver_grupos')
      // Quien crea el evento ya va: se suma a los demás
      const aSumar = [...new Set(args.sumar ?? [])].filter((id) => id !== yo.id)
      const personas: { id: string; nombre: string }[] = []
      for (const id of aSumar) personas.push(await personaDe(ctx, id))

      const nuevo: TablesInsert<'eventos'> = {
        titulo,
        tipo: args.tipo ?? (contacto ? 'reunion' : 'otro'),
        lugar: limpio(args.lugar) ?? null,
        direccion: limpio(args.direccion) ?? null,
        inicio,
        fin,
        modo,
        cupos: modo === 'con_cupo' ? (cupos ?? null) : null,
        tema,
        notas: limpio(args.notas) ?? null,
        contacto: contacto?.id ?? null,
        organizador: yo.id,
        creado_por: yo.id,
      }
      const creado = sinError(await ctx.base.from('eventos').insert(nuevo).select('*').single())
      // Si el evento ya quedó y no se pudo sumar a alguien, se cuenta en la respuesta: no se vuelve a crear
      const sumados: { id: string; nombre: string }[] = []
      const noSumados: { id: string; nombre: string; motivo: string }[] = []
      for (const persona of personas) {
        try {
          sinError(await ctx.base.rpc('sumar_a_evento', { evento: creado.id, persona: persona.id }))
          sumados.push(persona)
        } catch (e) {
          noSumados.push({ ...persona, motivo: mensajeDeError(e) })
        }
      }
      // El contacto pasa a «Reunión agendada» si venía de antes y quien crea puede cambiarlo. Como en la app, el evento ya
      // quedó: si el contacto no se pudo mover, se cuenta sin fallar (reintentar duplicaría la reunión)
      let delContacto: { id: string; nombre: string; etapa: string; no_se_movio?: string } | undefined
      if (contacto) {
        delContacto = { id: contacto.id, nombre: contacto.nombre, etapa: contacto.etapa }
        if (seAgenda(contacto.etapa, 'reunion_agendada') && puedeCambiar(contacto, yo)) {
          const movido = await ctx.base.from('contactos').update({ etapa: 'reunion_agendada' }).eq('id', contacto.id).select('etapa').single()
          if (movido.error) delContacto.no_se_movio = mensajeDeError(movido.error)
          else delContacto.etapa = movido.data.etapa
        }
      }
      return compacto({
        listo: true,
        evento: { ...fila(creado, zona), organiza: await ctx.quien(yo.id) },
        contacto: delContacto,
        sumados: sumados.length ? sumados : undefined,
        no_sumados: noSumados.length ? noSumados : undefined,
      })
    },
  }),

  herramienta({
    nombre: 'cambiar_evento',
    titulo: 'Cambiar un evento',
    descripcion:
      'Cambia un evento que organizas: nombre, tipo, lugar, dirección, horas, notas, modo (para_todos, con_cupo o cerrado), cupos o el grupo al que va primero. Manda solo lo que cambia; un texto vacío borra lugar, dirección o notas. Si cambias solo el inicio, el término se corre con él (dura lo mismo). Al agrandar los cupos o abrirlo a todos entran los de la lista de espera; al cerrarlo, esa lista se borra y se quita el grupo. A los que van les llega un aviso si cambian el nombre, el lugar, la dirección o las horas. Para abrir un evento que iba primero a un grupo, usa abrir_evento_a_todos. El id sale de ver_agenda.',
    tipo: 'cambiar',
    entrada: {
      evento: EVENTO,
      titulo: z.string().max(200).optional(),
      inicio: z.string().optional().describe('Cuándo empieza: "2027-01-12 18:30"'),
      fin: z.string().optional().describe('Cuándo termina: "2027-01-12 19:30"'),
      zona: ZONA,
      tipo: z.enum(TIPOS).optional(),
      lugar: z.string().max(200).optional(),
      direccion: z.string().max(300).optional(),
      modo: z.enum(MODOS).optional(),
      cupos: z.number().int().min(CUPOS.min).max(CUPOS.max).optional().describe('De 1 a 14. Con modo con_cupo es obligatorio si el evento no tenía cupos'),
      primero_para: z.string().optional().describe('Id de otro grupo (de ver_grupos), mientras el evento sea solo para los de su grupo'),
      notas: z.string().max(2000).optional(),
    },
    correr: async (args, ctx) => {
      const zona: Zona = args.zona ?? 'california'
      const original = await eventoDe(ctx, args.evento)
      if (original.cancelado_en) throw new Problema('Ese evento está cancelado.')
      const campos = [args.titulo, args.inicio, args.fin, args.tipo, args.lugar, args.direccion, args.modo, args.cupos, args.primero_para, args.notas]
      if (campos.every((c) => c === undefined)) throw new Problema('No llegó nada que cambiar.')

      const cambios: TablesUpdate<'eventos'> = {}
      if (args.titulo !== undefined) {
        const titulo = args.titulo.trim()
        if (!titulo) throw new Problema('El evento necesita un nombre.')
        if (titulo !== original.titulo) cambios.titulo = titulo
      }
      if (args.tipo !== undefined && args.tipo !== original.tipo) cambios.tipo = args.tipo
      for (const campo of ['lugar', 'direccion', 'notas'] as const) {
        const nuevo = limpio(args[campo])
        if (nuevo !== undefined && nuevo !== original[campo]) cambios[campo] = nuevo
      }

      // Horas: si solo cambia el inicio, el término se corre con él, como en la app
      let inicio = original.inicio
      let fin = original.fin
      if (args.inicio !== undefined) inicio = leerMomento(args.inicio, zona, 'el inicio')
      if (args.fin !== undefined) fin = leerMomento(args.fin, zona, 'el término')
      else if (args.inicio !== undefined) fin = new Date(Date.parse(inicio) + (Date.parse(original.fin) - Date.parse(original.inicio))).toISOString()
      if (Date.parse(fin) <= Date.parse(inicio)) throw new Problema('El término tiene que ser después del inicio.')
      if (Date.parse(inicio) !== Date.parse(original.inicio)) cambios.inicio = new Date(inicio).toISOString()
      if (Date.parse(fin) !== Date.parse(original.fin)) cambios.fin = new Date(fin).toISOString()

      // Quiénes pueden ir: solo con cupo lleva cupos, y cerrado no lleva grupo
      const modo = args.modo ?? original.modo
      let cupos: number | null = null
      if (modo === 'con_cupo') {
        cupos = args.cupos ?? original.cupos
        if (cupos === null) throw new Problema(`Un evento con cupo necesita cupos, de ${CUPOS.min} a ${CUPOS.max}.`)
      } else if (args.cupos !== undefined) {
        throw new Problema('Solo un evento con modo con_cupo lleva cupos.')
      }
      if (modo !== original.modo) cambios.modo = modo
      if (cupos !== original.cupos) cambios.cupos = cupos

      if (modo === 'cerrado') {
        if (args.primero_para !== undefined) throw new Problema('Un evento cerrado no puede ir primero a los de un grupo: ahí van solo los que suma quien organiza.')
        if (original.tema !== null) cambios.tema = null
      } else if (args.primero_para !== undefined) {
        const tema = idDe(args.primero_para, 'un grupo', 'ver_grupos')
        if (!soloParaTema(original)) throw new Problema('Ese evento ya es para todos o no tiene grupo: el grupo se elige al crearlo, mientras es solo para los de ese grupo.')
        if (tema !== original.tema) cambios.tema = tema
      }

      if (Object.keys(cambios).length === 0) return { listo: true, sin_cambios: true, evento: fila(original, zona) }
      const nuevo = sinError(await ctx.base.from('eventos').update(cambios).eq('id', original.id).select('*').single())
      return { listo: true, evento: fila(nuevo, zona) }
    },
  }),

  herramienta({
    nombre: 'abrir_evento_a_todos',
    titulo: 'Abrir un evento a todos',
    descripcion:
      'Abre a todos un evento que iba primero a los de un grupo (organizado por ti): desde ahí es un evento normal y a los demás les llega el aviso. Se ve en ver_agenda con grupo.solo_para_ese_grupo en true. El id sale de ver_agenda.',
    tipo: 'cambiar',
    entrada: { evento: EVENTO, zona: ZONA },
    correr: async (args, ctx) => {
      const original = await eventoDe(ctx, args.evento)
      if (original.cancelado_en) throw new Problema('Ese evento está cancelado.')
      if (!soloParaTema(original)) throw new Problema('Ese evento ya es para todos.')
      // La base pone su propia hora al abrirlo; la de aquí solo marca que se abre (abrirATodos en la app)
      const nuevo = sinError(await ctx.base.from('eventos').update({ abierto_en: ctx.ahora().toISOString() }).eq('id', original.id).select('*').single())
      return { listo: true, evento: fila(nuevo, args.zona ?? 'california') }
    },
  }),

  herramienta({
    nombre: 'cancelar_evento',
    titulo: 'Cancelar un evento',
    descripcion:
      'Cancela un evento que organizas y que todavía no termina: desaparece del Calendario y a los que iban les llega un aviso. Si salió de un contacto, el contacto vuelve a «Respondió». El id sale de ver_agenda.',
    tipo: 'borrar',
    entrada: { evento: EVENTO },
    correr: async (args, ctx) => {
      const original = await eventoDe(ctx, args.evento)
      if (original.cancelado_en) throw new Problema('Ese evento ya estaba cancelado.')
      if (Date.parse(original.fin) < ctx.ahora().getTime()) throw new Problema('Ese evento ya terminó: no se cancela.')
      sinError(await ctx.base.from('eventos').update({ cancelado_en: ctx.ahora().toISOString() }).eq('id', original.id).select('id').single())
      return { listo: true, cancelado: { id: original.id, titulo: original.titulo } }
    },
  }),

  herramienta({
    nombre: 'sumar_a_evento',
    titulo: 'Sumar a alguien a un evento',
    descripcion:
      'Suma a otra persona a un evento que organizas, aunque sea cerrado o esté lleno; si esperaba en la lista, pasa a ir. A esa persona le llega un aviso («te sumó a…»). El id del evento sale de ver_agenda y el de la persona, de ver_personas.',
    tipo: 'cambiar',
    entrada: { evento: EVENTO, persona: PERSONA },
    correr: async (args, ctx) => {
      const evento = idDe(args.evento, 'un evento', 'ver_agenda')
      const persona = await personaDe(ctx, args.persona)
      // Como en la app: quien ya va no se vuelve a sumar
      const antes = sinError(await ctx.base.from('asistentes').select('estado').eq('evento', evento).eq('persona', persona.id).maybeSingle())
      if (antes?.estado === 'va') return { listo: true, ya_iba: true, persona }
      sinError(await ctx.base.rpc('sumar_a_evento', { evento, persona: persona.id }))
      return { listo: true, evento, persona, estado: 'va' }
    },
  }),

  herramienta({
    nombre: 'sacar_de_evento',
    titulo: 'Sacar a alguien de un evento',
    descripcion:
      'Saca a una persona de un evento que organizas (o de su lista de espera). Si queda un cupo libre, entra el primero de la lista de espera. A quien sacas no le llega aviso. El id del evento sale de ver_agenda y el de la persona, de ver_personas.',
    tipo: 'borrar',
    entrada: { evento: EVENTO, persona: PERSONA },
    correr: async (args, ctx) => {
      const evento = idDe(args.evento, 'un evento', 'ver_agenda')
      const persona = await personaDe(ctx, args.persona)
      sinError(await ctx.base.rpc('sacar_de_evento', { evento, persona: persona.id }))
      return { listo: true, evento, persona }
    },
  }),

  herramienta({
    nombre: 'crear_rato_ocupado',
    titulo: 'Marcar un rato ocupado',
    descripcion:
      'Anota un rato en que no estás libre (algo tuyo, fuera de los eventos). El grupo ve el título, salvo que sea privado: entonces ve «Ocupado». Mientras la persona no toque «Entendido» en el aviso del Calendario de la app, el grupo ve todo lo suyo como «Ocupado». Horas como "2027-01-12 18:30" en California (o en Chile, con zona). Devuelve el id, para cambiarlo con marcar_rato_privado o borrarlo con borrar_rato_ocupado.',
    tipo: 'cambiar',
    entrada: {
      titulo: z.string().max(200).describe('Qué haces en ese rato'),
      inicio: z.string().describe('Cuándo empieza: "2027-01-12 18:30"'),
      fin: z.string().describe('Cuándo termina: "2027-01-12 19:30"'),
      privado: z.boolean().optional().describe('true para que el grupo vea solo «Ocupado» (por omisión, false)'),
      zona: ZONA,
    },
    correr: async (args, ctx) => {
      const zona: Zona = args.zona ?? 'california'
      const titulo = args.titulo.trim()
      if (!titulo) throw new Problema('Cuéntame qué haces en ese rato.')
      const inicio = leerMomento(args.inicio, zona, 'el inicio')
      const fin = leerMomento(args.fin, zona, 'el término')
      if (Date.parse(fin) <= Date.parse(inicio)) throw new Problema('El término tiene que ser después del inicio.')
      const creado = sinError(await ctx.base.from('ocupados').insert({ titulo, inicio, fin, privado: args.privado ?? false }).select('*').single())
      return { listo: true, rato_ocupado: { id: creado.id, titulo: creado.titulo, privado: creado.privado, empieza: enZona(creado.inicio, zona), termina: enZona(creado.fin, zona) } }
    },
  }),

  herramienta({
    nombre: 'marcar_rato_privado',
    titulo: 'Marcar un rato ocupado como privado',
    descripcion:
      'Cambia si uno de tus ratos ocupados es privado: el grupo lo ve como «Ocupado» en vez de con su título. El id sale de ver_agenda (ratos_ocupados) o de crear_rato_ocupado.',
    tipo: 'cambiar',
    entrada: { rato: z.string().describe('Id del rato ocupado'), privado: z.boolean().describe('true para que sea privado, false para que el grupo vea el título') },
    correr: async (args, ctx) => {
      const id = idDe(args.rato, 'un rato ocupado', 'ver_agenda')
      const cambiados = sinError(await ctx.base.from('ocupados').update({ privado: args.privado }).eq('id', id).select('id'))
      if (cambiados.length === 0) throw new Problema('No encontré ese rato ocupado entre los tuyos.')
      return { listo: true, rato: id, privado: args.privado }
    },
  }),

  herramienta({
    nombre: 'borrar_rato_ocupado',
    titulo: 'Borrar un rato ocupado',
    descripcion: 'Borra uno de tus ratos ocupados. El id sale de ver_agenda (ratos_ocupados) o de crear_rato_ocupado.',
    tipo: 'borrar',
    entrada: { rato: z.string().describe('Id del rato ocupado') },
    correr: async (args, ctx) => {
      const id = idDe(args.rato, 'un rato ocupado', 'ver_agenda')
      const borrados = sinError(await ctx.base.from('ocupados').delete().eq('id', id).select('id'))
      if (borrados.length === 0) throw new Problema('No encontré ese rato ocupado entre los tuyos.')
      return { listo: true, rato: id }
    },
  }),

  herramienta({
    nombre: 'escribir_nota_de_reunion',
    titulo: 'Escribir una nota de reunión',
    descripcion:
      'Escribe tu nota de un evento al que fuiste y que ya terminó: qué aprendiste y qué sigue. Hay una nota por persona y evento: si ya escribiste una, la cambia (manda solo lo que cambia; un texto vacío lo borra, pero no pueden quedar los dos vacíos). Los demás que fueron la ven en el evento y, si salió de un contacto, en el contacto. El id sale de ver_agenda.',
    tipo: 'cambiar',
    entrada: {
      evento: EVENTO,
      aprendi: z.string().max(4000).optional().describe('Qué aprendiste'),
      sigue: z.string().max(4000).optional().describe('Qué sigue'),
    },
    correr: async (args, ctx) => {
      if (args.aprendi === undefined && args.sigue === undefined) throw new Problema('Cuéntame qué aprendiste o qué sigue.')
      const evento = await eventoDe(ctx, args.evento)
      const yo = await ctx.yo()
      // Como en la app: la nota se escribe después del evento y solo si fuiste
      if (evento.cancelado_en) throw new Problema('Ese evento está cancelado.')
      if (Date.parse(evento.fin) >= ctx.ahora().getTime()) throw new Problema('Ese evento todavía no termina: la nota se escribe después.')
      const fuiste = sinError(await ctx.base.from('asistentes').select('estado').eq('evento', evento.id).eq('persona', yo.id).maybeSingle())
      if (fuiste?.estado !== 'va') throw new Problema('Solo escribe nota de reunión quien fue al evento.')
      const antes = sinError(await ctx.base.from('notas_reunion').select('*').eq('evento', evento.id).eq('autor', yo.id).maybeSingle())
      const aprendi = args.aprendi === undefined ? (antes?.aprendi ?? null) : args.aprendi.trim() || null
      const sigue = args.sigue === undefined ? (antes?.sigue ?? null) : args.sigue.trim() || null
      if (!aprendi && !sigue) throw new Problema('La nota no puede quedar vacía.')

      const escrita_en = ctx.ahora().toISOString()
      // Primero se cambia la tuya; si no había, se crea (y si justo la creó otro intento, se cambia)
      const cambiar = async () => sinError(await ctx.base.from('notas_reunion').update({ aprendi, sigue, escrita_en }).eq('evento', evento.id).eq('autor', yo.id).select('evento')).length > 0
      if (!(await cambiar())) {
        const creada = await ctx.base.from('notas_reunion').insert({ evento: evento.id, autor: yo.id, aprendi, sigue, escrita_en })
        if (creada.error?.code === '23505') await cambiar()
        else if (creada.error) throw creada.error
      }
      return { listo: true, evento: { id: evento.id, titulo: evento.titulo }, nota: compacto({ aprendi, sigue }) }
    },
  }),
]
