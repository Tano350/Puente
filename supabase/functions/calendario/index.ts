// Función "calendario": la llama la base cada 10 minutos (pg_cron + pg_net), cuando alguien pide buscar calendarios o
// cuando alguien marca «Privado» algo de su calendario (pedir_vuelta), siempre con la clave en "x-puente-clave"; sin esa
// clave no hace nada. Entra a Google como quien administra, con el permiso guardado en Vault.
// Vuelta completa (cuerpo vacío o {}):
// 1. Anota en public.calendarios los calendarios del viaje que ve quien administra (solo nombres y permisos), y en
//    public.sincronizacion el correo de esa cuenta.
// 2. Solo si la sincronización está encendida: pasa a Google lo marcado «Privado» en Puente (donde puede hacer cambios),
//    escribe en el calendario de cada uno los eventos a los que va (si quien administra puede hacer cambios ahí) y
//    guarda lo que tiene ocupado, con títulos salvo lo privado. Apagada, no lee ni escribe en el de nadie.
// 3. Anota la vuelta en public.sincronizacion y responde cuántas operaciones hizo de cada tipo.
// Vuelta corta ({"solo":"privados","calendario":<google_id>}): solo si está encendida, pasa a Google lo marcado
// «Privado» y vuelve a leer ese calendario para su persona. No toca las copias, ni la lista de calendarios, ni la vuelta.
import postgres from 'npm:postgres@3.4.9'
import { cruzar, cruzarCalendarios, cuentaDe, seEscribe, seLee, ventanaDeCruce, type CalendarioDe, type CalendarioGuardado, type Evento, type Operacion, type Privados, type Va } from './cruce.ts'
import { ErrorGoogle, google, pedirToken, RECONECTAR, type BloqueGoogle, type EventoGoogle, type Google } from './google.ts'

type Sql = ReturnType<typeof postgres>
type Conteo = Record<Operacion['tipo'] | 'errores', number>
type Fallo = (que: string, error: unknown) => void
// Una fila de public.privados_google; pedido: pedido_en como texto, para compararlo sin perder los microsegundos. Vuelve
// como ::text::timestamptz: si fuera a timestamptz directo, postgres.js lo pasaría por Date y quedaría en milisegundos
type Marca = { calendario: string; evento: string; privado: boolean; solo_puente: boolean; pedido: string }

// Falta una variable de entorno; el mensaje solo la nombra
class FaltaConfigurar extends Error {}

Deno.serve(async (pedido) => {
  if (!(await esLaClave(pedido.headers.get('x-puente-clave')))) return Response.json({ error: 'No autorizado.' }, { status: 401 })
  const cuerpo = await leerCuerpo(pedido)
  const corta = cuerpo.solo === 'privados'
  if (corta && (typeof cuerpo.calendario !== 'string' || !cuerpo.calendario)) return Response.json({ error: 'Falta el calendario.' }, { status: 400 })
  try {
    const vuelta = corta ? await vueltaCorta(cuerpo.calendario as string) : await sincronizar()
    console.log('calendario:', JSON.stringify(vuelta))
    if (vuelta.errores > 0) return Response.json({ error: 'Algunas operaciones fallaron.', ...vuelta }, { status: 500 })
    return Response.json(vuelta)
  } catch (error) {
    console.error('calendario:', error instanceof Error ? error.message : error)
    const corto = error instanceof ErrorGoogle || error instanceof FaltaConfigurar ? error.message : 'Falló la sincronización.'
    return Response.json({ error: corto }, { status: 500 })
  }
})

// El cuerpo del pedido; vacío o ilegible cuenta como {} (la vuelta completa)
async function leerCuerpo(pedido: Request): Promise<Record<string, unknown>> {
  try {
    const datos = JSON.parse((await pedido.text()) || '{}')
    return datos && typeof datos === 'object' && !Array.isArray(datos) ? datos : {}
  } catch {
    return {}
  }
}

function conectar(): Sql {
  // La base con todos los permisos, por la dirección que Supabase le da a cada función
  return postgres(variable('SUPABASE_DB_URL'), { prepare: false, max: 1 })
}

// Sin el permiso de Google no se escribe nada, ni siquiera el estado
async function entrar(sql: Sql): Promise<Google> {
  const cliente = { client_id: variable('GOOGLE_CLIENT_ID'), client_secret: variable('GOOGLE_CLIENT_SECRET') }
  const [guardado] = await sql<{ decrypted_secret: string | null }[]>`select decrypted_secret from vault.decrypted_secrets where name = 'google_acceso'`
  if (!guardado?.decrypted_secret) throw new ErrorGoogle(401, RECONECTAR)
  return google(await pedirToken({ ...cliente, refresh_token: guardado.decrypted_secret }))
}

function contar() {
  const conteo: Conteo = { crear: 0, actualizar: 0, borrar: 0, ocupados: 0, errores: 0 }
  const fallo: Fallo = (que, error) => {
    conteo.errores++
    console.error(`calendario: ${que}:`, error instanceof Error ? error.message : error)
  }
  return { conteo, fallo }
}

async function estaActiva(sql: Sql): Promise<boolean> {
  const [estado] = await sql<{ activa: boolean }[]>`select activa from public.sincronizacion`
  return estado?.activa === true
}

async function sincronizar() {
  const sql = conectar()
  try {
    const g = await entrar(sql)
    const { conteo, fallo } = contar()
    // 1. Los calendarios del viaje que ve quien administra; si la lista no se puede leer, la tabla queda como estaba
    let calendarios = 0
    let cuenta: string | null = null
    try {
      const anotados = await anotarCalendarios(sql, g)
      calendarios = anotados.vistos
      cuenta = anotados.cuenta
    } catch (error) {
      fallo('calendarios del viaje', error)
    }
    // 2. Solo con la sincronización encendida se leen y se escriben los calendarios de cada uno
    const activa = await estaActiva(sql)
    if (activa) await sincronizarEventos(sql, g, conteo, fallo)
    // 3. La vuelta queda anotada, con la cuenta conectada (si no se pudo ver, queda la de antes)
    await sql`update public.sincronizacion set ultima_vez = now(), errores = ${conteo.errores}, cuenta = coalesce(${cuenta}, cuenta)`
    return { calendarios, activa, ...conteo }
  } finally {
    await sql.end()
  }
}

// La vuelta corta: lo marcado «Privado» y releer un calendario. Apagada, no hace nada (ni entra a Google).
async function vueltaCorta(calendario: string) {
  const sql = conectar()
  try {
    if (!(await estaActiva(sql))) return { solo: 'privados', activa: false, ocupados: 0, errores: 0 }
    const g = await entrar(sql)
    const { conteo, fallo } = contar()
    await sincronizarEventos(sql, g, conteo, fallo, calendario)
    return { solo: 'privados', activa: true, ocupados: conteo.ocupados, errores: conteo.errores }
  } finally {
    await sql.end()
  }
}

// Anota los calendarios del viaje en public.calendarios; devuelve cuántos se vieron y el correo de la cuenta
async function anotarCalendarios(sql: Sql, g: Google): Promise<{ vistos: number; cuenta: string | null }> {
  const guardados = await sql<CalendarioGuardado[]>`select google_id, nombre, permiso, persona from public.calendarios`
  const lista = await g.calendarios()
  const { vistos, nuevos, cambiados, borrados } = cruzarCalendarios(lista, guardados)
  await sql.begin(async (tx) => {
    if (nuevos.length > 0) await tx`insert into public.calendarios ${tx(nuevos)} on conflict (google_id) do nothing`
    for (const c of cambiados) await tx`update public.calendarios set nombre = ${c.nombre}, permiso = ${c.permiso} where google_id = ${c.google_id}`
    if (vistos.length > 0) await tx`update public.calendarios set visto_en = now() where google_id in ${tx(vistos.map((c) => c.google_id))}`
    // Solo los que siguen sin dueño: si alguien acaba de asignar uno, se queda
    if (borrados.length > 0) await tx`delete from public.calendarios where persona is null and google_id in ${tx(borrados)}`
  })
  return { vistos: vistos.length, cuenta: cuentaDe(lista) }
}

// Lo marcado «Privado» en Puente, antes de leer los eventos. Los pedidos (solo_puente = false) se pasan a Google donde
// Puente puede hacer cambios y se borran; donde no puede, lo privado queda como marca de Puente y lo visible se borra.
// Si Google falla por otra cosa, el pedido queda para la próxima vuelta. Las marcas solo de Puente no se tocan.
// Devuelve lo que esta vuelta trata como privado: todas las marcas privadas leídas, también las que recién se pasaron a
// Google (y se borraron), aunque la lista de Google todavía no lo refleje.
async function procesarMarcas(sql: Sql, g: Google, fallo: Fallo): Promise<Privados> {
  const [marcas, permisos] = await Promise.all([
    sql<Marca[]>`select calendario, evento, privado, solo_puente, pedido_en::text as pedido from public.privados_google`,
    sql<{ google_id: string; permiso: string }[]>`select google_id, permiso from public.calendarios`,
  ])
  const permiso = new Map(permisos.map((c) => [c.google_id, c.permiso]))
  const privados: Privados = new Map()
  for (const m of marcas) {
    if (!m.privado) continue
    if (!privados.has(m.calendario)) privados.set(m.calendario, new Set())
    privados.get(m.calendario)?.add(m.evento)
  }
  for (const m of marcas) {
    if (m.solo_puente) continue
    let queda: 'borrar' | 'soloPuente'
    if (seEscribe(permiso.get(m.calendario) ?? '')) {
      try {
        // m.evento ya es el de la serie si se repite: vale para todas las veces
        const { serie } = await g.visibilidad(m.calendario, m.evento, m.privado)
        // Una serie privada sigue marcada en Puente: las veces que se cambiaron aparte en Google pueden no tomar el cambio
        queda = m.privado && serie ? 'soloPuente' : 'borrar'
      } catch (error) {
        const estado = error instanceof ErrorGoogle ? error.estado : 0
        if (estado === 403) queda = m.privado ? 'soloPuente' : 'borrar'
        else if (estado === 404 || estado === 410) queda = 'borrar'
        else {
          fallo(`privado en ${m.calendario}`, error)
          continue
        }
      }
    } else {
      // Solo para ver, solo libre u ocupado, o ya no está
      queda = m.privado ? 'soloPuente' : 'borrar'
    }
    // Solo si nadie volvió a marcarlo mientras tanto
    try {
      if (queda === 'borrar') {
        await sql`delete from public.privados_google
                   where calendario = ${m.calendario} and evento = ${m.evento} and privado = ${m.privado} and pedido_en = ${m.pedido}::text::timestamptz`
      } else {
        await sql`update public.privados_google set solo_puente = true
                   where calendario = ${m.calendario} and evento = ${m.evento} and privado = ${m.privado} and pedido_en = ${m.pedido}::text::timestamptz`
      }
    } catch (error) {
      fallo(`marca de ${m.calendario}`, error)
    }
  }
  return privados
}

// Copias de los eventos en el calendario de cada uno y sus ratos ocupados, para los calendarios asignados. Con
// soloCalendario (la vuelta corta), solo los ratos ocupados de ese calendario.
async function sincronizarEventos(sql: Sql, g: Google, conteo: Conteo, fallo: Fallo, soloCalendario?: string): Promise<void> {
  const privados = await procesarMarcas(sql, g, fallo)
  const puente = await leerPuente(sql)
  const { eventos, van } = puente
  let { calendarios, ocupados } = puente
  if (soloCalendario !== undefined) {
    calendarios = calendarios.filter((c) => c.google_id === soloCalendario)
    const personas = new Set(calendarios.map((c) => c.persona))
    ocupados = ocupados.filter((o) => personas.has(o.persona))
  }
  // La ventana cubre también las estadías de quienes siguen en Puente y todos los eventos, sean de la fecha que sean
  const [estadias] = await sql<{ llega: string | null; vuelve: string | null }[]>`
    select to_char(min(llega), 'YYYY-MM-DD') as llega, to_char(max(vuelve), 'YYYY-MM-DD') as vuelve
      from public.personas where sacada_en is null`
  const ventana = ventanaDeCruce(estadias?.llega, estadias?.vuelve, eventos)
  // Cada calendario se lee por separado: si uno no se puede leer, ese queda como estaba y los demás siguen.
  // Los de "solo libre u ocupado" se preguntan a freeBusy; si Google no deja (403), se saltan sin contarlo como error.
  const listas = new Map<string, EventoGoogle[]>()
  const bloques = new Map<string, BloqueGoogle[]>()
  await Promise.all(
    calendarios.map(async ({ google_id, permiso }) => {
      try {
        if (seLee(permiso)) listas.set(google_id, await g.listar(google_id, ventana.desde, ventana.hasta))
        else bloques.set(google_id, await g.ocupado(google_id, ventana.desde, ventana.hasta))
      } catch (error) {
        if (!seLee(permiso) && error instanceof ErrorGoogle && error.estado === 403) bloques.set(google_id, [])
        else fallo(`leer ${google_id}`, error)
      }
    }),
  )
  const calendarioDe = new Map(calendarios.map((c) => [c.persona, c.google_id]))
  // De a una: si una falla (por ejemplo, alguien no dio permiso para cambiar eventos), las demás siguen
  for (const op of cruzar({ eventos, van, calendarios, ocupados, listas, bloques, privados, soloOcupados: soloCalendario !== undefined, ventana })) {
    try {
      await aplicar(op, sql, g, calendarioDe)
      conteo[op.tipo]++
    } catch (error) {
      fallo(op.tipo === 'ocupados' ? `ocupados de ${op.persona}` : `${op.tipo} en ${op.calendario}`, error)
    }
  }
}

async function leerPuente(sql: Sql) {
  const [eventos, van, calendarios, ocupados] = await Promise.all([
    sql<(Omit<Evento, 'inicio' | 'fin'> & { inicio: Date; fin: Date })[]>`
      select id, titulo, lugar, direccion, notas, inicio, fin from public.eventos where cancelado_en is null`,
    // Solo los que van (no la lista de espera) y siguen en Puente
    sql<Va[]>`
      select a.evento, a.persona from public.asistentes a join public.personas p on p.id = a.persona
       where a.estado = 'va' and p.sacada_en is null`,
    sql<CalendarioDe[]>`select persona, google_id, permiso from public.calendarios where persona is not null`,
    sql<{ persona: string; inicio: Date; fin: Date; evento: string | null; serie: string | null; titulo: string | null; privado_en_google: boolean }[]>`
      select persona, inicio, fin, evento, serie, titulo, privado_en_google from public.ocupados_google`,
  ])
  return {
    eventos: eventos.map((e) => ({ ...e, inicio: e.inicio.toISOString(), fin: e.fin.toISOString() })),
    van,
    calendarios,
    ocupados: ocupados.map((o) => ({ ...o, inicio: o.inicio.toISOString(), fin: o.fin.toISOString() })),
  }
}

async function aplicar(op: Operacion, sql: Sql, g: Google, calendarioDe: Map<string, string>): Promise<void> {
  switch (op.tipo) {
    case 'crear':
      return g.crear(op.calendario, op.cuerpo)
    case 'actualizar':
      return g.guardar(op.calendario, op.googleId, op.cuerpo)
    case 'borrar':
      return g.borrar(op.calendario, op.googleId)
    case 'ocupados': {
      const calendario = calendarioDe.get(op.persona)
      // Sin calendario no hay marcas que mirar: por las dudas, sin títulos
      const ratos = calendario === undefined ? op.ratos.map((r) => ({ ...r, titulo: null })) : op.ratos
      await sql.begin(async (tx) => {
        await tx`delete from public.ocupados_google where persona = ${op.persona}`
        // El título nunca se guarda si es privado en Google o si está marcado «Privado» en Puente, aunque la marca haya
        // llegado mientras corría esta vuelta. Los ratos van con tx.json: postgres.js pasa a JSON lo que va a jsonb, y un
        // texto ya pasado a JSON llegaría como un texto suelto
        if (ratos.length > 0) await tx`
          insert into public.ocupados_google (persona, inicio, fin, evento, serie, titulo, privado_en_google)
          select ${op.persona}::uuid, r.inicio, r.fin, r.evento, r.serie,
                 case when r.privado_en_google or exists (
                   select 1 from public.privados_google m
                    where m.calendario = ${calendario ?? null} and m.privado and m.evento = coalesce(r.serie, r.evento)
                 ) then null else r.titulo end,
                 r.privado_en_google
            from jsonb_to_recordset(${tx.json(ratos)}::jsonb)
              as r(inicio timestamptz, fin timestamptz, evento text, serie text, titulo text, privado_en_google boolean)`
      })
      return
    }
  }
}

function variable(nombre: string): string {
  const valor = Deno.env.get(nombre)
  if (!valor) throw new FaltaConfigurar(`Falta ${nombre}.`)
  return valor
}

// Compara huellas de la clave, para no dejar ver por el tiempo cuánto se acertó
async function esLaClave(recibida: string | null): Promise<boolean> {
  const clave = Deno.env.get('CALENDARIO_CLAVE')
  if (!clave) console.error('calendario: falta CALENDARIO_CLAVE')
  if (!clave || !recibida) return false
  const [a, b] = await Promise.all([clave, recibida].map(async (t) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))))
  return a.reduce((distinto, byte, i) => distinto | (byte ^ b[i]), 0) === 0
}
