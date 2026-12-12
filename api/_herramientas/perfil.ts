import { z } from 'zod'
import type { Persona } from '../_puente/contexto.ts'
import { diaConSemana, hoyEnCalifornia, leerDia, nombreDe } from '../_puente/formato.ts'
import { herramienta, sinError } from '../_puente/herramienta.ts'
import { Problema } from '../_puente/problema.ts'

// Tu perfil y Grupo: quién es cada uno, cuándo está allá, y cambiar lo propio (perfil, fechas, avisos).
// Como en la app (src/pantallas/perfil/formularios.tsx y TuPerfil.tsx). Nunca salen correos ni fotos.

// Solo hay dos carreras (formularios.tsx): se guardan tal cual, en español
const CARRERAS = ['Ingeniería Comercial', 'Ingeniería Civil'] as const

// Los avisos que cada uno enciende o apaga en Tu perfil (TIPOS_DE_AVISO en formularios.tsx)
const AVISOS = {
  eventos: 'Eventos nuevos a los que te puedes sumar',
  cambios: 'Cambios en tus eventos y cuando te suman a uno',
  espera: 'Saliste de la lista de espera',
  recordatorio: 'Una hora antes de cada evento, con la dirección',
  contacto: 'Te asignaron un contacto',
  pago: 'Alguien marcó que te pagó o que le pagaste',
  tareas: 'Te asignaron una tarea y el día antes de que venza',
} as const
type TipoDeAviso = keyof typeof AVISOS
const TIPOS = Object.keys(AVISOS) as TipoDeAviso[]

function preferencias(avisos: unknown): Record<TipoDeAviso, boolean> {
  const guardadas = avisos && typeof avisos === 'object' && !Array.isArray(avisos) ? (avisos as Record<string, unknown>) : {}
  return Object.fromEntries(TIPOS.map((t) => [t, guardadas[t] !== false])) as Record<TipoDeAviso, boolean>
}

// Cómo está alguien hoy: "llega el …", "allá" o "volvió" (estadia() en src/datos/fechas.ts)
function estadia(p: Persona, hoy: string): string {
  if (!p.llega || !p.vuelve) return 'sin fechas'
  if (hoy < p.llega) return `llega el ${diaConSemana(p.llega)}`
  if (hoy > p.vuelve) return 'volvió'
  return 'allá'
}

// Lo que se ve de alguien en Grupo: nunca el correo ni la foto
function tarjeta(p: Persona, hoy: string) {
  return {
    id: p.id,
    nombre: nombreDe(p),
    carrera: p.carrera,
    emprendimiento: p.emprendimiento,
    emprendimiento_texto: p.emprendimiento_texto,
    objetivos: p.objetivos,
    linkedin: p.linkedin,
    llega: p.llega,
    vuelve: p.vuelve,
    hoy: estadia(p, hoy),
    entro_a_puente: Boolean(p.entro_en),
    administra: p.administra,
  }
}

// Quien mira va primero; después los que entraron, por nombre, y al final los que todavía no entran (como en Grupo)
function enOrden(personas: Persona[], yo: string): Persona[] {
  return [...personas].sort((a, b) => {
    if (a.id === yo || b.id === yo) return a.id === yo ? -1 : 1
    if (Boolean(a.entro_en) !== Boolean(b.entro_en)) return a.entro_en ? -1 : 1
    return nombreDe(a).localeCompare(nombreDe(b), 'es')
  })
}

const texto = (descripcion: string) => z.string().max(2000).describe(descripcion)
const limpio = (t: string | undefined) => (t === undefined ? undefined : t.trim() || null)

export const perfil = [
  herramienta({
    nombre: 'ver_mi_perfil',
    titulo: 'Ver mi perfil',
    descripcion:
      'Tu perfil en Puente: nombre, carrera, emprendimiento, objetivos, LinkedIn, fechas de llegada y vuelta a California, idioma de la app y qué avisos tienes encendidos. Úsala para saber quién eres en Puente (tu id) y qué día es hoy en California.',
    tipo: 'leer',
    entrada: {},
    correr: async (_, ctx) => {
      const yo = await ctx.yo()
      const hoy = hoyEnCalifornia(ctx.ahora())
      return {
        ...tarjeta(yo, hoy),
        idioma: yo.idioma === 'en' ? 'inglés' : 'español',
        avisos: Object.fromEntries(TIPOS.map((t) => [t, { que_avisa: AVISOS[t], encendido: preferencias(yo.avisos)[t] }])),
        hoy_en_california: diaConSemana(hoy),
        nota: yo.administra ? 'En la app administras Puente; desde aquí no se puede administrar.' : undefined,
      }
    },
  }),

  herramienta({
    nombre: 'ver_personas',
    titulo: 'Ver las personas',
    descripcion:
      'Las personas de Puente (los participantes de The Bridge 2027; en la app, la pestaña Grupo): id, nombre, carrera, emprendimiento, objetivos, LinkedIn, cuándo llegan y vuelven de California y si hoy están allá. Tú vas primero. Usa los id de aquí para nombrar personas en las demás herramientas. Los grupos (Casa Palo Alto, Fintech…) salen de ver_grupos.',
    tipo: 'leer',
    entrada: {},
    correr: async (_, ctx) => {
      const [yo, personas] = await Promise.all([ctx.yo(), ctx.personas()])
      const hoy = hoyEnCalifornia(ctx.ahora())
      return { hoy_en_california: diaConSemana(hoy), personas: enOrden(personas, yo.id).map((p) => tarjeta(p, hoy)) }
    },
  }),

  herramienta({
    nombre: 'cambiar_mi_perfil',
    titulo: 'Cambiar mi perfil',
    descripcion:
      'Cambia tu perfil: nombre, carrera, emprendimiento (nombre y de qué se trata), objetivos para el viaje, LinkedIn o el idioma de la app. Manda solo lo que cambia; un texto vacío lo borra. La foto se cambia en la app.',
    tipo: 'cambiar',
    entrada: {
      nombre: z.string().max(120).optional().describe('Nombre y apellido, como se muestra en Puente'),
      carrera: z.enum(CARRERAS).optional(),
      emprendimiento: texto('Nombre del emprendimiento').optional(),
      emprendimiento_texto: texto('De qué se trata el emprendimiento').optional(),
      objetivos: texto('Qué quiere sacar del viaje').optional(),
      linkedin: z.string().max(300).optional().describe('Dirección del perfil de LinkedIn'),
      idioma: z.enum(['es', 'en']).optional().describe('Idioma de la app: es (español) o en (inglés)'),
    },
    correr: async (args, ctx) => {
      const yo = await ctx.yo()
      if (args.nombre !== undefined && !args.nombre.trim()) throw new Problema('El nombre no puede quedar vacío.')
      const cambios = {
        nombre: args.nombre?.trim(),
        carrera: args.carrera,
        emprendimiento: limpio(args.emprendimiento),
        emprendimiento_texto: limpio(args.emprendimiento_texto),
        objetivos: limpio(args.objetivos),
        linkedin: limpio(args.linkedin),
        idioma: args.idioma,
      }
      // Lo que no llegó queda undefined y no viaja (JSON.stringify lo omite): no se toca
      if (Object.values(cambios).every((v) => v === undefined)) throw new Problema('No llegó nada que cambiar.')
      const nueva = sinError(await ctx.base.from('personas').update(cambios).eq('id', yo.id).select('*').single())
      return { listo: true, perfil: tarjeta(nueva, hoyEnCalifornia(ctx.ahora())) }
    },
  }),

  herramienta({
    nombre: 'cambiar_mis_fechas',
    titulo: 'Cambiar mis fechas',
    descripcion: 'Cambia cuándo llegas a California y cuándo vuelves (días AAAA-MM-DD, en California). Los demás lo ven en Grupo.',
    tipo: 'cambiar',
    entrada: {
      llega: z.string().describe('Día en que llegas, AAAA-MM-DD'),
      vuelve: z.string().describe('Día en que vuelves, AAAA-MM-DD'),
    },
    correr: async (args, ctx) => {
      const yo = await ctx.yo()
      const llega = leerDia(args.llega, 'el día de llegada')
      const vuelve = leerDia(args.vuelve, 'el día de vuelta')
      if (vuelve < llega) throw new Problema('La vuelta no puede ser antes de la llegada.')
      const nueva = sinError(await ctx.base.from('personas').update({ llega, vuelve }).eq('id', yo.id).select('*').single())
      return { listo: true, llega: nueva.llega, vuelve: nueva.vuelve }
    },
  }),

  herramienta({
    nombre: 'cambiar_mis_avisos',
    titulo: 'Cambiar mis avisos',
    descripcion: `Enciende o apaga tipos de avisos de Puente (los que llegan al celular). Tipos: ${TIPOS.map((t) => `${t} (${AVISOS[t]})`).join('; ')}. Manda solo los que cambian. Para recibirlos, cada dispositivo los activa en la app.`,
    tipo: 'cambiar',
    entrada: Object.fromEntries(TIPOS.map((t) => [t, z.boolean().optional().describe(AVISOS[t])])) as Record<TipoDeAviso, z.ZodOptional<z.ZodBoolean>>,
    correr: async (args, ctx) => {
      const yo = await ctx.yo()
      const cambios = Object.fromEntries(TIPOS.filter((t) => typeof args[t] === 'boolean').map((t) => [t, args[t] as boolean]))
      if (Object.keys(cambios).length === 0) throw new Problema('No llegó ningún aviso que cambiar.')
      const avisos = { ...preferencias(yo.avisos), ...cambios }
      sinError(await ctx.base.from('personas').update({ avisos }).eq('id', yo.id).select('id').single())
      return { listo: true, avisos }
    },
  }),
]
