-- Prueba de «la agenda de cada uno»: nadie ve un título privado (ni de Google ni de un rato), ni leyendo las tablas ni
-- con agendas(); hasta tocar «Entendido» lo de cada uno se ve «Ocupado»; «Privado» en Google tapa el título al tiro
-- (también en toda la serie); Claude y ChatGPT no reciben nada de Google; y elegir tu calendario respeta los dueños.
-- Corre en una sola transacción que termina con un error a propósito: si todo está bien, el mensaje es
-- "PRUEBAS-OK" y no queda nada guardado (tampoco se manda ningún llamado a la función). Si algo falla, el mensaje
-- dice qué. Se corre con la Management API de Supabase (POST /v1/projects/<ref>/database/query) como postgres, después
-- de aplicar 20261217000000_agenda_de_cada_uno.sql. Las fechas son de 2030 para no cruzarse con lo de verdad.
do $$
declare
  ua uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  uc uuid := gen_random_uuid();
  a uuid;
  b uuid;
  c uuid;
  n int;
  libres_antes int;
  fila record;
  fallo boolean;
  desde constant timestamptz := '2030-01-10 00:00Z';
  hasta constant timestamptz := '2030-01-17 00:00Z';
  como_app constant text := 'select set_config(''request.jwt.claims'', json_build_object(''sub'', $1, ''role'', ''authenticated'')::text, true)';
  como_ia constant text := 'select set_config(''request.jwt.claims'', json_build_object(''sub'', $1, ''role'', ''authenticated'', ''client_id'', ''prueba-claude'')::text, true)';
begin
  -- A y B son miembros; C administra. A tiene un calendario con «Hacer cambios en eventos»; B, uno de solo lectura;
  -- y hay uno sin dueño. Todos aparecen en la última lista (visto_en es el más nuevo).
  insert into public.personas (correo, nombre, llega, vuelve) values ('prueba.a@example.com', 'Prueba A', '2030-01-05', '2030-01-30') returning id into a;
  insert into public.personas (correo, nombre, llega, vuelve) values ('prueba.b@example.com', 'Prueba B', '2030-01-05', '2030-01-30') returning id into b;
  insert into public.personas (correo, nombre, administra, llega, vuelve) values ('prueba.c@example.com', 'Prueba C', true, '2030-01-05', '2030-01-30') returning id into c;
  insert into auth.users (id, email, aud, role) values
    (ua, 'prueba.a@example.com', 'authenticated', 'authenticated'),
    (ub, 'prueba.b@example.com', 'authenticated', 'authenticated'),
    (uc, 'prueba.c@example.com', 'authenticated', 'authenticated');
  update public.personas set usuario = ua where id = a and usuario is null;
  update public.personas set usuario = ub where id = b and usuario is null;
  update public.personas set usuario = uc where id = c and usuario is null;
  -- Los libres de verdad que quedan a la vista no cuentan: se mide la diferencia
  insert into public.calendarios (google_id, nombre, permiso, persona, visto_en) values
    ('prueba-cal-a', 'A: The Bridge', 'writer', a, now() + interval '1 minute'),
    ('prueba-cal-b', 'B: The Bridge', 'reader', b, now() + interval '1 minute'),
    ('prueba-cal-libre', 'Libre: The Bridge', 'writer', null, now() + interval '1 minute');

  -- Lo leído de Google (como lo guarda la función). Una fila «mal guardada» con título y privada en Google, para
  -- probar que agendas() la tapa igual. Y una como las de la función vieja (sin las columnas nuevas).
  insert into public.ocupados_google (persona, inicio, fin, evento, serie, titulo, privado_en_google) values
    (a, '2030-01-12 17:00Z', '2030-01-12 18:00Z', 'ea1', null, 'Reunión de A', false),
    (a, '2030-01-12 19:00Z', '2030-01-12 20:00Z', 'ea2', null, null, true),
    (a, '2030-01-13 17:00Z', '2030-01-13 18:00Z', 'ea3', null, 'SECRETO-A', true),
    (b, '2030-01-12 17:00Z', '2030-01-12 18:00Z', 'eb1', 'sb', 'Clase de B', false),
    (b, '2030-01-13 17:00Z', '2030-01-13 18:00Z', 'eb3', 'sb', 'Clase de B', false),
    (b, '2030-01-12 21:00Z', '2030-01-12 22:00Z', 'eb2', null, null, true);
  insert into public.ocupados_google (persona, inicio, fin) values (b, '2030-01-14 17:00Z', '2030-01-14 18:00Z');
  select count(*) into n from public.ocupados_google where persona = b and evento is null and titulo is null and privado_en_google;
  if n <> 1 then raise exception 'Una fila de la función vieja no quedó privada y sin título'; end if;

  -- ---------- A: sus ratos (uno de una app vieja, sin decir si es privado) ----------
  execute como_app using ua;
  execute 'set local role authenticated';
  insert into public.ocupados (titulo, inicio, fin, privado) values ('Rato de A', '2030-01-12 15:00Z', '2030-01-12 16:00Z', false);
  insert into public.ocupados (titulo, inicio, fin, privado) values ('SECRETO-RATO-A', '2030-01-12 22:00Z', '2030-01-12 23:00Z', true);
  insert into public.ocupados (titulo, inicio, fin) values ('SECRETO-VIEJO-A', '2030-01-13 22:00Z', '2030-01-13 23:00Z');
  select count(*) into n from public.ocupados where persona = a and titulo = 'SECRETO-VIEJO-A' and privado;
  if n <> 1 then raise exception 'Un rato sin decir si es privado no quedó privado'; end if;
  -- Lo suyo viene completo: los ids, si es privado y si se puede cambiar; lo privado de Google, sin título
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = a and x.id is not null;
  if n <> 6 then raise exception 'A no ve sus 6 cosas con id (ve %)', n; end if;
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = a and x.titulo like 'SECRETO-A%';
  if n <> 0 then raise exception 'A ve el título de algo privado en Google'; end if;
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = a and x.origen = 'google' and x.privado and x.titulo is null and x.cambiable;
  if n <> 2 then raise exception 'Lo privado de Google de A no viene privado, sin título y cambiable (calendario con cambios)'; end if;
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = a and x.origen = 'rato' and x.titulo = 'SECRETO-RATO-A' and x.privado;
  if n <> 1 then raise exception 'A no ve el título de su propio rato privado'; end if;
  -- Nadie lee directo lo de Google ni las marcas, ni pide vueltas a la función
  fallo := false;
  begin
    perform 1 from public.ocupados_google;
  exception when insufficient_privilege then fallo := true;
  end;
  if not fallo then raise exception 'A pudo leer ocupados_google directo'; end if;
  fallo := false;
  begin
    perform 1 from public.privados_google;
  exception when insufficient_privilege then fallo := true;
  end;
  if not fallo then raise exception 'A pudo leer privados_google directo'; end if;
  fallo := false;
  begin
    perform public.pedir_vuelta(false);
  exception when insufficient_privilege then fallo := true;
  end;
  if not fallo then raise exception 'A pudo pedir una vuelta directo'; end if;
  execute 'reset role';

  -- ---------- B, antes de que A toque «Entendido»: todo lo de A es «Ocupado» ----------
  execute como_app using ub;
  execute 'set local role authenticated';
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = a;
  if n <> 6 then raise exception 'B no ve las 6 cosas de A (ve %)', n; end if;
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = a and (x.titulo is not null or x.id is not null or x.privado or x.cambiable);
  if n <> 0 then raise exception 'Antes de «Entendido», B ve títulos, ids o detalles de A'; end if;
  select count(*) into n from public.ocupados where persona = a;
  if n <> 0 then raise exception 'B lee directo los ratos de A'; end if;
  -- B no puede tocar «Entendido» por A
  update public.personas set aviso_agenda_en = now() where id = a;
  execute 'reset role';
  select count(*) into n from public.personas where id = a and aviso_agenda_en is not null;
  if n <> 0 then raise exception 'B tocó «Entendido» por A'; end if;

  -- ---------- A toca «Entendido»: B ve los títulos de lo que no es privado ----------
  execute como_app using ua;
  execute 'set local role authenticated';
  update public.personas set aviso_agenda_en = now() where id = a;
  execute 'reset role';
  execute como_app using ub;
  execute 'set local role authenticated';
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = a and x.titulo in ('Reunión de A', 'Rato de A');
  if n <> 2 then raise exception 'Después de «Entendido», B no ve los 2 títulos visibles de A (ve %)', n; end if;
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = a and x.titulo like 'SECRETO%';
  if n <> 0 then raise exception 'B ve un título privado de A'; end if;
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = a and (x.id is not null or x.privado or x.cambiable);
  if n <> 0 then raise exception 'B ve ids o si algo de A es privado'; end if;
  execute 'reset role';

  -- ---------- «Privado» en Google ----------
  -- A (con cambios): queda el pedido para la función y el título se borra al tiro
  execute como_app using ua;
  execute 'set local role authenticated';
  perform public.marcar_privado_google('ea1', true);
  execute 'reset role';
  select count(*) into n from public.privados_google where calendario = 'prueba-cal-a' and evento = 'ea1' and privado and not solo_puente;
  if n <> 1 then raise exception 'Marcar privado con cambios no dejó el pedido para la función'; end if;
  select count(*) into n from public.ocupados_google where persona = a and evento = 'ea1' and titulo is not null;
  if n <> 0 then raise exception 'Marcar privado no borró el título guardado'; end if;
  execute como_app using ub;
  execute 'set local role authenticated';
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = a and x.titulo = 'Reunión de A';
  if n <> 0 then raise exception 'Después de marcarlo privado, B sigue viendo el título'; end if;
  execute 'reset role';
  -- B (solo lectura): queda como marca de Puente y vale para toda la serie
  execute como_app using ub;
  execute 'set local role authenticated';
  update public.personas set aviso_agenda_en = now() where id = b;
  perform public.marcar_privado_google('eb1', true);
  execute 'reset role';
  select count(*) into n from public.privados_google where calendario = 'prueba-cal-b' and evento = 'sb' and privado and solo_puente;
  if n <> 1 then raise exception 'En solo lectura, marcar privado no dejó la marca de Puente de la serie'; end if;
  execute como_app using ua;
  execute 'set local role authenticated';
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = b and x.titulo is not null;
  if n <> 0 then raise exception 'A ve un título de la serie privada de B'; end if;
  execute 'reset role';
  -- B la vuelve a mostrar: se quita la marca (Google la tenía visible)
  execute como_app using ub;
  execute 'set local role authenticated';
  perform public.marcar_privado_google('eb3', false);
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = b and x.origen = 'google' and not x.privado and x.cambiable;
  if n <> 2 then raise exception 'B no ve su serie otra vez visible y cambiable'; end if;
  -- Lo privado en Google en un calendario de solo lectura no se muestra desde Puente
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = b and x.id = 'eb2' and x.privado and not x.cambiable;
  if n <> 1 then raise exception 'Lo privado en Google de B (solo lectura) no viene privado y sin poder cambiarse'; end if;
  fallo := false;
  begin
    perform public.marcar_privado_google('eb2', false);
  exception when insufficient_privilege then fallo := true;
  end;
  if not fallo then raise exception 'B pudo mostrar algo privado en Google con solo lectura'; end if;
  -- Nadie marca lo de otro
  fallo := false;
  begin
    perform public.marcar_privado_google('ea2', false);
  exception when no_data_found then fallo := true;
  end;
  if not fallo then raise exception 'B pudo marcar algo del calendario de A'; end if;
  execute 'reset role';
  select count(*) into n from public.privados_google where calendario = 'prueba-cal-b';
  if n <> 0 then raise exception 'Mostrar en solo lectura no quitó la marca de Puente'; end if;

  -- ---------- Claude y ChatGPT: nada de Google ----------
  execute como_ia using ub;
  execute 'set local role authenticated';
  select count(*) into n from public.agendas(desde, hasta) x where x.origen = 'google';
  if n <> 0 then raise exception 'Con client_id, agendas() da cosas de Google'; end if;
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = a and x.origen = 'rato' and x.titulo = 'Rato de A';
  if n <> 1 then raise exception 'Con client_id, B no ve el rato visible de A'; end if;
  fallo := false;
  begin
    perform public.marcar_privado_google('eb1', true);
  exception when insufficient_privilege then fallo := true;
  end;
  if not fallo then raise exception 'Con client_id, B pudo marcar algo de Google'; end if;
  fallo := false;
  begin
    perform * from public.mi_calendario();
  exception when insufficient_privilege then fallo := true;
  end;
  if not fallo then raise exception 'Con client_id, B pudo ver su calendario'; end if;
  execute 'reset role';

  -- ---------- Rango y quienes salieron ----------
  execute como_app using ub;
  execute 'set local role authenticated';
  fallo := false;
  begin
    perform * from public.agendas(desde, desde + interval '46 days');
  exception when invalid_parameter_value then fallo := true;
  end;
  if not fallo then raise exception 'agendas() aceptó más de 45 días'; end if;
  execute 'reset role';
  update public.personas set sacada_en = now() where id = a;
  execute como_app using ub;
  execute 'set local role authenticated';
  select count(*) into n from public.agendas(desde, hasta) x where x.persona = a;
  if n <> 0 then raise exception 'B ve la agenda de alguien que salió de Puente'; end if;
  execute 'reset role';
  update public.personas set sacada_en = null where id = a;

  -- ---------- Tu calendario ----------
  execute como_app using ub;
  execute 'set local role authenticated';
  select * into fila from public.mi_calendario();
  if fila.google_id is distinct from 'prueba-cal-b' or fila.permiso is distinct from 'reader' or not fila.encontrado then
    raise exception 'mi_calendario() de B no da su calendario de solo lectura';
  end if;
  select count(*) into libres_antes from public.calendarios_libres() l where l.google_id <> 'prueba-cal-libre';
  select count(*) into n from public.calendarios_libres() l where l.google_id = 'prueba-cal-libre';
  if n <> 1 then raise exception 'calendarios_libres() no da el libre'; end if;
  select count(*) into n from public.calendarios_libres() l where l.google_id in ('prueba-cal-a', 'prueba-cal-b');
  if n <> 0 then raise exception 'calendarios_libres() da calendarios con dueño'; end if;
  -- B no puede quedarse con el de A
  fallo := false;
  begin
    perform public.elegir_mi_calendario('prueba-cal-a');
  exception when insufficient_privilege then fallo := true;
  end;
  if not fallo then raise exception 'B pudo elegir el calendario de A'; end if;
  -- B elige el libre: el suyo queda sin dueño y lo leído de su calendario se borra
  perform public.elegir_mi_calendario('prueba-cal-libre');
  select * into fila from public.mi_calendario();
  if fila.google_id is distinct from 'prueba-cal-libre' then raise exception 'B no quedó con el calendario libre'; end if;
  select count(*) into n from public.calendarios_libres() l where l.google_id = 'prueba-cal-b';
  if n <> 1 then raise exception 'El calendario anterior de B no quedó libre'; end if;
  -- Pedir una búsqueda no falla (a lo más una por minuto)
  perform public.buscar_calendarios();
  perform public.buscar_calendarios();
  execute 'reset role';
  select count(*) into n from public.ocupados_google where persona = b;
  if n <> 0 then raise exception 'Al cambiar de calendario no se borró lo leído del anterior'; end if;
  select count(*) into n from public.calendarios where persona = b;
  if n <> 1 then raise exception 'B quedó con más de un calendario'; end if;
  -- C (administra) lo devuelve: lo leído de A se borra al asignar su calendario a otro
  execute como_app using uc;
  execute 'set local role authenticated';
  perform public.asignar_calendario('prueba-cal-a', c);
  execute 'reset role';
  select count(*) into n from public.ocupados_google where persona = a;
  if n <> 0 then raise exception 'Al asignar el calendario de A a otra persona no se borró lo leído de A'; end if;

  -- ---------- La copia diaria guarda lo marcado ----------
  if not ('privados_google' = any (respaldo.tablas())) then raise exception 'La copia diaria no incluye privados_google'; end if;
  if 'ocupados_google' = any (respaldo.tablas()) then raise exception 'La copia diaria incluye lo leído de Google'; end if;

  raise exception 'PRUEBAS-OK';
end
$$;
