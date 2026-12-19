-- Prueba de «Mis calendarios» (20261218120000, 20261218120100 y 20261218120200): el permiso de Google de cada uno no lo
-- lee nadie desde la app, solo el servidor; se deja pendiente la copia de los eventos que uno crea, si lo pidió; y las
-- copias pendientes se toman una vez.
-- Corre en una sola transacción que termina con un error a propósito: si todo está bien, el mensaje es
-- "PRUEBAS-OK" y no queda nada guardado. Si algo falla, el mensaje dice qué.
-- Se corre con la Management API de Supabase (POST /v1/projects/<ref>/database/query) como postgres.
-- Las fechas son de 2030 para no cruzarse con las estadías de verdad.
do $$
declare
  ua uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  uc uuid := gen_random_uuid();
  a uuid;
  b uuid;
  c uuid;
  ev uuid;
  de_b uuid;
  version uuid;
  papel text;
  tabla text;
  n int;
  fila public.google_personal_exports;
  como_usuario constant text := 'select set_config(''request.jwt.claims'', json_build_object(''sub'', $1, ''role'', ''authenticated'')::text, true)';
begin
  -- A conectó su Google y pidió copiar lo que crea; B no conectó nada; C administra
  insert into public.personas (correo, llega, vuelve) values ('mio.a@example.com', '2030-01-05', '2030-01-30') returning id into a;
  insert into public.personas (correo, llega, vuelve) values ('mio.b@example.com', '2030-01-05', '2030-01-30') returning id into b;
  insert into public.personas (correo, administra, llega, vuelve) values ('mio.c@example.com', true, '2030-01-05', '2030-01-30') returning id into c;
  insert into auth.users (id, email, aud, role) values
    (ua, 'mio.a@example.com', 'authenticated', 'authenticated'),
    (ub, 'mio.b@example.com', 'authenticated', 'authenticated'),
    (uc, 'mio.c@example.com', 'authenticated', 'authenticated');
  insert into public.google_personal_connections (persona, encrypted_refresh_token, visible_calendars, write_enabled, destination)
  values (a, 'cifrado-de-prueba', array['cal-a'], true, 'cal-a');
  begin
    insert into public.google_personal_connections (persona, encrypted_refresh_token, destination) values (b, 'cifrado', 'cal-b');
    raise exception 'Quedó un calendario donde copiar sin haber dado permiso';
  exception when check_violation then null;
  end;
  begin
    insert into public.google_personal_connections (persona, encrypted_refresh_token, visible_calendars)
    values (b, 'cifrado', array(select 'cal-' || i from generate_series(1, 31) i));
    raise exception 'Quedaron más de 30 calendarios a la vista';
  exception when check_violation then null;
  end;

  -- Nadie lee el permiso ni la cola desde la app: ni su dueño, ni quien administra, ni sin entrar
  foreach papel in array array['authenticated', 'anon'] loop
    foreach tabla in array array['google_personal_connections', 'google_personal_exports'] loop
      if has_table_privilege(papel, 'public.' || tabla, 'select, insert, update, delete') then
        raise exception '% puede tocar %', papel, tabla;
      end if;
    end loop;
    if has_function_privilege(papel, 'public.take_personal_calendar_background_batch()', 'execute')
       or has_function_privilege(papel, 'public.queue_personal_calendar_export()', 'execute') then
      raise exception '% puede llamar a las funciones de las copias', papel;
    end if;
  end loop;
  if not has_table_privilege('service_role', 'public.calendarios', 'select') or not has_table_privilege('service_role', 'public.eventos', 'select')
     or not has_table_privilege('service_role', 'public.google_personal_connections', 'select, insert, update, delete')
     or not has_table_privilege('service_role', 'public.google_personal_exports', 'select, insert, update, delete') then
    raise exception 'Al servidor le faltan permisos';
  end if;
  execute como_usuario using ua;
  execute 'set local role authenticated';
  begin
    select count(*) into n from public.google_personal_connections;
    raise exception 'A leyó la tabla de los permisos de Google';
  exception when insufficient_privilege then null;
  end;

  -- A crea un evento: queda pendiente su copia, sin el nombre ni nada más del evento
  insert into public.eventos (titulo, inicio, fin, organizador)
  values ('Evento de A', '2030-01-10 18:00Z', '2030-01-10 19:00Z', a) returning id into ev;
  execute 'reset role';
  select * into fila from public.google_personal_exports where persona = a and event = ev;
  if not found or fila.calendar <> 'cal-a' or not fila.pending or fila.remove then
    raise exception 'El evento de A no quedó pendiente de copiar';
  end if;
  if to_jsonb(fila)::text like '%Evento de A%' then raise exception 'La cola guarda el nombre del evento'; end if;
  version := fila.revision;

  -- Ya copiado: cambiar las notas no lo copia de nuevo; cambiar la hora, sí
  update public.google_personal_exports set pending = false where event = ev;
  execute como_usuario using ua;
  execute 'set local role authenticated';
  update public.eventos set notas = 'Llevar algo' where id = ev;
  execute 'reset role';
  select * into fila from public.google_personal_exports where event = ev;
  if fila.pending then raise exception 'Cambiar las notas dejó la copia pendiente'; end if;
  execute como_usuario using ua;
  execute 'set local role authenticated';
  update public.eventos set fin = '2030-01-10 20:00Z' where id = ev;
  execute 'reset role';
  select * into fila from public.google_personal_exports where event = ev;
  if not fila.pending or fila.remove or fila.revision = version then raise exception 'Cambiar la hora no dejó la copia pendiente'; end if;
  -- Cancelarlo pide sacarlo de Google
  execute como_usuario using ua;
  execute 'set local role authenticated';
  update public.eventos set cancelado_en = now() where id = ev;
  execute 'reset role';
  select * into fila from public.google_personal_exports where event = ev;
  if not fila.pending or not fila.remove then raise exception 'Cancelar el evento no pidió sacarlo de Google'; end if;

  -- B no conectó nada: su evento no se copia, y el de A no se copia en el calendario de nadie más
  execute como_usuario using ub;
  execute 'set local role authenticated';
  insert into public.eventos (titulo, inicio, fin, organizador)
  values ('Evento de B', '2030-01-11 18:00Z', '2030-01-11 19:00Z', b) returning id into de_b;
  execute 'reset role';
  select count(*) into n from public.google_personal_exports where event = de_b or persona <> a;
  if n <> 0 then raise exception 'Quedaron % copias que nadie pidió', n; end if;

  -- El servidor toma lo pendiente una sola vez; de quien salió de Puente, nada
  execute 'set local role service_role';
  select count(*) into n from public.take_personal_calendar_background_batch() t where t.persona = a;
  if n <> 1 then raise exception 'El servidor no pudo tomar lo pendiente de A'; end if;
  select count(*) into n from public.take_personal_calendar_background_batch() t where t.persona = a;
  if n <> 0 then raise exception 'Lo pendiente de A se tomó dos veces'; end if;
  execute 'reset role';
  update public.google_personal_connections set background_after = '-infinity' where persona = a;
  update public.personas set sacada_en = now() where id = a;
  execute 'set local role service_role';
  select count(*) into n from public.take_personal_calendar_background_batch() t where t.persona = a;
  if n <> 0 then raise exception 'Se siguen copiando los eventos de quien salió de Puente'; end if;

  -- Al desconectar se borra el permiso y la cola
  delete from public.google_personal_connections where persona = a;
  select count(*) into n from public.google_personal_exports where persona = a;
  if n <> 0 then raise exception 'Al desconectar quedaron % copias en la cola', n; end if;
  execute 'reset role';
  raise exception 'PRUEBAS-OK';
end
$$;
