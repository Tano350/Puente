-- Prueba de permisos de Gastos: gastos compartidos y "solo", partes que suman, quién cambia, fotos de boletas,
-- pagos (también «me pagó», que marca quien recibe) y rendiciones.
-- Corre en una sola transacción que termina con un error a propósito: si todo está bien, el mensaje es
-- "PRUEBAS-OK" y no queda nada guardado. Si algo falla, el mensaje dice qué.
-- Se corre con la Management API de Supabase (POST /v1/projects/<ref>/database/query) como postgres.
do $$
declare
  ua uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  uc uuid := gen_random_uuid();
  a uuid;
  b uuid;
  c uuid;
  g1 public.gastos;
  g2 public.gastos;
  g3 public.gastos;
  g4 public.gastos;
  g5 public.gastos;
  gid uuid := gen_random_uuid();
  p1 public.pagos;
  p2 public.pagos;
  p3 public.pagos;
  d uuid;
  pista text;
  n int;
  como_usuario constant text := 'select set_config(''request.jwt.claims'', json_build_object(''sub'', $1, ''role'', ''authenticated'')::text, true)';
begin
  -- A y B son miembros; C administra
  insert into public.personas (correo) values ('prueba.a@example.com') returning id into a;
  insert into public.personas (correo) values ('prueba.b@example.com') returning id into b;
  insert into public.personas (correo, administra) values ('prueba.c@example.com', true) returning id into c;
  -- D ya salió del grupo
  insert into public.personas (correo, sacada_en) values ('prueba.d@example.com', now()) returning id into d;
  insert into auth.users (id, email, aud, role) values
    (ua, 'prueba.a@example.com', 'authenticated', 'authenticated'),
    (ub, 'prueba.b@example.com', 'authenticated', 'authenticated'),
    (uc, 'prueba.c@example.com', 'authenticated', 'authenticated');

  -- A anota un gasto entre los tres, uno pagado por B y uno solo suyo
  execute como_usuario using ua;
  execute 'set local role authenticated';
  g1 := public.anotar_gasto('Uber de prueba', 'auto', 3000, '2030-01-10', a, 'iguales',
    jsonb_build_array(jsonb_build_object('persona', a, 'monto', 1000), jsonb_build_object('persona', b, 'monto', 1000), jsonb_build_object('persona', c, 'monto', 1000)));
  if g1.creado_por <> a then raise exception 'creado_por no es quien anota'; end if;
  g2 := public.anotar_gasto('Cena de prueba', 'comida', 1001, '2030-01-10', b, 'exactos',
    jsonb_build_array(jsonb_build_object('persona', a, 'monto', 500), jsonb_build_object('persona', b, 'monto', 501)));
  g3 := public.anotar_gasto('Café solo mío', 'cafe', 450, '2030-01-10', a, 'solo', null);
  select count(*) into n from public.partes where gasto = g3.id and persona = a and monto = 450;
  if n <> 1 then raise exception 'El gasto solo no quedó entero de quien pagó'; end if;
  begin
    perform public.anotar_gasto('No cuadra', 'otro', 1000, '2030-01-10', a, 'exactos',
      jsonb_build_array(jsonb_build_object('persona', a, 'monto', 300), jsonb_build_object('persona', b, 'monto', 300)));
    raise exception 'Se anotó un gasto cuyas partes no suman el total';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.anotar_gasto('Solo de otro', 'otro', 1000, '2030-01-10', b, 'solo', null);
    raise exception 'A anotó un gasto solo pagado por B';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.anotar_gasto('Sin nadie', 'otro', 1000, '2030-01-10', a, 'iguales', '[]'::jsonb);
    raise exception 'Se anotó un gasto sin personas';
  exception when invalid_parameter_value then null;
  end;
  -- Alojamiento es una categoría (20261108000000_alojamiento.sql); una que no existe no entra
  perform public.anotar_gasto('Airbnb de prueba', 'alojamiento', 50000, '2030-01-10', a, 'solo', null);
  select count(*) into n from public.gastos where titulo = 'Airbnb de prueba' and categoria = 'alojamiento' and creado_por = a;
  if n <> 1 then raise exception 'No se anotó el gasto de alojamiento'; end if;
  begin
    perform public.anotar_gasto('Categoría rara', 'casino', 1000, '2030-01-10', a, 'solo', null);
    raise exception 'Se anotó un gasto con una categoría que no existe';
  exception when check_violation then null;
  end;
  -- Sin señal: el id viene del dispositivo; repetir devuelve el mismo gasto, sin cambiarlo ni duplicarlo
  g4 := public.anotar_gasto('Bicis sin señal', 'bici', 1200, '2030-01-11', a, 'iguales',
    jsonb_build_array(jsonb_build_object('persona', a, 'monto', 600), jsonb_build_object('persona', b, 'monto', 600)), gid);
  if g4.id <> gid then raise exception 'anotar_gasto no usó el id del dispositivo'; end if;
  if g4.creado_por <> a then raise exception 'El gasto con id del dispositivo no quedó a nombre de quien anota'; end if;
  g5 := public.anotar_gasto('Otro título', 'otro', 999, '2030-01-12', a, 'solo', null, gid);
  if g5.id <> gid or g5.titulo <> 'Bicis sin señal' or g5.monto <> 1200 or g5.division <> 'iguales' then
    raise exception 'Repetir anotar_gasto con el mismo id cambió el gasto';
  end if;
  select count(*) into n from public.gastos where id = gid;
  if n <> 1 then raise exception 'Repetir anotar_gasto duplicó el gasto (% filas)', n; end if;
  select count(*) into n from public.partes where gasto = gid;
  if n <> 2 then raise exception 'Repetir anotar_gasto cambió las partes (% partes)', n; end if;
  begin
    insert into public.gastos (titulo, monto, fecha, pagado_por, division) values ('Directo', 100, '2030-01-10', a, 'iguales');
    raise exception 'A escribió directo en gastos';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.partes (gasto, persona, monto) values (g1.id, a, 1);
    raise exception 'A escribió directo en partes';
  exception when insufficient_privilege then null;
  end;
  -- La boleta va en la carpeta del gasto
  begin
    perform public.poner_boleta(g1.id, gen_random_uuid()::text || '/boleta.jpg');
    raise exception 'Se puso una boleta de otra carpeta';
  exception when invalid_parameter_value then null;
  end;
  perform public.poner_boleta(g1.id, g1.id::text || '/boleta.jpg');
  if public.gasto_de_ruta('no-es-un-gasto/boleta.jpg') is not null then raise exception 'gasto_de_ruta aceptó una carpeta inválida'; end if;
  -- Las fotos: sube quien puede cambiar el gasto, en la carpeta del gasto
  insert into storage.objects (bucket_id, name) values ('boletas', g1.id || '/boleta.jpg'), ('boletas', g3.id || '/boleta.jpg');
  begin
    insert into storage.objects (bucket_id, name) values ('boletas', 'no-es-un-gasto/boleta.jpg');
    raise exception 'A subió una boleta fuera de la carpeta de un gasto';
  exception when insufficient_privilege then null;
  end;
  -- A rinde su café y el Uber
  insert into public.rendiciones (gasto) values (g3.id), (g1.id);

  -- B ve los compartidos, no el café de A ni lo que A rinde; cambia la cena (la pagó), no el Uber
  execute 'reset role';
  execute como_usuario using ub;
  execute 'set local role authenticated';
  select count(*) into n from public.gastos where id in (g1.id, g2.id, g3.id);
  if n <> 2 then raise exception 'B ve % gastos (esperaba 2: el solo de A no)', n; end if;
  select count(*) into n from public.partes where gasto = g3.id;
  if n <> 0 then raise exception 'B ve las partes del gasto solo de A'; end if;
  select count(*) into n from public.rendiciones;
  if n <> 0 then raise exception 'B ve lo que rinde A'; end if;
  if public.veo_gasto(g3.id) then raise exception 'veo_gasto dice que B ve el solo de A'; end if;
  -- B no puede reusar el id de un gasto de A (ni para verlo ni para pisarlo)
  begin
    perform public.anotar_gasto('Con el id de A', 'otro', 500, '2030-01-12', b, 'solo', null, gid);
    raise exception 'B anotó con el id de un gasto de A';
  exception when unique_violation then null;
  end;
  begin
    perform public.anotar_gasto('Con el id del café de A', 'otro', 500, '2030-01-12', b, 'solo', null, g3.id);
    raise exception 'B anotó con el id del gasto solo de A';
  exception when unique_violation then null;
  end;
  select count(*) into n from public.gastos where id = gid and titulo = 'Bicis sin señal' and pagado_por = a;
  if n <> 1 then raise exception 'El intento de B cambió el gasto de A'; end if;
  select count(*) into n from storage.objects where bucket_id = 'boletas' and name in (g1.id || '/boleta.jpg', g3.id || '/boleta.jpg');
  if n <> 1 then raise exception 'B ve % boletas (esperaba 1: la del gasto solo de A no)', n; end if;
  begin
    insert into storage.objects (bucket_id, name) values ('boletas', g1.id || '/otra.jpg');
    raise exception 'B subió una boleta a un gasto que no anotó ni pagó';
  exception when insufficient_privilege then null;
  end;
  insert into storage.objects (bucket_id, name) values ('boletas', g2.id || '/boleta.jpg');
  perform public.cambiar_gasto(g2.id, 'Cena cambiada por B', 'comida', 1002, '2030-01-10', b, 'exactos',
    jsonb_build_array(jsonb_build_object('persona', a, 'monto', 501), jsonb_build_object('persona', b, 'monto', 501)));
  begin
    perform public.cambiar_gasto(g1.id, 'Cambiado por B', 'auto', 3000, '2030-01-10', a, 'iguales',
      jsonb_build_array(jsonb_build_object('persona', a, 'monto', 3000)));
    raise exception 'B cambió un gasto que no anotó ni pagó';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.borrar_gasto(g1.id);
    raise exception 'B eliminó un gasto que no anotó ni pagó';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.rendiciones (gasto) values (g3.id);
    raise exception 'B rinde un gasto que no ve';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.rendiciones (gasto, persona) values (g1.id, a);
    raise exception 'B marcó una rendición a nombre de A';
  exception when insufficient_privilege then null;
  end;
  -- B le paga a A; no se puede pagar a sí mismo
  p1 := public.marcar_pagado(a, 1000);
  if p1.de <> b or p1.marcado_por <> b then raise exception 'El pago no quedó a nombre de quien lo marca'; end if;
  begin
    perform public.marcar_pagado(b, 100);
    raise exception 'B se pagó a sí mismo';
  exception when invalid_parameter_value then null;
  end;

  -- C administra: cambia el Uber de A, pero no ve ni cambia su café; no deshace el pago de B
  execute 'reset role';
  execute como_usuario using uc;
  execute 'set local role authenticated';
  select count(*) into n from public.gastos where id = g3.id;
  if n <> 0 then raise exception 'Quien administra ve el gasto solo de A'; end if;
  select count(*) into n from storage.objects where bucket_id = 'boletas' and name = g3.id || '/boleta.jpg';
  if n <> 0 then raise exception 'Quien administra ve la boleta del gasto solo de A'; end if;
  begin
    insert into storage.objects (bucket_id, name) values ('boletas', g3.id || '/otra.jpg');
    raise exception 'Quien administra subió una boleta al gasto solo de A';
  exception when insufficient_privilege then null;
  end;
  insert into storage.objects (bucket_id, name) values ('boletas', g1.id || '/de-quien-administra.jpg');
  select count(*) into n from public.pagos where id = p1.id;
  if n <> 1 then raise exception 'Quien administra no ve el pago'; end if;
  perform public.cambiar_gasto(g1.id, 'Uber cambiado por quien administra', 'auto', 3000, '2030-01-10', a, 'iguales',
    jsonb_build_array(jsonb_build_object('persona', a, 'monto', 1500), jsonb_build_object('persona', c, 'monto', 1500)));
  begin
    perform public.cambiar_gasto(g3.id, 'Café cambiado', 'cafe', 450, '2030-01-10', a, 'solo', null);
    raise exception 'Quien administra cambió el gasto solo de A';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.deshacer_pago(p1.id);
    raise exception 'Quien administra deshizo el pago de B';
  exception when insufficient_privilege then null;
  end;

  -- A elimina su Uber y lo devuelve; B deshace su pago
  execute 'reset role';
  execute como_usuario using ua;
  execute 'set local role authenticated';
  perform public.borrar_gasto(g1.id);
  select count(*) into n from public.gastos where id = g1.id and borrado_en is not null;
  if n <> 1 then raise exception 'El gasto no quedó eliminado'; end if;
  perform public.devolver_gasto(g1.id);
  select count(*) into n from public.gastos where id = g1.id and borrado_en is null;
  if n <> 1 then raise exception 'El gasto no volvió'; end if;
  delete from public.rendiciones where gasto = g1.id;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'A no pudo desmarcar su rendición'; end if;
  execute 'reset role';
  execute como_usuario using ub;
  execute 'set local role authenticated';
  perform public.deshacer_pago(p1.id);
  select count(*) into n from public.pagos where id = p1.id and borrado_en is not null;
  if n <> 1 then raise exception 'B no pudo deshacer su pago'; end if;

  -- «Me pagó»: B marca que le pagó a A y A no lo puede marcar de nuevo si no lo tenía a la vista; con ese pago a la
  -- vista, sí (es otra transferencia). Cada uno deshace solo lo que marcó.
  p2 := public.marcar_pagado(a, 700);
  execute 'reset role';
  execute como_usuario using ua;
  execute 'set local role authenticated';
  begin
    perform public.marcar_recibido(b, 700, '-infinity');
    raise exception 'A marcó de nuevo un pago que B ya había marcado';
  exception when unique_violation then
    get stacked diagnostics pista = pg_exception_hint;
    if pista is distinct from 'ya_marcado' then raise; end if;
  end;
  p3 := public.marcar_recibido(b, 300, p2.creado_en);
  if p3.de <> b or p3.a <> a or p3.marcado_por <> a then raise exception 'El «me pagó» no quedó de B a A, marcado por A'; end if;
  begin
    perform public.deshacer_pago(p2.id);
    raise exception 'A deshizo un pago que marcó B';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.marcar_recibido(a, 100);
    raise exception 'A marcó que se pagó a sí misma';
  exception when invalid_parameter_value then null;
  end;
  -- De D, que salió del grupo, se puede marcar que le pagó (D ya no puede); pagarle a D, no
  perform public.marcar_recibido(d, 250);
  begin
    perform public.marcar_pagado(d, 250);
    raise exception 'A le pagó a alguien que salió del grupo';
  exception when invalid_parameter_value then null;
  end;
  execute 'reset role';
  execute como_usuario using ub;
  execute 'set local role authenticated';
  begin
    perform public.deshacer_pago(p3.id);
    raise exception 'B deshizo el «me pagó» que marcó A';
  exception when insufficient_privilege then null;
  end;
  perform public.deshacer_pago(p2.id);
  execute 'reset role';
  execute como_usuario using ua;
  execute 'set local role authenticated';
  perform public.deshacer_pago(p3.id);
  select count(*) into n from public.pagos where id in (p2.id, p3.id) and borrado_en is not null;
  if n <> 2 then raise exception 'B y A no pudieron deshacer lo que marcaron'; end if;
  -- Nadie escribe la tabla directo
  begin
    insert into public.pagos (de, a, monto) values (b, a, 100);
    raise exception 'A escribió un pago sin pasar por las funciones';
  exception when insufficient_privilege then null;
  end;

  -- Un pago que entra sin decir quién lo marcó (al recuperar una copia vieja) queda a nombre de quien transfirió;
  -- solo puede marcarlo quien paga o quien recibe
  execute 'reset role';
  insert into public.pagos (de, a, monto) values (b, c, 50) returning * into p2;
  if p2.marcado_por is distinct from b then raise exception 'El pago sin marcado_por no quedó a nombre de quien transfirió'; end if;
  begin
    insert into public.pagos (de, a, monto, marcado_por) values (b, c, 50, a);
    raise exception 'Quedó marcado un pago por alguien que no paga ni recibe';
  exception when check_violation then null;
  end;
  execute 'reset role';
  raise exception 'PRUEBAS-OK';
end
$$;
