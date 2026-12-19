-- Prueba de los gastos en pesos (20261216000000_gastos_en_pesos.sql): el monto en dólares es el de esos pesos a ese
-- dólar, las partes exactas llevan sus pesos, la app de antes (sin pesos) sigue anotando y cambiando, y los permisos.
-- Corre en una sola transacción que termina con un error a propósito: si todo está bien, el mensaje es
-- "PRUEBAS-OK" y no queda nada guardado. Si algo falla, el mensaje dice qué.
-- Se corre con la Management API de Supabase (POST /v1/projects/<ref>/database/query) como postgres.
do $$
declare
  ua uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  a uuid;
  b uuid;
  g public.gastos;
  n int;
  como_usuario constant text := 'select set_config(''request.jwt.claims'', json_build_object(''sub'', $1, ''role'', ''authenticated'')::text, true)';
begin
  insert into public.personas (correo) values ('pesos.a@example.com') returning id into a;
  insert into public.personas (correo) values ('pesos.b@example.com') returning id into b;
  insert into auth.users (id, email, aud, role) values
    (ua, 'pesos.a@example.com', 'authenticated', 'authenticated'),
    (ub, 'pesos.b@example.com', 'authenticated', 'authenticated');
  execute como_usuario using ua;
  execute 'set local role authenticated';

  -- La app de antes no manda pesos: el gasto queda en dólares, como todos los de antes
  g := public.anotar_gasto('Cena en dólares', 'comida', 3000, '2030-02-10', a, 'iguales',
    jsonb_build_array(jsonb_build_object('persona', a, 'monto', 1500), jsonb_build_object('persona', b, 'monto', 1500)));
  if g.pesos is not null or g.dolar is not null or g.dolar_a_mano then
    raise exception 'Un gasto anotado sin pesos guardó pesos o dólar';
  end if;

  -- En pesos y partes iguales: $ 300.000 a $ 950,00 son 31.578,9 centavos, redondeado US$ 315,79; las partes no
  -- llevan pesos
  g := public.anotar_gasto('Cabaña en pesos', 'alojamiento', 31579, '2030-02-10', a, 'iguales',
    jsonb_build_array(jsonb_build_object('persona', a, 'monto', 15790), jsonb_build_object('persona', b, 'monto', 15789)),
    null, 300000, 950, false);
  if g.pesos is distinct from 300000 or g.dolar is distinct from 950.00 or g.dolar_a_mano then
    raise exception 'El gasto en pesos no guardó sus pesos y su dólar';
  end if;
  select count(*) into n from public.partes where gasto = g.id and pesos is not null;
  if n <> 0 then raise exception 'Las partes iguales de un gasto en pesos llevan pesos'; end if;
  -- Un monto que no es el de esos pesos a ese dólar no entra
  begin
    perform public.anotar_gasto('Cabaña mal', 'alojamiento', 31580, '2030-02-10', a, 'solo', null, null, 300000, 950, false);
    raise exception 'Se anotó un monto que no es el de esos pesos a ese dólar';
  exception when check_violation then null;
  end;
  begin
    perform public.anotar_gasto('Sin dólar', 'otro', 31579, '2030-02-10', a, 'solo', null, null, 300000, null, false);
    raise exception 'Se anotó un gasto en pesos sin el valor del dólar';
  exception when invalid_parameter_value then null;
  end;
  -- Medio centavo se redondea hacia arriba: $ 15 a $ 1.000,00 son 1,5 centavos, o sea 2 (1 no entra)
  perform public.anotar_gasto('Chicle', 'otro', 2, '2030-02-10', a, 'solo', null, null, 15, 1000, false);
  begin
    perform public.anotar_gasto('Chicle mal', 'otro', 1, '2030-02-10', a, 'solo', null, null, 15, 1000, false);
    raise exception 'Se anotó medio centavo redondeado hacia abajo';
  exception when check_violation then null;
  end;
  -- Con dólar pero sin pesos: queda en dólares
  g := public.anotar_gasto('Taxi', 'auto', 2500, '2030-02-10', a, 'solo', null, null, null, 950, true);
  if g.dolar is not null or g.dolar_a_mano then raise exception 'Un gasto sin pesos guardó el dólar o «a mano»'; end if;

  -- En pesos y montos exactos: cada parte lleva sus pesos ($ 100.000 + $ 50.000 a $ 1.000,00 son US$ 100 + US$ 50)
  g := public.anotar_gasto('Pasajes en pesos', 'otro', 15000, '2030-02-11', a, 'exactos',
    jsonb_build_array(jsonb_build_object('persona', a, 'monto', 10000, 'pesos', 100000),
                      jsonb_build_object('persona', b, 'monto', 5000, 'pesos', 50000)),
    null, 150000, 1000, true);
  if not g.dolar_a_mano then raise exception 'No quedó el dólar a mano'; end if;
  select count(*) into n from public.partes
   where gasto = g.id and ((persona = a and monto = 10000 and pesos = 100000) or (persona = b and monto = 5000 and pesos = 50000));
  if n <> 2 then raise exception 'Las partes exactas no guardaron sus pesos'; end if;
  begin
    perform public.anotar_gasto('Pasajes que no suman', 'otro', 15000, '2030-02-11', a, 'exactos',
      jsonb_build_array(jsonb_build_object('persona', a, 'monto', 10000, 'pesos', 100000),
                        jsonb_build_object('persona', b, 'monto', 5000, 'pesos', 49999)),
      null, 150000, 1000, false);
    raise exception 'Se anotaron partes en pesos que no suman los del gasto';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.anotar_gasto('Pasajes sin pesos', 'otro', 15000, '2030-02-11', a, 'exactos',
      jsonb_build_array(jsonb_build_object('persona', a, 'monto', 10000, 'pesos', 150000),
                        jsonb_build_object('persona', b, 'monto', 5000)),
      null, 150000, 1000, false);
    raise exception 'Se anotó una parte exacta sin sus pesos en un gasto en pesos';
  exception when invalid_parameter_value then null;
  end;

  -- Cambiar desde la app de antes (sin pesos): el gasto queda en dólares
  select * into g from public.gastos where titulo = 'Cabaña en pesos' and creado_por = a;
  g := public.cambiar_gasto(g.id, 'Cabaña en pesos', 'alojamiento', 31579, '2030-02-10', a, 'iguales',
    jsonb_build_array(jsonb_build_object('persona', a, 'monto', 15790), jsonb_build_object('persona', b, 'monto', 15789)));
  if g.pesos is not null or g.dolar is not null or g.dolar_a_mano then
    raise exception 'Cambiar desde la app de antes dejó los pesos';
  end if;
  -- Volver a pesos con el dólar a mano: $ 300.000 a $ 1.000,00 son US$ 300
  g := public.cambiar_gasto(g.id, 'Cabaña en pesos', 'alojamiento', 30000, '2030-02-10', a, 'iguales',
    jsonb_build_array(jsonb_build_object('persona', a, 'monto', 15000), jsonb_build_object('persona', b, 'monto', 15000)),
    300000, 1000, true);
  if g.pesos is distinct from 300000 or g.dolar is distinct from 1000.00 or not g.dolar_a_mano then
    raise exception 'Cambiar a pesos no guardó los pesos y el dólar a mano';
  end if;
  -- Los montos exactos en pesos que pasan a partes iguales dejan de llevar pesos
  select * into g from public.gastos where titulo = 'Pasajes en pesos' and creado_por = a;
  g := public.cambiar_gasto(g.id, 'Pasajes en pesos', 'otro', 15000, '2030-02-11', a, 'iguales',
    jsonb_build_array(jsonb_build_object('persona', a, 'monto', 7500), jsonb_build_object('persona', b, 'monto', 7500)),
    150000, 1000, true);
  select count(*) into n from public.partes where gasto = g.id and pesos is not null;
  if n <> 0 then raise exception 'Las partes iguales quedaron con pesos'; end if;
  -- Nadie cambia los pesos sin pasar por cambiar_gasto
  begin
    update public.gastos set pesos = 1 where id = g.id;
    raise exception 'A cambió los pesos sin pasar por cambiar_gasto';
  exception when insufficient_privilege then null;
  end;

  -- La tabla tampoco acepta, aunque se escriba directo, «a mano» sin pesos ni pesos sin su dólar
  execute 'reset role';
  begin
    insert into public.gastos (titulo, categoria, monto, fecha, pagado_por, division, creado_por, dolar_a_mano)
    values ('A mano sin pesos', 'otro', 100, '2030-02-12', a, 'solo', a, true);
    raise exception 'Quedó un gasto «a mano» sin pesos';
  exception when check_violation then null;
  end;
  begin
    insert into public.gastos (titulo, categoria, monto, fecha, pagado_por, division, creado_por, pesos)
    values ('Pesos sin dólar', 'otro', 100, '2030-02-12', a, 'solo', a, 95000);
    raise exception 'Quedó un gasto con pesos sin su dólar';
  exception when check_violation then null;
  end;

  -- Una sola anotar_gasto y una sola cambiar_gasto; las usa quien entró y no anon; guardar_partes, ninguno de los dos
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname in ('anotar_gasto', 'cambiar_gasto');
  if n <> 2 then raise exception 'Hay % funciones anotar_gasto y cambiar_gasto', n; end if;
  if not has_function_privilege('authenticated', 'public.anotar_gasto(text, text, int, date, uuid, text, jsonb, uuid, int, numeric, boolean, uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.cambiar_gasto(uuid, text, text, int, date, uuid, text, jsonb, int, numeric, boolean, uuid, boolean)', 'execute') then
    raise exception 'Quien entró no puede anotar ni cambiar gastos';
  end if;
  if has_function_privilege('anon', 'public.anotar_gasto(text, text, int, date, uuid, text, jsonb, uuid, int, numeric, boolean, uuid)', 'execute')
     or has_function_privilege('anon', 'public.cambiar_gasto(uuid, text, text, int, date, uuid, text, jsonb, int, numeric, boolean, uuid, boolean)', 'execute') then
    raise exception 'anon puede anotar o cambiar gastos';
  end if;
  if has_function_privilege('authenticated', 'public.guardar_partes(uuid, int, text, uuid, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.guardar_partes(uuid, int, text, uuid, jsonb)', 'execute') then
    raise exception 'guardar_partes se puede llamar desde fuera';
  end if;
  raise exception 'PRUEBAS-OK';
end
$$;
