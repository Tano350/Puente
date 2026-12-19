import { crearContexto, type Base, type Contexto, type Persona } from './contexto.ts'
import { nombreDe } from './formato.ts'

// Una base de mentira para las pruebas (node --test): anota cada llamada (rpc o tabla, con sus pasos encadenados)
// y responde lo que diga «responder». Así se prueba qué le pide cada herramienta a la base, sin conectarse.
//
//   const { base, llamadas } = baseFalsa((l) => (l.tipo === 'rpc' && l.nombre === 'ir' ? null : []))
//   await herramienta.correr({ evento: 'e1' }, contextoFalso(base))
//   llamadas[0] → { tipo: 'rpc', nombre: 'ir', args: { evento: 'e1' }, pasos: [] }
//
// «responder» devuelve el dato (un arreglo de filas para las tablas) o { error } para simular un rechazo. Si la
// cadena termina en .single() o .maybeSingle(), de un arreglo se toma la primera fila.

export type Llamada = {
  tipo: 'rpc' | 'tabla'
  nombre: string
  args?: unknown
  // [método, argumentos] en orden: [['select', ['*']], ['eq', ['id', 'x']], ['single', []]]
  pasos: [string, unknown[]][]
}

export type Responder = (llamada: Llamada) => unknown

function resolver(llamada: Llamada, responder: Responder): { data: unknown; error: unknown } {
  const r = responder(llamada)
  if (r && typeof r === 'object' && !Array.isArray(r) && 'error' in r && (r as { error: unknown }).error) {
    return { data: null, error: (r as { error: unknown }).error }
  }
  const metodos = llamada.pasos.map(([m]) => m)
  if (metodos.includes('single')) {
    const fila = Array.isArray(r) ? r[0] : r
    if (fila === undefined || fila === null) return { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } }
    return { data: fila, error: null }
  }
  if (metodos.includes('maybeSingle')) return { data: Array.isArray(r) ? (r[0] ?? null) : (r ?? null), error: null }
  return { data: r ?? null, error: null }
}

function cadena(llamada: Llamada, responder: Responder): unknown {
  const proxy: unknown = new Proxy(
    {},
    {
      get(_, prop) {
        if (prop === 'then') {
          return (bien: (v: unknown) => unknown, mal: (e: unknown) => unknown) => Promise.resolve().then(() => resolver(llamada, responder)).then(bien, mal)
        }
        return (...args: unknown[]) => {
          llamada.pasos.push([String(prop), args])
          return proxy
        }
      },
    },
  )
  return proxy
}

export function baseFalsa(responder: Responder = () => []): { base: Base; llamadas: Llamada[] } {
  const llamadas: Llamada[] = []
  const base = {
    rpc(nombre: string, args?: unknown) {
      const llamada: Llamada = { tipo: 'rpc', nombre, args, pasos: [] }
      llamadas.push(llamada)
      return cadena(llamada, responder)
    },
    from(nombre: string) {
      const llamada: Llamada = { tipo: 'tabla', nombre, pasos: [] }
      llamadas.push(llamada)
      return cadena(llamada, responder)
    },
  }
  return { base: base as unknown as Base, llamadas }
}

// Una persona de ejemplo, con todo lo que trae la tabla
export function personaDePrueba(cambios: Partial<Persona> = {}): Persona {
  return {
    id: 'p-yo',
    usuario: 'u-yo',
    correo: 'yo@example.com',
    nombre: 'Josefa Pérez',
    administra: false,
    aviso_agenda_en: null,
    avisos: {},
    bienvenida_en: '2026-11-02T12:00:00Z',
    carrera: 'Ingeniería Civil',
    emprendimiento: null,
    emprendimiento_texto: null,
    entro_en: '2026-11-02T12:00:00Z',
    foto: null,
    foto_google: null,
    idioma: 'es',
    invitada_en: '2026-11-01T12:00:00Z',
    invitada_por: null,
    linkedin: null,
    llega: '2027-01-05',
    vuelve: '2027-02-20',
    objetivos: null,
    sacada_en: null,
    ...cambios,
  }
}

// Un contexto con la base de mentira: «yo» y «personas» salen de las filas de personas que devuelva «responder»
// (o de las que se pasen aquí, si responder no las da). La hora queda fija para que las pruebas no dependan del día.
export function contextoFalso(base: Base, opciones: { yo?: Persona; personas?: Persona[]; ahora?: Date } = {}): Contexto {
  const yo = opciones.yo ?? personaDePrueba()
  const personas = opciones.personas ?? [yo]
  const contexto = crearContexto(yo.usuario ?? 'u-yo', base, () => opciones.ahora ?? new Date('2027-01-12T18:00:00Z'))
  return {
    ...contexto,
    yo: async () => yo,
    personas: async () => personas,
    quien: async (id) => {
      if (!id) return null
      const persona = personas.find((p) => p.id === id)
      return { id, nombre: persona ? nombreDe(persona) : 'Alguien que ya no está en Puente' }
    },
  }
}
