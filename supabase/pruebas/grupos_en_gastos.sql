-- Prueba del grupo de un gasto (20261218000002_grupos_gastos.sql) y de los comprobantes en PDF
-- (20261218000001_comprobantes_pdf.sql): se elige entre los grupos de uno, el grupo no cambia la división ni quién ve
-- el gasto, y la app de antes (sin grupo) sigue anotando y cambiando.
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
  casa uuid;
  ajeno uuid;
  borrado uuid;
  malo uuid;
  con_grupo uuid;
  solo_de_a uuid;
  pagado_por_b uuid;
  mitades jsonb;
  g public.gastos;
  n int;
  suma int;
  como_usuario constant text := 'select set_config(''request.jwt.claims'', json_build_object(''sub'', $1, ''role'', ''authenticated'')::text, true)';
begin
  -- A y C están en «Casa de prueba»; B, en «Ajeno de prueba». Hay además un grupo borrado en el que estuvo A.
  insert into public.personas (correo) values ('grupo.a@example.com') returning id into a;
  insert into public.personas (correo) values ('grupo.b@example.com') returning id into b;
  insert into public.personas (correo) values ('grupo.c@example.com') returning id into c;
  insert into auth.users (id, email, aud, role) values
    (ua, 'grupo.a@example.com', 'authenticated', 'authenticated'),
    (ub, 'grupo.b@example.com', 'authenticated', 'authenticated'),
    (uc, 'grupo.c@example.com', 'authenticated', 'authenticated');
  insert into public.temas (nombre, creado_por) values ('Casa de prueba', a) returning id into casa;
  insert into public.temas (nombre, creado_por) values ('Ajeno de prueba', b) returning id into ajeno;
  insert into public.temas (nombre, creado_por, borrado_en) values ('Borrado de prueba', a, now()) returning id into borrado;
  insert into public.interesados (tema, persona) values (casa, a), (casa, c), (ajeno, b), (borrado, a) on conflict do nothing;
  mitades := jsonb_build_array(jsonb_build_object('persona', a, 'monto', 1500), jsonb_build_object('persona', b, 'monto', 1500));

  execute como_usuario using ua;
  execute 'set local role authenticated';

  -- Con grupo: lo guarda y la división es la misma
  g := public.anotar_gasto('Supermercado', 'comida', 3000, '2030-02-10', a, 'iguales', mitades, grupo => casa);
  con_grupo := g.id;
  if g.tema is distinct from casa then raise exception 'El gasto no guardó su grupo'; end if;
  select count(*), sum(monto) into n, suma from public.partes where gasto = g.id;
  if n <> 2 or suma <> 3000 then raise exception 'El grupo cambió la división: % partes que suman %', n, suma; end if;
  -- La app de antes no manda grupo
  g := public.anotar_gasto('Taxi', 'otro', 1000, '2030-02-10', a, 'solo', null);
  if g.tema is not null then raise exception 'Un gasto sin grupo quedó con uno'; end if;
  g := public.anotar_gasto('Solo de A', 'otro', 1000, '2030-02-10', a, 'solo', null, grupo => casa);
  solo_de_a := g.id;
  g := public.anotar_gasto('Lo pagó B', 'comida', 3000, '2030-02-11', b, 'iguales', mitades, grupo => casa);
  pagado_por_b := g.id;
  -- Ni un grupo en el que no está, ni uno borrado, ni uno que no existe
  foreach malo in array array[ajeno, borrado, gen_random_uuid()] loop
    begin
      perform public.anotar_gasto('En un grupo que no es suyo', 'otro', 1000, '2030-02-10', a, 'solo', null, grupo => malo);
      raise exception 'A anotó un gasto en un grupo que no puede elegir';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.cambiar_gasto(con_grupo, 'Supermercado', 'comida', 3000, '2030-02-10', a, 'iguales', mitades,
                                   grupo => malo, actualizar_grupo => true);
      raise exception 'A pasó un gasto a un grupo que no puede elegir';
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- Cambiar desde la app de antes (no dice nada del grupo) no lo saca
  g := public.cambiar_gasto(con_grupo, 'Supermercado', 'comida', 3000, '2030-02-10', a, 'iguales', mitades);
  if g.tema is distinct from casa then raise exception 'Cambiar desde la app de antes sacó el grupo'; end if;
  g := public.cambiar_gasto(con_grupo, 'Supermercado', 'comida', 3000, '2030-02-10', a, 'iguales', mitades, actualizar_grupo => true);
  if g.tema is not null then raise exception 'No se pudo sacar el grupo'; end if;
  g := public.cambiar_gasto(con_grupo, 'Supermercado', 'comida', 3000, '2030-02-10', a, 'iguales', mitades,
                            grupo => casa, actualizar_grupo => true);
  if g.tema is distinct from casa then raise exception 'No se pudo volver a poner el grupo'; end if;
  begin
    update public.gastos set tema = null where id = con_grupo;
    raise exception 'A cambió el grupo sin pasar por cambiar_gasto';
  exception when insufficient_privilege then null;
  end;

  -- B no está en «Casa de prueba», pero puede cambiar lo que pagó sin sacarle el grupo, o pasarlo a uno suyo
  execute 'reset role';
  execute como_usuario using ub;
  execute 'set local role authenticated';
  g := public.cambiar_gasto(pagado_por_b, 'Lo pagó B y lo cambió', 'comida', 3000, '2030-02-11', b, 'iguales', mitades,
                            grupo => casa, actualizar_grupo => true);
  if g.tema is distinct from casa then raise exception 'Al cambiarlo B, el gasto perdió su grupo'; end if;
  g := public.cambiar_gasto(pagado_por_b, 'Lo pagó B', 'comida', 3000, '2030-02-11', b, 'iguales', mitades,
                            grupo => ajeno, actualizar_grupo => true);
  if g.tema is distinct from ajeno then raise exception 'B no pudo pasar su gasto a un grupo suyo'; end if;

  -- El grupo no muestra nada: C está en «Casa de prueba» y no ve el gasto solo de A
  execute 'reset role';
  execute como_usuario using uc;
  execute 'set local role authenticated';
  select count(*) into n from public.gastos where id = solo_de_a;
  if n <> 0 then raise exception 'C ve un gasto solo de A porque están en el mismo grupo'; end if;

  -- Si el grupo desaparece, el gasto queda sin grupo
  execute 'reset role';
  delete from public.temas where id = casa;
  select count(*) into n from public.gastos where id in (con_grupo, solo_de_a) and tema is null;
  if n <> 2 then raise exception 'Los gastos de un grupo que ya no existe no quedaron sin grupo'; end if;

  -- Una sola anotar_gasto y una sola cambiar_gasto (con dos, la app de antes no sabría a cuál llamar); nadie revisa
  -- los grupos de otros
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname in ('anotar_gasto', 'cambiar_gasto');
  if n <> 2 then raise exception 'Hay % funciones anotar_gasto y cambiar_gasto', n; end if;
  if has_function_privilege('authenticated', 'public.puedo_etiquetar_gasto(uuid, uuid)', 'execute')
     or has_function_privilege('anon', 'public.puedo_etiquetar_gasto(uuid, uuid)', 'execute') then
    raise exception 'puedo_etiquetar_gasto se puede llamar desde fuera';
  end if;

  -- Los comprobantes: fotos y PDF, en el mismo lugar privado de siempre
  select count(*) into n from storage.buckets
   where id = 'boletas' and not public
     and allowed_mime_types @> array['image/jpeg', 'application/pdf'] and cardinality(allowed_mime_types) = 2;
  if n <> 1 then raise exception 'El lugar de los comprobantes no quedó privado y con fotos y PDF'; end if;
  raise exception 'PRUEBAS-OK';
end
$$;
