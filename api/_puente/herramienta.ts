import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'
import type { z } from 'zod'
import type { Contexto } from './contexto.ts'
import { Problema } from './problema.ts'

// Una herramienta del MCP: una acción de la app (o una lectura de lo que se ve en ella).
//   leer    no cambia nada
//   cambiar crea o cambia algo; se puede deshacer en la app (o con otra herramienta)
//   borrar  borra, cancela o saca a alguien: Claude y ChatGPT piden confirmación antes
export type Tipo = 'leer' | 'cambiar' | 'borrar'

export type Herramienta<Forma extends z.ZodRawShape = z.ZodRawShape> = {
  // snake_case, en español: «anotar_gasto»
  nombre: string
  // Para la persona: «Anotar un gasto»
  titulo: string
  // Para el modelo: qué hace, cuándo usarla y de dónde salen los id
  descripcion: string
  tipo: Tipo
  entrada: Forma
  // Lo que devuelve va como JSON (o tal cual, si es texto). Para avisar algo a la persona: throw new Problema(…).
  correr: (args: z.infer<z.ZodObject<Forma>>, ctx: Contexto) => Promise<unknown>
}

// Para que TypeScript deduzca los argumentos de cada herramienta desde su entrada
export function herramienta<Forma extends z.ZodRawShape>(h: Herramienta<Forma>): Herramienta {
  return h as unknown as Herramienta
}

export function anotaciones(h: Pick<Herramienta, 'titulo' | 'tipo'>): ToolAnnotations {
  return {
    title: h.titulo,
    readOnlyHint: h.tipo === 'leer',
    destructiveHint: h.tipo === 'borrar',
    idempotentHint: h.tipo === 'leer',
    openWorldHint: false,
  }
}

export async function ejecutar(h: Herramienta, args: unknown, ctx: Contexto): Promise<CallToolResult> {
  try {
    const valor = await h.correr(args as never, ctx)
    return { content: [{ type: 'text', text: typeof valor === 'string' ? valor : JSON.stringify(valor ?? { listo: true }) }] }
  } catch (e) {
    return { isError: true, content: [{ type: 'text', text: mensajeDeError(e) }] }
  }
}

type ErrorDeLaBase = { message: string; code?: string; details?: string | null }

function esErrorDeLaBase(e: unknown): e is ErrorDeLaBase {
  return typeof e === 'object' && e !== null && typeof (e as ErrorDeLaBase).message === 'string' && 'code' in e
}

// Lo que se le cuenta a la persona cuando algo no se pudo. Los errores de las funciones de la base ya vienen escritos
// para ella ("Solo quien lo anotó, quien pagó o quien administra puede cambiar este gasto."); los del motor, no.
export function mensajeDeError(e: unknown): string {
  if (e instanceof Problema) return e.message
  if (esErrorDeLaBase(e)) {
    const { code, message } = e
    if (code === '42501' && /row-level security|permission denied/i.test(message)) return 'No tienes permiso para eso en Puente.'
    if (code === 'PGRST116') return 'Eso no está en Puente, o no lo puedes cambiar.'
    if (code === '23505') return 'Eso ya está en Puente.'
    if (code === '23503') return 'Algo de lo que mencionas ya no está en Puente.'
    if (code === '22P02') return 'Alguno de los id no tiene la forma de un id de Puente.'
    if (code === '23514' && /violates check constraint/i.test(message)) return 'Puente no acepta esos datos así.'
    if (code && /^(P0001|42501|22023|23514|P\d{4})$/.test(code)) return message
    console.error('Error de la base en una herramienta:', code, message)
    return 'Puente no pudo hacerlo. Prueba de nuevo en un rato.'
  }
  console.error('Error en una herramienta:', e)
  return 'Algo falló en Puente. Prueba de nuevo en un rato.'
}

// Para lo que devuelve supabase-js: el dato, o lanza el error para que llegue a mensajeDeError
// (el tipo es el del dato cuando salió bien: con .single() nunca es null; con .maybeSingle() puede serlo)
type Exito<R> = R extends { error: null } ? R : never
export function sinError<R extends { data: unknown; error: unknown }>(resultado: R): Exito<R>['data'] {
  if (resultado.error) throw resultado.error
  return resultado.data as Exito<R>['data']
}
