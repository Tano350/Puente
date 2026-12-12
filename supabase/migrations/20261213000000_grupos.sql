-- Grupos: en la app, los temas de interés pasan a llamarse «grupos» y sirven también para ordenar las tareas (la casa
-- de Palo Alto, los que van a Los Ángeles). Por dentro siguen siendo temas e interesados, con las mismas funciones,
-- para que la versión publicada de la app siga andando mientras sale la nueva.
--
-- TAREAS DE UN GRUPO: una tarea puede llevar un grupo (tareas.tema). Sirve para ordenar la lista; no obliga a nada en
-- «para quién» (la app lo llena con los del grupo y se puede cambiar) ni cambia quién la ve (todos, como hoy). Una
-- personal no lleva grupo. Quien se suma tarde a un grupo no queda en las tareas que ya estaban: solo en las nuevas.
-- Si el grupo se borra, la tarea lo conserva (por si se deshace el borrado) y la app la muestra sin grupo.
--
-- SUMAR A OTROS: quien está en un grupo, o quien administra, suma a otras personas (sumar_a_tema); queda anotado quién
-- las sumó (interesados.sumado_por; vacío si cada uno se sumó solo). «Deshacer» (deshacer_sumar) saca solo a quienes
-- sumó esa misma persona, dentro del primer minuto. Fuera de eso, cada uno sale solo (ya_no_me_interesa).
--
-- Los mensajes de error dicen «grupo» en vez de «tema»: las funciones de 20261124000000_intereses.sql se rehacen con
-- el mismo cuerpo. El aviso «Diego te sumó a…» va en su propia migración.

-- ---------- Tareas con grupo ----------

alter table public.tareas
  add column tema uuid references public.temas (id),
  add constraint personal_sin_grupo check (not (personal and tema is not null));

create index tareas_tema on public.tareas (tema) where tema is not null;

-- Crear una tarea, ahora con grupo (opcional). Lo demás es igual a 20261110000000_tareas.sql. En una personal, el
-- grupo se ignora.
drop function public.crear_tarea(text, boolean, boolean, uuid[], text, date, uuid);

create function public.crear_tarea(titulo text, cada_uno boolean, personal boolean, personas uuid[],
  notas text default null, para date default null, id uuid default null, tema uuid default null)
returns public.tareas
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo uuid := public.mi_persona();
  nueva public.tareas;
  gente uuid[];
  grupo uuid := case when coalesce(crear_tarea.personal, false) then null else crear_tarea.tema end;
begin
  if yo is null then
    raise exception 'No estás invitado a Puente.' using errcode = '42501';
  end if;
  if crear_tarea.id is not null then
    select * into nueva from public.tareas t where t.id = crear_tarea.id;
    if found then
      if nueva.creada_por = yo then
        return nueva;
      end if;
      raise exception 'Esa tarea ya existe.' using errcode = '23505';
    end if;
  end if;
  if btrim(coalesce(crear_tarea.titulo, '')) = '' then
    raise exception 'Ponle un título a la tarea.' using errcode = '22023', hint = 'titulo';
  end if;
  if grupo is not null and not exists (select 1 from public.temas t where t.id = grupo and t.borrado_en is null) then
    raise exception 'Ese grupo ya no está.' using errcode = '22023', hint = 'grupo';
  end if;
  gente := case when coalesce(crear_tarea.personal, false) then array[yo] else public.gente_de_tarea(crear_tarea.personas) end;

  insert into public.tareas (id, titulo, notas, para, cada_uno, personal, creada_por, tema)
  values (
    coalesce(crear_tarea.id, gen_random_uuid()),
    btrim(crear_tarea.titulo),
    nullif(btrim(coalesce(crear_tarea.notas, '')), ''),
    crear_tarea.para,
    coalesce(crear_tarea.cada_uno, false) and not coalesce(crear_tarea.personal, false) and cardinality(gente) >= 2,
    coalesce(crear_tarea.personal, false),
    yo,
    grupo
  )
  returning * into nueva;

  insert into public.asignados (tarea, persona) select nueva.id, g from unnest(gente) g;
  return nueva;
end;
$$;

-- Cambiar una tarea, ahora también su grupo. El grupo cambia solo si llega cambia_tema: así una versión vieja de la
-- app, que no lo conoce, no se lo borra al editarla. Una personal queda sin grupo. Lo demás es igual que antes.
drop function public.cambiar_tarea(uuid, text, boolean, boolean, uuid[], text, date);

create function public.cambiar_tarea(tarea uuid, titulo text, cada_uno boolean, personal boolean, personas uuid[],
  notas text default null, para date default null, tema uuid default null, cambia_tema boolean default false)
returns public.tareas
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo uuid := public.mi_persona();
  antes public.tareas;
  despues public.tareas;
  gente uuid[];
  grupo uuid;
begin
  select * into antes from public.tareas t where t.id = cambiar_tarea.tarea and t.borrada_en is null for update;
  if not found or (antes.personal and antes.creada_por is distinct from yo) then
    raise exception 'Esa tarea ya no está.' using errcode = 'P0002', hint = 'no_esta';
  end if;
  if not public.cambio_tarea(antes.id) then
    raise exception 'Solo quien la creó o quien administra puede cambiar esta tarea.' using errcode = '42501';
  end if;
  if coalesce(cambiar_tarea.personal, false) <> antes.personal and antes.creada_por <> yo then
    raise exception 'Solo quien la creó puede hacerla personal o dejar de serlo.' using errcode = '42501';
  end if;
  if btrim(coalesce(cambiar_tarea.titulo, '')) = '' then
    raise exception 'Ponle un título a la tarea.' using errcode = '22023', hint = 'titulo';
  end if;
  grupo := case
    when coalesce(cambiar_tarea.personal, false) then null
    when coalesce(cambiar_tarea.cambia_tema, false) then cambiar_tarea.tema
    else antes.tema
  end;
  -- Un grupo nuevo tiene que seguir vigente; el que ya tenía se conserva aunque se haya borrado
  if grupo is not null and grupo is distinct from antes.tema
     and not exists (select 1 from public.temas t where t.id = grupo and t.borrado_en is null) then
    raise exception 'Ese grupo ya no está.' using errcode = '22023', hint = 'grupo';
  end if;
  gente := case when coalesce(cambiar_tarea.personal, false) then array[antes.creada_por] else public.gente_de_tarea(cambiar_tarea.personas) end;

  update public.tareas t
     set titulo = btrim(cambiar_tarea.titulo),
         notas = nullif(btrim(coalesce(cambiar_tarea.notas, '')), ''),
         para = cambiar_tarea.para,
         cada_uno = coalesce(cambiar_tarea.cada_uno, false) and not coalesce(cambiar_tarea.personal, false) and cardinality(gente) >= 2,
         personal = coalesce(cambiar_tarea.personal, false),
         tema = grupo
   where t.id = antes.id
  returning * into despues;

  delete from public.asignados a where a.tarea = antes.id and a.persona <> all (gente);
  insert into public.asignados (tarea, persona) select antes.id, g from unnest(gente) g on conflict do nothing;
  return despues;
end;
$$;

revoke all on function public.crear_tarea(text, boolean, boolean, uuid[], text, date, uuid, uuid),
  public.cambiar_tarea(uuid, text, boolean, boolean, uuid[], text, date, uuid, boolean) from public, anon;
grant execute on function public.crear_tarea(text, boolean, boolean, uuid[], text, date, uuid, uuid),
  public.cambiar_tarea(uuid, text, boolean, boolean, uuid[], text, date, uuid, boolean) to authenticated;

-- ---------- Sumar a otros ----------

-- Quién sumó a esta persona al grupo; vacío si se sumó sola (o si creó el grupo)
alter table public.interesados add column sumado_por uuid references public.personas (id);

-- «Sumar a alguien»: quien está en el grupo (o quien administra) suma a personas que siguen en Puente. Devuelve a
-- quiénes sumó de verdad, sin los que ya estaban, para que «Deshacer» saque solo a esos.
create function public.sumar_a_tema(tema uuid, personas uuid[])
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo uuid := public.mi_persona();
  gente uuid[];
  sumados uuid[];
begin
  if yo is null then
    raise exception 'No estás invitado a Puente.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.temas t where t.id = sumar_a_tema.tema and t.borrado_en is null) then
    raise exception 'Ese grupo ya no está.' using errcode = 'P0002', hint = 'no_esta';
  end if;
  if not (public.le_interesa(sumar_a_tema.tema, yo) or public.administro()) then
    raise exception 'Solo los del grupo pueden sumar a otros.' using errcode = '42501', hint = 'no_estas';
  end if;
  gente := public.gente_de_tarea(sumar_a_tema.personas);

  with nuevos as (
    insert into public.interesados (tema, persona, sumado_por)
    select sumar_a_tema.tema, g, yo from unnest(gente) g
    on conflict do nothing
    returning persona
  )
  select coalesce(array_agg(n.persona), '{}'::uuid[]) into sumados from nuevos n;
  return sumados;
end;
$$;

-- «Deshacer» de sumar: saca solo a quienes sumó esta misma persona en ese grupo, dentro del primer minuto. Después,
-- cada uno sale solo.
create function public.deshacer_sumar(tema uuid, personas uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.interesados i
   where i.tema = deshacer_sumar.tema
     and i.persona = any (coalesce(deshacer_sumar.personas, '{}'::uuid[]))
     and i.sumado_por = public.mi_persona()
     and i.desde > now() - interval '1 minute';
end;
$$;

revoke all on function public.sumar_a_tema(uuid, uuid[]), public.deshacer_sumar(uuid, uuid[]) from public, anon;
grant execute on function public.sumar_a_tema(uuid, uuid[]), public.deshacer_sumar(uuid, uuid[]) to authenticated;

-- ---------- Los mensajes dicen «grupo» ----------
-- Mismo cuerpo que en 20261124000000_intereses.sql; solo cambian los textos de los errores. Los "hint" no cambian:
-- la app los usa para elegir su propio texto.

create or replace function public.revisar_primero_para()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- Lo que entra sin persona (respaldo.recuperar, el editor SQL) no se revisa: un evento de la copia diaria puede ser
    -- de un grupo que se borró después, y eso no debe impedir recuperarlo (ni hacer fallar la recuperación entera)
    if new.tema is not null and public.mi_persona() is not null
       and not exists (select 1 from public.temas t where t.id = new.tema and t.borrado_en is null) then
      raise exception 'Ese grupo ya no está.' using errcode = '22023', hint = 'tema';
    end if;
    return new;
  end if;

  -- Se abre con la hora de la base, no con la del teléfono (que puede estar adelantada o atrasada, o mandar tarde lo
  -- que se hizo sin señal): así el minuto de "Deshacer" se mide con un solo reloj. borrar_tema usa esta misma hora.
  if old.abierto_en is null and new.abierto_en is not null then
    new.abierto_en := now();
  end if;

  if new.tema is distinct from old.tema then
    if new.tema is null then
      -- Sacar el grupo solo sirve al pasarlo a cerrado; para que sea de todos se abre (y así se avisa a los demás)
      if new.modo <> 'cerrado' and old.abierto_en is null and old.tema is not null then
        raise exception 'Para que sea para todos, ábrelo a todos.' using errcode = '22023', hint = 'tema';
      end if;
    elsif old.tema is null then
      raise exception 'El grupo se elige al crear el evento.' using errcode = '22023', hint = 'tema';
    elsif old.abierto_en is not null then
      raise exception 'Ese evento ya es para todos.' using errcode = '22023', hint = 'abierto';
    elsif not exists (select 1 from public.temas t where t.id = new.tema and t.borrado_en is null) then
      raise exception 'Ese grupo ya no está.' using errcode = '22023', hint = 'tema';
    end if;
  end if;

  -- Una vez abierto no se vuelve a cerrar, salvo "Deshacer" dentro del primer minuto
  if old.abierto_en is not null and new.abierto_en is null and old.abierto_en < now() - interval '1 minute' then
    raise exception 'Ese evento ya es para todos.' using errcode = '22023', hint = 'abierto';
  end if;
  return new;
end;
$$;

create or replace function public.crear_tema(nombre text, de_que_trata text default null, id uuid default null)
returns public.temas
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo uuid := public.mi_persona();
  nuevo public.temas;
begin
  if yo is null then
    raise exception 'No estás invitado a Puente.' using errcode = '42501';
  end if;
  if crear_tema.id is not null then
    select * into nuevo from public.temas t where t.id = crear_tema.id;
    if found then
      if nuevo.creado_por = yo then
        return nuevo;
      end if;
      raise exception 'Ese grupo ya existe.' using errcode = '23505';
    end if;
  end if;
  if btrim(coalesce(crear_tema.nombre, '')) = '' then
    raise exception 'Ponle un nombre al grupo.' using errcode = '22023', hint = 'nombre';
  end if;
  if exists (select 1 from public.temas t where t.borrado_en is null and lower(btrim(t.nombre)) = lower(btrim(crear_tema.nombre))) then
    raise exception 'Ya hay un grupo que se llama %.', btrim(crear_tema.nombre) using errcode = '23505', hint = 'repetido';
  end if;

  insert into public.temas (id, nombre, de_que_trata, creado_por)
  values (
    coalesce(crear_tema.id, gen_random_uuid()),
    btrim(crear_tema.nombre),
    nullif(btrim(coalesce(crear_tema.de_que_trata, '')), ''),
    yo
  )
  returning * into nuevo;

  insert into public.interesados (tema, persona) values (nuevo.id, yo);
  return nuevo;
end;
$$;

create or replace function public.cambiar_tema(tema uuid, nombre text, de_que_trata text default null)
returns public.temas
language plpgsql
security definer
set search_path = ''
as $$
declare
  cambiado public.temas;
begin
  if not public.cambio_tema(cambiar_tema.tema) then
    raise exception 'Solo quien lo creó o quien administra puede cambiar este grupo.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.temas t where t.id = cambiar_tema.tema and t.borrado_en is null) then
    raise exception 'Ese grupo ya no está.' using errcode = 'P0002', hint = 'no_esta';
  end if;
  if btrim(coalesce(cambiar_tema.nombre, '')) = '' then
    raise exception 'Ponle un nombre al grupo.' using errcode = '22023', hint = 'nombre';
  end if;
  if exists (
    select 1 from public.temas t
     where t.borrado_en is null and t.id <> cambiar_tema.tema and lower(btrim(t.nombre)) = lower(btrim(cambiar_tema.nombre))
  ) then
    raise exception 'Ya hay un grupo que se llama %.', btrim(cambiar_tema.nombre) using errcode = '23505', hint = 'repetido';
  end if;

  update public.temas t
     set nombre = btrim(cambiar_tema.nombre), de_que_trata = nullif(btrim(coalesce(cambiar_tema.de_que_trata, '')), '')
   where t.id = cambiar_tema.tema
  returning * into cambiado;
  return cambiado;
end;
$$;

create or replace function public.borrar_tema(tema uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  cuando timestamptz := now();
  n int;
begin
  if not public.cambio_tema(borrar_tema.tema) then
    raise exception 'Solo quien lo creó o quien administra puede borrar este grupo.' using errcode = '42501';
  end if;
  update public.temas t set borrado_en = cuando where t.id = borrar_tema.tema and t.borrado_en is null;
  if not found then
    return 0;
  end if;
  update public.eventos e set abierto_en = cuando
   where e.tema = borrar_tema.tema and e.abierto_en is null and e.modo <> 'cerrado'
     and e.cancelado_en is null and e.fin > cuando;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.devolver_tema(tema uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.temas;
begin
  if not public.cambio_tema(devolver_tema.tema) then
    raise exception 'Solo quien lo creó o quien administra puede devolver este grupo.' using errcode = '42501';
  end if;
  select * into t from public.temas x where x.id = devolver_tema.tema for update;
  if t.borrado_en is null then
    return;
  end if;
  if exists (select 1 from public.temas x where x.borrado_en is null and x.id <> t.id and lower(btrim(x.nombre)) = lower(btrim(t.nombre))) then
    raise exception 'Ya hay un grupo que se llama %.', t.nombre using errcode = '23505', hint = 'repetido';
  end if;
  update public.temas x set borrado_en = null where x.id = t.id;
  update public.eventos e set abierto_en = null
   where e.tema = t.id and e.abierto_en = t.borrado_en and e.abierto_en > now() - interval '1 minute';
end;
$$;

create or replace function public.me_interesa(tema uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo uuid := public.mi_persona();
begin
  if yo is null then
    raise exception 'No estás invitado a Puente.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.temas t where t.id = me_interesa.tema and t.borrado_en is null) then
    raise exception 'Ese grupo ya no está.' using errcode = 'P0002', hint = 'no_esta';
  end if;
  insert into public.interesados (tema, persona) values (me_interesa.tema, yo) on conflict do nothing;
end;
$$;
