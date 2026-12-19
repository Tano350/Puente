alter table public.google_personal_connections
  add column write_enabled boolean not null default false,
  add column destination text,
  add column sync_until timestamptz not null default '-infinity',
  add column sync_lock uuid,
  add constraint google_personal_destination_requires_consent check (write_enabled or destination is null);

create table public.google_personal_exports (
  persona uuid not null references public.google_personal_connections(persona) on delete cascade,
  calendar text not null,
  event uuid not null,
  google_id text not null default ('puente' || replace(gen_random_uuid()::text, '-', '')),
  revision uuid not null default gen_random_uuid(),
  remove boolean not null default false,
  pending boolean not null default true,
  queued_at timestamptz not null default now(),
  primary key (persona, calendar, event)
);
create index google_personal_exports_pending
  on public.google_personal_exports (persona, calendar, queued_at) where pending;
alter table public.google_personal_exports enable row level security;
revoke all on table public.google_personal_exports from public, anon, authenticated;
grant select, insert, update, delete on table public.google_personal_exports to service_role;

-- Se deja pendiente solo lo que cada persona hace con los eventos que creó y organiza. La cola no guarda títulos,
-- invitados, notas ni contactos: el título y la hora se leen al copiar.
create function public.queue_personal_calendar_export()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  item public.eventos;
  owner_id uuid;
  destination_id text;
  removing boolean;
begin
  owner_id := public.mi_persona();
  if owner_id is null then return null; end if;
  if tg_op = 'DELETE' then item := old; else item := new; end if;
  if item.organizador is distinct from owner_id or item.creado_por is distinct from owner_id
     or item.desde_google or item.google_id is not null then return null; end if;
  if tg_op = 'UPDATE' and row(new.titulo, new.inicio, new.fin, new.cancelado_en)
       is not distinct from row(old.titulo, old.inicio, old.fin, old.cancelado_en) then return null; end if;
  select destination into destination_id from public.google_personal_connections
    where persona = owner_id and write_enabled;
  if destination_id is null then return null; end if;
  removing := tg_op = 'DELETE' or item.cancelado_en is not null;
  if removing then
    update public.google_personal_exports set pending = true, remove = true, revision = gen_random_uuid(), queued_at = now()
    where persona = owner_id and calendar = destination_id and event = item.id;
  elsif tg_op = 'INSERT' or exists (select 1 from public.google_personal_exports where persona = owner_id and calendar = destination_id and event = item.id) then
    insert into public.google_personal_exports (persona, calendar, event)
    values (owner_id, destination_id, item.id)
    on conflict (persona, calendar, event) do update set
      pending = true, remove = false, revision = gen_random_uuid(), queued_at = now();
  end if;
  return null;
end
$$;
revoke all on function public.queue_personal_calendar_export() from public, anon, authenticated;
create trigger queue_personal_calendar_export after insert or update or delete on public.eventos
  for each row execute function public.queue_personal_calendar_export();
