-- Para copiar con la app cerrada. Esta migración no programa nada: eso es opcional (docs/mis-calendarios.md).
alter table public.google_personal_connections
  add column background_after timestamptz not null default '-infinity';

-- Toma hasta cuatro personas con copias pendientes que siguen en Puente y tienen dónde copiar. Dos vueltas a la vez no
-- toman a la misma persona; al escribir en Google hay además un turno por persona (sync_until).
create function public.take_personal_calendar_background_batch()
returns table (persona uuid, encrypted_refresh_token text, visible_calendars text[], write_enabled boolean, destination text)
language sql security definer set search_path = '' as $$
  with candidates as (
    select c.persona from public.google_personal_connections c
    join public.personas p on p.id = c.persona
    where p.sacada_en is null and c.write_enabled and c.destination is not null
      and c.background_after < now() and c.sync_until < now()
      and exists (
        select 1 from public.google_personal_exports e
        where e.persona = c.persona and e.calendar = c.destination and e.pending
      )
    order by c.background_after, c.persona
    limit 4
    for update of c skip locked
  )
  update public.google_personal_connections c set background_after = now() + interval '4 minutes'
  from candidates b where c.persona = b.persona
  returning c.persona, c.encrypted_refresh_token, c.visible_calendars, c.write_enabled, c.destination
$$;
revoke all on function public.take_personal_calendar_background_batch() from public, anon, authenticated;
grant execute on function public.take_personal_calendar_background_batch() to service_role;
