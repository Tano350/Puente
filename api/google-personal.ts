import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { direccionDeLaBase, llavePublica } from './_puente/entorno.ts'

// «Mis calendarios»: cada persona conecta su propio Google Calendar y ve en Puente, solo ella, los calendarios que elige;
// aparte, con otro permiso, se copian a uno suyo los eventos que crea. Aquí está todo lo que habla con Google: el permiso
// se guarda cifrado en google_personal_connections, que solo se lee con la llave de servicio, y los eventos no se guardan.
// Es otra cosa que la sincronización de los calendarios «The Bridge» (supabase/functions/calendario): esos no salen aquí.
// Sin sus llaves en Vercel contesta { configured: false } y la app no lo muestra. Cómo encenderlo: docs/mis-calendarios.md.

const BASE = 'https://www.googleapis.com/calendar/v3'
const SCOPES = ['calendar.calendarlist.readonly', 'calendar.events.readonly'].map((s) => 'https://www.googleapis.com/auth/' + s)
const WRITE = 'https://www.googleapis.com/auth/calendar.events.owned'
const EXPORTS = 'google_personal_exports'
const TABLE = 'google_personal_connections'
type Link = { encrypted_refresh_token: string; visible_calendars: string[]; write_enabled: boolean; destination: string | null }
type State = { persona: string; nonce: string; verifier: string; until: number; write: boolean }
type Tokens = { refresh_token?: string; access_token?: string; scope?: string }
type GoogleCalendar = { id: string; summary?: string; summaryOverride?: string; primary?: boolean; accessRole?: string }
type GoogleEvent = { id: string; summary?: string; start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string }; status?: string; extendedProperties?: { private?: { puentePersonal?: string; puente?: string } } }

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
}
class Failed extends Error {
  readonly reason: string
  readonly status: number
  constructor(reason: string, status: number) { super(reason); this.reason = reason; this.status = status }
}
function settings() {
  const clientId = process.env.GOOGLE_PERSONAL_CLIENT_ID
  const clientSecret = process.env.GOOGLE_PERSONAL_CLIENT_SECRET
  const redirect = process.env.GOOGLE_PERSONAL_REDIRECT_URI
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY
  const key = Buffer.from(process.env.GOOGLE_PERSONAL_ENCRYPTION_KEY ?? '', 'base64')
  return clientId && clientSecret && redirect && serviceRole && key.length === 32 ? { clientId, clientSecret, redirect, serviceRole, key } : null
}
type Settings = NonNullable<ReturnType<typeof settings>>
function seal(value: string, key: Buffer, purpose: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(purpose))
  return Buffer.concat([iv, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url')
}
function unseal(value: string, key: Buffer, purpose: string) {
  const packed = Buffer.from(value, 'base64url')
  const cipher = createDecipheriv('aes-256-gcm', key, packed.subarray(0, 12))
  cipher.setAAD(Buffer.from(purpose))
  cipher.setAuthTag(packed.subarray(-16))
  return Buffer.concat([cipher.update(packed.subarray(12, -16)), cipher.final()]).toString('utf8')
}
async function tokens(s: Settings, params: Record<string, string>): Promise<Tokens> {
  const result = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams({ client_id: s.clientId, client_secret: s.clientSecret, ...params }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!result.ok) {
    const error = await result.json().catch(() => ({})) as { error?: string }
    throw new Failed(error.error === 'invalid_grant' ? 'reconnect' : 'google', 502)
  }
  return result.json() as Promise<Tokens>
}
async function collection<T>(path: string, params: Record<string, string>, token: string): Promise<T[]> {
  let pageToken: string | undefined
  const result: T[] = []
  do {
    const q = new URLSearchParams({ ...params, ...(pageToken ? { pageToken } : {}) })
    const response = await fetch(BASE + path + '?' + q, {
      headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) throw new Failed(response.status === 401 ? 'reconnect' : 'google', 502)
    const page = await response.json() as { items?: T[]; nextPageToken?: string }
    result.push(...(page.items ?? []))
    pageToken = page.nextPageToken
  } while (pageToken)
  return result
}
const calendars = (token: string) => collection<GoogleCalendar>('/users/me/calendarList', {
  showHidden: 'true', fields: 'nextPageToken,items(id,summary,summaryOverride,primary,accessRole)',
}, token)
const instant = (value: unknown): value is string => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value))

const serviceBase = (s: Settings) => createClient(direccionDeLaBase(), s.serviceRole, { auth: { autoRefreshToken: false, persistSession: false } })
type Base = ReturnType<typeof serviceBase>
// Los calendarios del viaje, compartidos con la cuenta de quien administra. Aquí no salen nunca: el grupo ya los ve en
// Puente con la regla de «Privado», y esa cuenta de Google puede leer los de todos, con los títulos privados incluidos.
async function adminCalendars(base: Base): Promise<Set<string>> {
  const { data, error } = await base.from('calendarios').select('google_id')
  if (error) throw new Failed('storage', 503)
  return new Set((data ?? []).map((c) => c.google_id as string))
}
type Job = { event: string; revision: string; google_id: string; remove: boolean }
const googleId = () => 'puente' + randomUUID().replaceAll('-', '')
const marker = (persona: string, event: string) => createHash('sha256').update(persona + ':' + event).digest('hex')

async function exportPending(base: Base, token: string, persona: string, link: Link) {
  const calendar = link.destination
  if (!calendar || !link.write_enabled) return { pending: false }
  if ((await adminCalendars(base)).has(calendar) || !(await calendars(token)).some((item) => item.accessRole === 'owner' && item.id === calendar)) throw new Failed('destination', 409)
  const lock = randomUUID()
  const now = new Date().toISOString()
  const { data: claimed, error: claimError } = await base.from(TABLE).update({ sync_lock: lock, sync_until: new Date(Date.now() + 45_000).toISOString() })
    .eq('persona', persona).eq('destination', calendar).eq('encrypted_refresh_token', link.encrypted_refresh_token).eq('write_enabled', true)
    .lt('sync_until', now).select('persona').maybeSingle()
  if (claimError) throw new Failed('storage', 503)
  if (!claimed) return { pending: true }
  try {
    const { data, error, count } = await base.from(EXPORTS).select('event,revision,google_id,remove', { count: 'exact' })
      .eq('persona', persona).eq('calendar', calendar).eq('pending', true).order('queued_at').limit(5)
    if (error) throw new Failed('storage', 503)
    const root = BASE + '/calendars/' + encodeURIComponent(calendar) + '/events'
    async function call(url: string, method: string, body?: object) {
      return fetch(url, {
        method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(6_000),
      })
    }
    const results = await Promise.allSettled((data as Job[]).map(async (job) => {
      const id = job.google_id
      const identity = marker(persona, job.event)
      const url = root + '/' + id
      const existing = await call(url + '?fields=status,extendedProperties(private)', 'GET')
      let missing = [404, 410].includes(existing.status)
      if (!existing.ok && !missing) throw new Failed('write', 502)
      if (existing.ok) {
        const found = await existing.json() as GoogleEvent
        if (found.status === 'cancelled') missing = true
        else if (found.extendedProperties?.private?.puentePersonal !== identity) throw new Failed('write', 502)
      }
      let nextId = id
      if (job.remove) {
        if (!missing) {
          const removed = await call(url + '?sendUpdates=none', 'DELETE')
          if (!removed.ok && ![404, 410].includes(removed.status)) throw new Failed('write', 502)
        }
        // Google recuerda los ids borrados: si el evento vuelve, necesita otro
        nextId = googleId()
      } else {
        const { data: event, error: readError } = await base.from('eventos').select('titulo,inicio,fin,cancelado_en')
          .eq('id', job.event).eq('organizador', persona).eq('creado_por', persona).eq('desde_google', false).is('google_id', null).maybeSingle()
        if (readError) throw new Failed('storage', 503)
        if (!event || event.cancelado_en) throw new Failed('write', 502)
        const payload = {
          summary: event.titulo, start: { dateTime: event.inicio }, end: { dateTime: event.fin },
          visibility: 'private', extendedProperties: { private: { puentePersonal: identity } },
        }
        const write = missing
          ? await call(root + '?sendUpdates=none', 'POST', { ...payload, id })
          : await call(url + '?sendUpdates=none', 'PATCH', payload)
        if (missing && (write.status === 409 || write.status === 410)) {
          // Si lo borraron en Google, ese id ya no sirve: se reintenta con otro
          const checked = await call(url + '?fields=status,extendedProperties(private)', 'GET')
          if ([404, 410].includes(checked.status) || (checked.ok && (await checked.json() as GoogleEvent).status === 'cancelled')) {
            await base.from(EXPORTS).update({ google_id: googleId() }).eq('persona', persona).eq('calendar', calendar).eq('event', job.event).eq('revision', job.revision)
          }
          throw new Failed('write', 502)
        }
        if (!write.ok) throw new Failed('write', 502)
      }
      const { error: ackError } = await base.from(EXPORTS).update({ pending: false, google_id: nextId })
        .eq('persona', persona).eq('calendar', calendar).eq('event', job.event).eq('revision', job.revision)
      if (ackError) throw new Failed('storage', 503)
    }))
    const failed = results.some((result) => result.status === 'rejected')
    return { pending: failed || (count ?? 0) > results.length, failed }
  } finally {
    await base.from(TABLE).update({ sync_until: '-infinity', sync_lock: null }).eq('persona', persona).eq('sync_lock', lock)
  }
}

function workerAuthorized(signature: string, timestamp: string | null, secret: string) {
  if (!timestamp || !/^\d{10}$/.test(timestamp) || !/^[a-f0-9]{64}$/.test(signature)) return false
  if (Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > 120) return false
  const expected = createHmac('sha256', secret).update(timestamp + '.puente-google-personal-export').digest()
  return timingSafeEqual(Buffer.from(signature, 'hex'), expected)
}

async function scheduledWorker(signature: string, timestamp: string | null) {
  const secret = process.env.GOOGLE_PERSONAL_CRON_SECRET ?? ''
  if (secret.length < 32) return json({ error: 'unavailable' }, 404)
  if (!workerAuthorized(signature, timestamp, secret)) return json({ error: 'session' }, 401)
  const s = settings()
  if (!s) return json({ error: 'unavailable' }, 503)
  const base = serviceBase(s)
  const { data, error } = await base.rpc('take_personal_calendar_background_batch')
  if (error) return json({ error: 'storage' }, 503)
  type Candidate = Link & { persona: string }
  const stats = await Promise.allSettled(((data ?? []) as Candidate[]).map(async (candidate) => {
    const { persona } = candidate
    try {
      const grant = await tokens(s, {
        grant_type: 'refresh_token',
        refresh_token: unseal(candidate.encrypted_refresh_token, s.key, 'refresh-token:' + persona),
      })
      if (!grant.access_token) throw new Failed('reconnect', 502)
      return await exportPending(base, grant.access_token, persona, candidate)
    } catch (error) {
      // Lo pendiente queda; con el permiso vencido o un calendario que ya no sirve, se reintenta en una hora y no cada 5 minutos
      if (error instanceof Failed && ['reconnect', 'destination'].includes(error.reason)) {
        await base.from(TABLE).update({ background_after: new Date(Date.now() + 3_600_000).toISOString() })
          .eq('persona', persona).eq('encrypted_refresh_token', candidate.encrypted_refresh_token)
          .eq('destination', candidate.destination)
      }
      return { pending: true, failed: true }
    }
  }))
  // Solo cuántos: ni cuentas, ni lo que contestó Google, ni llaves, ni eventos
  return json({ examined: stats.length, failed: stats.filter((r) => r.status === 'rejected' || r.value.failed).length })
}

export async function POST(request: Request) {
  try {
    const worker = request.headers.get('X-Puente-Personal-Worker')
    if (worker !== null) return await scheduledWorker(worker, request.headers.get('X-Puente-Personal-Timestamp'))
    const auth = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1]
    if (!auth) return json({ error: 'session' }, 401)
    const userBase = createClient(direccionDeLaBase(), llavePublica(), {
      auth: { autoRefreshToken: false, persistSession: false }, global: { headers: { Authorization: 'Bearer ' + auth } },
    })
    const { data: { user }, error: userError } = await userBase.auth.getUser(auth)
    if (userError || !user) return json({ error: 'session' }, 401)
    const [{ data: person, error: personError }, { data: ia, error: iaError }] = await Promise.all([
      userBase.from('personas').select('id').eq('usuario', user.id).is('sacada_en', null).maybeSingle(),
      // Lo de Google no pasa por Claude ni por ChatGPT: el pase de una IA conectada no sirve aquí
      userBase.rpc('desde_ia'),
    ])
    if (personError || !person || iaError || ia !== false) return json({ error: 'session' }, 403)
    const persona = person.id as string
    const s = settings()
    if (!s) return json({ configured: false, connected: false })
    const body = await request.json().catch(() => null) as Record<string, unknown> | null
    if (!body || typeof body.action !== 'string') return json({ error: 'invalid' }, 400)
    const base = serviceBase(s)
    if (body.action === 'start') {
      if (typeof body.nonce !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.nonce)) return json({ error: 'invalid' }, 400)
      const verifier = randomBytes(48).toString('base64url')
      const write = body.write === true
      const state = seal(JSON.stringify({ persona, nonce: body.nonce, verifier, until: Date.now() + 600_000, write }), s.key, 'oauth-state')
      // Se pide todo junto y sin include_granted_scopes, que sumaría lo que esa cuenta le dio a otras partes de Puente
      const q = new URLSearchParams({
        client_id: s.clientId, redirect_uri: s.redirect, response_type: 'code', access_type: 'offline',
        prompt: 'consent select_account', scope: [...SCOPES, ...(write ? [WRITE] : [])].join(' '), state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
      })
      return json({ url: 'https://accounts.google.com/o/oauth2/v2/auth?' + q })
    }
    if (body.action === 'finish') {
      if (typeof body.state !== 'string' || typeof body.code !== 'string' || typeof body.nonce !== 'string') return json({ error: 'invalid' }, 400)
      let state: State
      try { state = JSON.parse(unseal(body.state, s.key, 'oauth-state')) as State }
      catch { return json({ error: 'invalid' }, 400) }
      if (state.persona !== persona || state.nonce !== body.nonce || state.until < Date.now()) return json({ error: 'invalid' }, 400)
      const grant = await tokens(s, { grant_type: 'authorization_code', redirect_uri: s.redirect, code: body.code, code_verifier: state.verifier })
      if (!grant.refresh_token || !grant.access_token || ![...SCOPES, ...(state.write ? [WRITE] : [])].every((scope) => grant.scope?.split(' ').includes(scope))) return json({ error: 'permission' }, 400)
      const encrypted = seal(grant.refresh_token, s.key, 'refresh-token:' + persona)
      if (state.write) {
        const { data: old, error } = await base.from(TABLE).select('encrypted_refresh_token').eq('persona', persona).maybeSingle()
        if (error || !old) return json({ error: 'storage' }, 503)
        const previous = await tokens(s, { grant_type: 'refresh_token', refresh_token: unseal(old.encrypted_refresh_token, s.key, 'refresh-token:' + persona) })
        if (!previous.access_token) return json({ error: 'reconnect' }, 502)
        const [prev, next] = await Promise.all([calendars(previous.access_token), calendars(grant.access_token)])
        const previousId = prev.find((c) => c.primary)?.id
        if (!previousId || previousId !== next.find((c) => c.primary)?.id) return json({ error: 'account' }, 409)
        const { error: updated } = await base.from(TABLE).update({ encrypted_refresh_token: encrypted, write_enabled: true, background_after: '-infinity' })
          .eq('persona', persona).eq('encrypted_refresh_token', old.encrypted_refresh_token).select('persona').single()
        return updated ? json({ error: 'storage' }, 503) : json({ connected: true })
      }
      // Al conectar de nuevo siguen elegidos los de antes: los que no estén en esta cuenta no se leen y se sacan al elegir
      const { error } = await base.from(TABLE).upsert({
        persona, encrypted_refresh_token: encrypted, write_enabled: false, destination: null,
      })
      if (error) return json({ error: 'storage' }, 503)
      return json({ connected: true })
    }
    if (body.action === 'disconnect') {
      // Se borra aquí y no se revoca en Google: allá se cortan juntos todos los permisos del proyecto, y con la cuenta de
      // quien administra se caería también la sincronización de los calendarios del viaje
      const { error } = await base.from(TABLE).delete().eq('persona', persona).lt('sync_until', new Date().toISOString()).select('persona').single()
      return error ? json({ error: 'storage' }, 503) : json({ connected: false })
    }
    const { data, error } = await base.from(TABLE).select('encrypted_refresh_token,visible_calendars,write_enabled,destination').eq('persona', persona).maybeSingle()
    if (error) return json({ error: 'storage' }, 503)
    const link = data as Link | null
    const profile = { configured: true, connected: Boolean(link), selected: link?.visible_calendars ?? [], writeEnabled: link?.write_enabled ?? false, destination: link?.destination ?? null }
    if (body.action === 'status' || !link) return json(profile)
    const refresh = unseal(link.encrypted_refresh_token, s.key, 'refresh-token:' + persona)
    const { access_token: token } = await tokens(s, { grant_type: 'refresh_token', refresh_token: refresh })
    if (!token) return json({ error: 'reconnect' }, 502)
    if (body.action === 'destination') {
      const destination = body.id
      if (destination !== null && (typeof destination !== 'string' || !link.write_enabled || (await adminCalendars(base)).has(destination)
        || !(await calendars(token)).some((c) => c.id === destination && c.accessRole === 'owner'))) return json({ error: 'destination' }, 400)
      const { error } = await base.from(TABLE).update({ destination, background_after: '-infinity' }).eq('persona', persona)
        .eq('encrypted_refresh_token', link.encrypted_refresh_token).lt('sync_until', new Date().toISOString()).select('persona').single()
      return error ? json({ error: 'storage' }, 503) : json({ ...profile, destination })
    }
    if (body.action === 'sync') return json(await exportPending(base, token, persona, link))
    if (body.action === 'list') {
      const excluded = await adminCalendars(base)
      return json({ ...profile, calendars: (await calendars(token)).filter((c) => !excluded.has(c.id)).map((c) => ({
        id: c.id, title: c.summaryOverride ?? c.summary ?? c.id, primary: c.primary === true, writable: c.accessRole === 'owner',
      })) })
    }
    if (body.action === 'select') {
      if (!Array.isArray(body.ids) || body.ids.length > 30 || !body.ids.every((id: unknown) => typeof id === 'string' && id.length <= 1024)) {
        return json({ error: 'invalid' }, 400)
      }
      const excluded = await adminCalendars(base)
      const allowed = new Set((await calendars(token)).map((c) => c.id).filter((id) => !excluded.has(id)))
      const selected = [...new Set<string>(body.ids)].filter((id) => allowed.has(id))
      // Uno elegido antes puede ya no estar en su Google: ese se saca, sin reclamar
      if (body.ids.some((id) => !allowed.has(id) && !link.visible_calendars.includes(id))) return json({ error: 'invalid' }, 400)
      const { error: updateError } = await base.from(TABLE).update({ visible_calendars: selected })
        .eq('persona', persona).eq('encrypted_refresh_token', link.encrypted_refresh_token).select('persona').single()
      return updateError ? json({ error: 'storage' }, 503) : json({ selected })
    }
    if (body.action === 'events') {
      if (!instant(body.start) || !instant(body.end) || Date.parse(body.start) >= Date.parse(body.end)
        || Date.parse(body.end) - Date.parse(body.start) > 45 * 86_400_000) return json({ error: 'invalid' }, 400)
      const { start, end } = body
      const excluded = await adminCalendars(base)
      const source = new Set((await calendars(token)).map((c) => c.id).filter((id) => !excluded.has(id)))
      const items = await Promise.allSettled(link.visible_calendars.filter((id) => source.has(id)).map(async (calendar) => {
        const events = await collection<GoogleEvent>('/calendars/' + encodeURIComponent(calendar) + '/events', {
          timeMin: start, timeMax: end, singleEvents: 'true', fields: 'nextPageToken,items(id,summary,start,end,status,extendedProperties(private))',
        }, token)
        // Ni las copias de los eventos de Puente ni lo que Puente escribe: eso ya está en la app
        const own = (e: GoogleEvent) => e.extendedProperties?.private?.puentePersonal || e.extendedProperties?.private?.puente
        return events.filter((e) => e.status !== 'cancelled' && !own(e) && (e.start?.dateTime || e.start?.date) && (e.end?.dateTime || e.end?.date)).map((e) => ({
          id: createHash('sha256').update(JSON.stringify([persona, calendar, e.id])).digest('hex'),
          title: e.summary ?? null, start: e.start?.dateTime ?? e.start?.date, end: e.end?.dateTime ?? e.end?.date,
        }))
      }))
      return json({ events: items.flatMap((i) => i.status === 'fulfilled' ? i.value : []), partial: items.some((i) => i.status === 'rejected') })
    }
    return json({ error: 'invalid' }, 400)
  } catch (error) {
    if (error instanceof Failed) return json({ error: error.reason }, error.status)
    return json({ error: 'unavailable' }, 503)
  }
}

// La vuelta de Google. Es a propósito otra que la de entrar a Puente (Supabase).
export function GET(request: Request) {
  const s = settings()
  const callback = new URL(request.url)
  if (!s) return json({ error: 'unavailable' }, 503)
  const landing = new URL('/agenda', s.redirect)
  const result = new URLSearchParams()
  if (callback.searchParams.has('code') && callback.searchParams.has('state')) {
    result.set('google_code', callback.searchParams.get('code')!)
    result.set('google_state', callback.searchParams.get('state')!)
  } else {
    result.set('google_denied', '1')
  }
  landing.hash = result.toString()
  return new Response(null, { status: 303, headers: { Location: landing.href, 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } })
}
