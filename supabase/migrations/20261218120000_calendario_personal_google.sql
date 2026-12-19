-- «Mis calendarios»: el permiso de Google de cada persona, cifrado. Es aparte de los calendarios del viaje, y solo lo
-- lee y escribe el servidor (api/google-personal.ts) con la llave de servicio.
create table public.google_personal_connections (
  persona uuid primary key references public.personas(id) on delete cascade,
  encrypted_refresh_token text not null,
  visible_calendars text[] not null default '{}',
  check (cardinality(visible_calendars) <= 30)
);
alter table public.google_personal_connections enable row level security;
revoke all on table public.google_personal_connections from public, anon, authenticated;
grant select, insert, update, delete on table public.google_personal_connections to service_role;
-- Lo otro que lee el servidor: qué calendarios son del viaje, para no mostrarlos aquí, y el título y la hora al copiar
grant select on table public.calendarios, public.eventos to service_role;
