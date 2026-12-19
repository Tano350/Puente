-- Prueba del mapa del día (20261218143000_eventos_mapa.sql): la ubicación la pone quien organiza o administra; la de un
-- evento cerrado o que todavía es solo para un grupo la ven los que van (o los del grupo); y si el evento cambia de
-- lugar, la ubicación vieja se borra.
-- Corre en una sola transacción que termina con un error a propósito: si todo está bien, el mensaje es
-- "PRUEBAS-OK" y no queda nada guardado. Si algo falla, el mensaje dice qué.
-- Se corre con la Management API de Supabase (POST /v1/projects/<ref>/database/query) como postgres.
-- Las fechas son de 2030 para no cruzarse con las estadías de verdad.
do $$
declare
  ua uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  uc uuid := gen_random_uuid();
  ud uuid := gen_random_uuid();
  a uuid;
  b uuid;
  c uuid;
  d uuid;
  grupo uuid;
  abierto uuid;
  cerrado uuid;
  del_grupo uuid;
  sin_ubicar uuid;
  n int;
  como_app constant text := 'select set_config(''request.jwt.claims'', json_build_object(''sub'', $1, ''role'', ''authenticated'')::text, true)';
  como_ia constant text := 'select set_config(''request.jwt.claims'', json_build_object(''sub'', $1, ''role'', ''authenticated'', ''client_id'', ''prueba-claude'')::text, true)';
begin
  -- A organiza; B es miembro; C administra; D ya no está en Puente
  insert into public.personas (correo, llega, vuelve) values ('mapa.a@example.com', '2030-01-05', '2030-01-30') returning id into a;
  insert into public.personas (correo, llega, vuelve) values ('mapa.b@example.com', '2030-01-05', '2030-01-30') returning id into b;
  insert into public.personas (correo, administra, llega, vuelve) values ('mapa.c@example.com', true, '2030-01-05', '2030-01-30') returning id into c;
  insert into public.personas (correo, llega, vuelve) values ('mapa.d@example.com', '2030-01-05', '2030-01-30') returning id into d;
  insert into auth.users (id, email, aud, role) values
    (ua, 'mapa.a@example.com', 'authenticated', 'authenticated'),
    (ub, 'mapa.b@example.com', 'authenticated', 'authenticated'),
    (uc, 'mapa.c@example.com', 'authenticated', 'authenticated'),
    (ud, 'mapa.d@example.com', 'authenticated', 'authenticated');
  update public.personas set sacada_en = now() where id = d;
  insert into public.temas (nombre, creado_por) values ('Grupo del mapa', a) returning id into grupo;
  insert into public.interesados (tema, persona) values (grupo, a) on conflict do nothing;

  -- A pone dónde son sus eventos: uno para todos, uno cerrado y uno que por ahora es solo para su grupo
  execute como_app using ua;
  execute 'set local role authenticated';
  insert into public.eventos (titulo, lugar, direccion, inicio, fin, organizador)
  values ('Visita en el mapa', 'Un lugar', 'Una calle 1', '2030-01-10 18:00Z', '2030-01-10 19:00Z', a) returning id into abierto;
  insert into public.eventos (titulo, inicio, fin, modo, organizador)
  values ('Cerrado en el mapa', '2030-01-10 20:00Z', '2030-01-10 21:00Z', 'cerrado', a) returning id into cerrado;
  insert into public.eventos (titulo, inicio, fin, tema, organizador)
  values ('Del grupo en el mapa', '2030-01-10 22:00Z', '2030-01-10 23:00Z', grupo, a) returning id into del_grupo;
  insert into public.eventos (titulo, inicio, fin, organizador)
  values ('Sin ubicar', '2030-01-11 18:00Z', '2030-01-11 19:00Z', a) returning id into sin_ubicar;
  insert into public.eventos_mapa (evento, latitud, longitud)
  values (abierto, 37.4, -122.1), (cerrado, 37.5, -122.2), (del_grupo, 37.6, -122.3);
  -- Cambiarla, como la app: si ya estaba, se reemplaza
  insert into public.eventos_mapa (evento, latitud, longitud) values (abierto, 37.41, -122.11)
  on conflict (evento) do update set latitud = excluded.latitud, longitud = excluded.longitud;
  select count(*) into n from public.eventos_mapa where evento in (abierto, cerrado, del_grupo);
  if n <> 3 then raise exception 'A ve % de sus ubicaciones (esperaba 3)', n; end if;
  begin
    insert into public.eventos_mapa (evento, latitud, longitud) values (sin_ubicar, 91, 0);
    raise exception 'Se guardó una latitud que no existe';
  exception when check_violation then null;
  end;

  -- B ve la del evento para todos y no cambia ninguna
  execute 'reset role';
  execute como_app using ub;
  execute 'set local role authenticated';
  select count(*) into n from public.eventos_mapa where evento in (abierto, cerrado, del_grupo);
  if n <> 1 then raise exception 'B ve % ubicaciones (esperaba 1)', n; end if;
  update public.eventos_mapa set latitud = 1 where evento = abierto;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'B cambió la ubicación de un evento que no organiza'; end if;
  delete from public.eventos_mapa where evento = abierto;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'B sacó del mapa un evento que no organiza'; end if;
  begin
    insert into public.eventos_mapa (evento, latitud, longitud) values (sin_ubicar, 37.4, -122.1);
    raise exception 'B ubicó un evento que no organiza';
  exception when insufficient_privilege then null;
  end;

  -- C administra: ve y cambia todas; desde Claude o ChatGPT, lo mismo que cualquiera
  execute 'reset role';
  execute como_app using uc;
  execute 'set local role authenticated';
  select count(*) into n from public.eventos_mapa where evento in (abierto, cerrado, del_grupo);
  if n <> 3 then raise exception 'Quien administra ve % ubicaciones (esperaba 3)', n; end if;
  update public.eventos_mapa set latitud = 37.42 where evento = abierto;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'Quien administra no pudo cambiar una ubicación'; end if;
  execute como_ia using uc;
  select count(*) into n from public.eventos_mapa where evento in (abierto, cerrado, del_grupo);
  if n <> 1 then raise exception 'Desde la IA, quien administra ve % ubicaciones (esperaba 1)', n; end if;
  update public.eventos_mapa set latitud = 1 where evento = abierto;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Desde la IA se cambió la ubicación de un evento ajeno'; end if;

  -- D ya no está: no ve nada. Y sin entrar, tampoco.
  execute como_app using ud;
  select count(*) into n from public.eventos_mapa;
  if n <> 0 then raise exception 'Quien salió de Puente ve % ubicaciones', n; end if;
  execute 'reset role';
  execute 'set local role anon';
  begin
    select count(*) into n from public.eventos_mapa;
    raise exception 'Sin entrar se ven las ubicaciones';
  exception when insufficient_privilege then null;
  end;

  -- A suma a B al cerrado y abre a todos el del grupo: ahora B ve las tres
  execute 'reset role';
  execute como_app using ua;
  execute 'set local role authenticated';
  perform public.sumar_a_evento(cerrado, b);
  update public.eventos set abierto_en = now() where id = del_grupo;
  execute 'reset role';
  execute como_app using ub;
  execute 'set local role authenticated';
  select count(*) into n from public.eventos_mapa where evento in (abierto, cerrado, del_grupo);
  if n <> 3 then raise exception 'B ve % ubicaciones después de que lo sumaron y se abrió (esperaba 3)', n; end if;

  -- Cambiar la hora o el nombre no toca la ubicación; cambiar el lugar la borra; cancelar la esconde
  execute 'reset role';
  execute como_app using ua;
  execute 'set local role authenticated';
  update public.eventos set titulo = 'Otro nombre', fin = '2030-01-10 19:30Z' where id = abierto;
  select count(*) into n from public.eventos_mapa where evento = abierto;
  if n <> 1 then raise exception 'Cambiar el nombre o la hora borró la ubicación'; end if;
  update public.eventos set direccion = 'Otra calle 2' where id = abierto;
  select count(*) into n from public.eventos_mapa where evento = abierto;
  if n <> 0 then raise exception 'El evento cambió de lugar y siguió en el punto de antes'; end if;
  update public.eventos set cancelado_en = now() where id = cerrado;
  select count(*) into n from public.eventos_mapa where evento = cerrado;
  if n <> 0 then raise exception 'Un evento cancelado sigue en el mapa'; end if;

  execute 'reset role';
  if has_function_privilege('authenticated', 'public.limpiar_sede_anterior()', 'execute')
     or has_function_privilege('anon', 'public.limpiar_sede_anterior()', 'execute') then
    raise exception 'limpiar_sede_anterior se puede llamar desde fuera';
  end if;
  raise exception 'PRUEBAS-OK';
end
$$;
