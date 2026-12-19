-- La agenda de cada uno: el grupo ve lo que cada uno tiene en su calendario «The Bridge» de Google y sus ratos
-- ocupados, salvo lo marcado «Privado», que se ve como «Ocupado». De lo privado en Google, Puente no guarda el título.
-- Resguardo: hasta que cada uno toca «Entendido» en el aviso de la Agenda, los demás ven todo lo suyo como «Ocupado».
-- Cada uno elige su calendario en Tu perfil, entre los que no tienen dueño; quien administra lo puede corregir.
-- Claude y ChatGPT no reciben nada de Google Calendar (como dice la política de privacidad): de esto, solo los ratos.
-- Nadie lee directo lo de otro: las tablas siguen cerradas y lo de los demás sale solo de agendas(), con el título
-- tapado cuando corresponde.

-- ---------- Ratos ocupados: privados o no ----------
-- Los de antes se marcaron cuando «solo los veías tú»: quedan privados. En la base parte en sí, por si llega uno desde
-- una app sin actualizar; la app y Claude siempre mandan el valor (en la pantalla parte en no). Cada uno lo cambia en
-- los suyos con las políticas de siempre.
alter table public.ocupados add column privado boolean not null default true;

-- ---------- Lo leído de Google: título e id ----------
-- titulo: solo si no es privado, ni en Google ni en Puente; si lo es, queda null y nunca se guarda.
-- evento: el id del evento en Google (cada repetición tiene el suyo). serie: el del evento que se repite, si es una
-- repetición. Sin evento: un bloque de un calendario de «solo disponible/ocupado», sin nada más.
-- privado_en_google: Google lo tiene como privado o no deja ver sus detalles. Lo que escriba una función vieja (sin
-- estas columnas) queda como privado y sin título: se ve «Ocupado».
alter table public.ocupados_google
  add column evento text,
  add column serie text,
  add column titulo text,
  add column privado_en_google boolean not null default true;

-- ---------- Lo que cada uno marca «Privado» en Puente ----------
-- En un calendario con «Hacer cambios en eventos» es un pedido: la función lo marca así en Google (sin mandar correos)
-- y lo borra. En uno de solo lectura, o si Google no deja cambiarlo, queda como marca de Puente (solo_puente) y la
-- función no guarda ese título. evento: el de la serie si se repite (vale para todas las veces) o el del evento.
-- Sin clave foránea a calendarios: si un calendario deja de aparecer y vuelve, lo marcado sigue marcado.
create table public.privados_google (
  calendario text not null,
  evento text not null,
  privado boolean not null,
  solo_puente boolean not null default false,
  pedido_en timestamptz not null default now(),
  primary key (calendario, evento)
);

-- Sin políticas: solo las funciones de la base y la función "calendario" lo leen
alter table public.privados_google enable row level security;
revoke all on public.privados_google from anon, authenticated;

-- ---------- El aviso de una vez ----------
-- Cuándo tocó «Entendido» en «Ahora el grupo ve tu agenda». Mientras sea null, los demás ven lo suyo como «Ocupado».
alter table public.personas add column aviso_agenda_en timestamptz;
grant update (aviso_agenda_en) on public.personas to authenticated;

-- ---------- Con qué cuenta se comparte y la última búsqueda ----------
-- cuenta: el correo de Google de quien administra (lo anota la función), para el paso «Comparte tu calendario».
-- buscada_en: la última vez que alguien pidió una vuelta completa (a lo más una por minuto).
alter table public.sincronizacion
  add column cuenta text,
  add column buscada_en timestamptz;

-- ¿Viene de Claude o ChatGPT? Sus pases traen client_id (ver 20261214000000_ia_sin_administrar.sql)
create function public.desde_ia()
returns boolean
language sql
stable
set search_path = ''
as $$
  select (select auth.jwt() ->> 'client_id') is not null
$$;

-- Pide una vuelta a la función "calendario". Corta: solo lo marcado «Privado» y releer ese calendario, una vez por
-- transacción. Completa: como la del reloj, a lo más una por minuto, la pida quien la pida. Sin los secretos del reloj
-- (calendario_url y calendario_clave en Vault), no hace nada.
create function public.pedir_vuelta(corta boolean, calendario text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  direccion text;
  clave text;
  cuerpo jsonb;
begin
  select s.decrypted_secret into direccion from vault.decrypted_secrets s where s.name = 'calendario_url';
  select s.decrypted_secret into clave from vault.decrypted_secrets s where s.name = 'calendario_clave';
  if direccion is null or clave is null then return; end if;
  if pedir_vuelta.corta then
    if coalesce(current_setting('puente.vuelta_corta', true), '') = 'si' then return; end if;
    perform set_config('puente.vuelta_corta', 'si', true);
    cuerpo := jsonb_build_object('solo', 'privados', 'calendario', pedir_vuelta.calendario);
  else
    update public.sincronizacion s set buscada_en = now()
     where s.unica and (s.buscada_en is null or s.buscada_en < now() - interval '1 minute');
    if not found then return; end if;
    cuerpo := '{}'::jsonb;
  end if;
  perform net.http_post(
    url := direccion,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-puente-clave', clave),
    body := cuerpo,
    timeout_milliseconds := 120000
  );
end;
$$;

-- ---------- Tu calendario ----------
-- Para Tu perfil y la Agenda: cuál es el tuyo, qué permiso le diste a la cuenta de Puente, si sigue apareciendo en la
-- última lista, si la sincronización está encendida y con qué cuenta se comparte. Sin calendario, una fila con lo demás.
create function public.mi_calendario()
returns table (google_id text, nombre text, permiso text, encontrado boolean, activa boolean, cuenta text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  yo uuid := public.mi_persona();
begin
  if yo is null or public.desde_ia() then
    raise exception 'Tu calendario se ve en la app de Puente.' using errcode = '42501';
  end if;
  return query
    select c.google_id, c.nombre, c.permiso,
           c.visto_en >= (select max(x.visto_en) from public.calendarios x),
           s.activa, s.cuenta
      from public.sincronizacion s
      left join public.calendarios c on c.persona = yo;
end;
$$;

-- Los calendarios del viaje sin dueño que aparecen en la última lista, para elegir el tuyo (solo los nombres)
create function public.calendarios_libres()
returns table (google_id text, nombre text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.mi_persona() is null or public.desde_ia() then
    raise exception 'Tu calendario se elige en la app de Puente.' using errcode = '42501';
  end if;
  return query
    select c.google_id, c.nombre from public.calendarios c
     where c.persona is null and c.visto_en >= (select max(x.visto_en) from public.calendarios x)
     order by c.nombre;
end;
$$;

-- Elige tu calendario entre los que no tienen dueño (o deja el que ya es tuyo). El que tenías queda sin dueño, lo
-- leído de tu calendario se borra y se pide una vuelta para leer el nuevo.
create function public.elegir_mi_calendario(google_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo uuid := public.mi_persona();
  dueno uuid;
begin
  if yo is null or public.desde_ia() then
    raise exception 'Tu calendario se elige en la app de Puente.' using errcode = '42501';
  end if;
  -- Bloquea la fila: si dos lo eligen a la vez, uno se lo queda y al otro le dice que ya tiene dueño
  select c.persona into dueno from public.calendarios c where c.google_id = elegir_mi_calendario.google_id for update;
  if not found then
    raise exception 'Ese calendario ya no está en la lista.' using errcode = 'P0002';
  end if;
  if dueno = yo then return; end if;
  if dueno is not null then
    raise exception 'Ese calendario ya es de otra persona.' using errcode = '42501';
  end if;
  update public.calendarios c set persona = null where c.persona = yo;
  update public.calendarios c set persona = yo where c.google_id = elegir_mi_calendario.google_id;
  delete from public.ocupados_google g where g.persona = yo;
  perform public.pedir_vuelta(false);
end;
$$;

-- Quien administra asigna como antes. Además, lo leído de ese calendario (y del que tenía la persona) se borra: es de
-- otra persona o se vuelve a leer en la próxima vuelta, que se pide al tiro.
create or replace function public.asignar_calendario(google_id text, persona uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  antes uuid;
begin
  if not public.administro() then
    raise exception 'Solo quien administra Puente asigna los calendarios.' using errcode = '42501';
  end if;
  select c.persona into antes from public.calendarios c where c.google_id = asignar_calendario.google_id for update;
  if not found then
    raise exception 'Ese calendario ya no está en la lista.' using errcode = 'P0002';
  end if;
  delete from public.ocupados_google g where g.persona = antes or g.persona = asignar_calendario.persona;
  if asignar_calendario.persona is not null then
    update public.calendarios c set persona = null
     where c.persona = asignar_calendario.persona and c.google_id <> asignar_calendario.google_id;
  end if;
  update public.calendarios c set persona = asignar_calendario.persona where c.google_id = asignar_calendario.google_id;
  perform public.pedir_vuelta(false);
end;
$$;

-- Buscar calendarios: quien administra, siempre (con error si el reloj no está encendido, como antes); los demás, desde
-- la pantalla de su calendario, a lo más una vez por minuto entre todos.
create or replace function public.buscar_calendarios()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  direccion text;
  clave text;
begin
  if public.administro() then
    select s.decrypted_secret into direccion from vault.decrypted_secrets s where s.name = 'calendario_url';
    select s.decrypted_secret into clave from vault.decrypted_secrets s where s.name = 'calendario_clave';
    if direccion is null or clave is null then
      raise exception 'El reloj del calendario todavía no está encendido.' using errcode = '55000';
    end if;
    update public.sincronizacion s set buscada_en = now() where s.unica;
    perform net.http_post(
      url := direccion,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-puente-clave', clave),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
    return;
  end if;
  if public.mi_persona() is null or public.desde_ia() then
    raise exception 'Los calendarios se buscan desde la app de Puente.' using errcode = '42501';
  end if;
  perform public.pedir_vuelta(false);
end;
$$;

-- ---------- Lo de cada uno ----------
-- Para la vista «Personas» y tu agenda: lo de su calendario de Google y sus ratos ocupados en un rango (los eventos de
-- Puente ya se ven en la Agenda). De los demás: el título solo si no es privado y ya tocaron «Entendido»; si no, null
-- («Ocupado»). Nunca los ids, ni si algo es privado. Lo tuyo viene completo: el id, si es privado y si lo puedes
-- cambiar desde Puente. Solo de quienes siguen en Puente. A Claude y ChatGPT no les llega nada de Google Calendar.
create function public.agendas(desde timestamptz, hasta timestamptz)
returns table (persona uuid, origen text, id text, inicio timestamptz, fin timestamptz, titulo text, privado boolean, cambiable boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  yo uuid := public.mi_persona();
  ia boolean := public.desde_ia();
begin
  if yo is null then
    raise exception 'Solo para quienes están en Puente.' using errcode = '42501';
  end if;
  if agendas.desde is null or agendas.hasta is null or agendas.hasta <= agendas.desde then
    raise exception 'El rango tiene que terminar después de empezar.' using errcode = '22023';
  end if;
  if agendas.hasta - agendas.desde > interval '45 days' then
    raise exception 'Mira como mucho 45 días de una vez.' using errcode = '22023';
  end if;
  return query
    with gente as (
      select p.id, p.aviso_agenda_en is not null as abierta from public.personas p where p.sacada_en is null
    ),
    google as (
      select g.persona, g.evento, g.inicio, g.fin, g.titulo, g.privado_en_google, c.permiso,
             -- Lo pedido en Puente manda (todavía no llega a Google, o queda solo en Puente); si no, lo que dice Google
             coalesce(m.privado, g.privado_en_google) as es_privado
        from public.ocupados_google g
        join public.calendarios c on c.persona = g.persona
        left join public.privados_google m on m.calendario = c.google_id and m.evento = coalesce(g.serie, g.evento)
       where not ia and g.inicio < agendas.hasta and g.fin > agendas.desde
    )
    select x.persona, 'google'::text,
           case when x.persona = yo then x.evento end,
           x.inicio, x.fin,
           case when x.es_privado then null when x.persona <> yo and not gente.abierta then null else x.titulo end,
           x.persona = yo and x.es_privado,
           -- Se cambia desde Puente si Puente puede hacer cambios en ese calendario, o si en Google no es privado
           -- (entonces basta la marca de Puente). Lo privado en un calendario de solo lectura se cambia en Google.
           x.persona = yo and x.evento is not null and (x.permiso in ('owner', 'writer') or not x.privado_en_google)
      from google x
      join gente on gente.id = x.persona
    union all
    select o.persona, 'rato'::text,
           case when o.persona = yo then o.id::text end,
           o.inicio, o.fin,
           case when o.persona = yo then o.titulo when o.privado or not gente.abierta then null else o.titulo end,
           o.persona = yo and o.privado,
           o.persona = yo
      from public.ocupados o
      join gente on gente.id = o.persona
     where o.inicio < agendas.hasta and o.fin > agendas.desde
    order by 1, 4, 5;
end;
$$;

-- Marca «Privado» (o no) algo de tu calendario de Google. Desde ya, Puente no guarda ese título; con «Hacer cambios en
-- eventos», la función lo cambia también en Google en unos segundos. En lo que se repite, vale para toda la serie.
create function public.marcar_privado_google(evento text, privado boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo uuid := public.mi_persona();
  mi_cal text;
  mi_permiso text;
  serie text;
  en_google boolean;
  objetivo text;
  cambia_google boolean;
begin
  if yo is null or public.desde_ia() then
    raise exception 'Lo de Google Calendar se marca en la app de Puente.' using errcode = '42501';
  end if;
  if marcar_privado_google.evento is null or marcar_privado_google.privado is null then
    raise exception 'Falta qué marcar.' using errcode = '22023';
  end if;
  select c.google_id, c.permiso into mi_cal, mi_permiso from public.calendarios c where c.persona = yo;
  if not found then
    raise exception 'No tienes un calendario elegido.' using errcode = 'P0002';
  end if;
  select g.serie, g.privado_en_google into serie, en_google
    from public.ocupados_google g
   where g.persona = yo and g.evento = marcar_privado_google.evento
   limit 1;
  if not found then
    raise exception 'Eso ya no está en tu calendario.' using errcode = 'P0002';
  end if;
  objetivo := coalesce(serie, marcar_privado_google.evento);
  cambia_google := mi_permiso in ('owner', 'writer');
  if not marcar_privado_google.privado and en_google and not cambia_google then
    raise exception 'Eso es privado en Google: se cambia en Google Calendar.' using errcode = '42501';
  end if;
  if marcar_privado_google.privado or cambia_google then
    insert into public.privados_google (calendario, evento, privado, solo_puente, pedido_en)
    values (mi_cal, objetivo, marcar_privado_google.privado, not cambia_google, now())
    on conflict on constraint privados_google_pkey do update
      set privado = excluded.privado, solo_puente = excluded.solo_puente, pedido_en = excluded.pedido_en;
  else
    -- Visible en un calendario de solo lectura: basta con quitar la marca de Puente
    delete from public.privados_google m where m.calendario = mi_cal and m.evento = objetivo;
  end if;
  if marcar_privado_google.privado then
    update public.ocupados_google g set titulo = null where g.persona = yo and coalesce(g.serie, g.evento) = objetivo;
  end if;
  perform public.pedir_vuelta(true, mi_cal);
end;
$$;

-- ---------- Copia diaria: suma lo marcado «Privado» ----------
-- Si se pierde, lo marcado volvería a verse: entra en la copia (entera, su clave no es un id). Lo leído de Google
-- (ocupados_google) sigue fuera: se vuelve a leer en la próxima vuelta.
create or replace function respaldo.tablas()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['personas', 'temas', 'interesados', 'contactos', 'notas', 'eventos', 'asistentes', 'ocupados',
               'notas_reunion', 'calendarios', 'privados_google', 'gastos', 'partes', 'pagos', 'rendiciones', 'tareas',
               'asignados']
$$;

revoke all on function public.desde_ia(), public.pedir_vuelta(boolean, text), public.mi_calendario(),
  public.calendarios_libres(), public.elegir_mi_calendario(text), public.asignar_calendario(text, uuid),
  public.buscar_calendarios(), public.agendas(timestamptz, timestamptz), public.marcar_privado_google(text, boolean)
  from public, anon;
revoke all on function public.pedir_vuelta(boolean, text) from authenticated;
grant execute on function public.desde_ia(), public.mi_calendario(), public.calendarios_libres(),
  public.elegir_mi_calendario(text), public.asignar_calendario(text, uuid), public.buscar_calendarios(),
  public.agendas(timestamptz, timestamptz), public.marcar_privado_google(text, boolean)
  to authenticated;
revoke all on function respaldo.tablas() from public, anon, authenticated, service_role;
