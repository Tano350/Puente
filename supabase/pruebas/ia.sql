-- Prueba de Claude y ChatGPT: con un pase de una app conectada (claim client_id), quien administra no administra,
-- pero sigue siendo ella misma. Sin client_id (la app), todo sigue igual.
-- Corre en una sola transacción que termina con un error a propósito: si todo está bien, el mensaje es
-- "PRUEBAS-OK" y no queda nada guardado. Si algo falla, el mensaje dice qué.
-- Se corre con la Management API de Supabase (POST /v1/projects/<ref>/database/query) como postgres, después de
-- aplicar 20261214000000_ia_sin_administrar.sql.
do $$
declare
  u_josefa uuid := gen_random_uuid();
  josefa uuid;
  como_app constant text := 'select set_config(''request.jwt.claims'', json_build_object(''sub'', $1, ''role'', ''authenticated'')::text, true)';
  como_ia constant text := 'select set_config(''request.jwt.claims'', json_build_object(''sub'', $1, ''role'', ''authenticated'', ''client_id'', ''prueba-claude'')::text, true)';
  fallo boolean;
begin
  insert into public.personas (correo, nombre, administra, llega, vuelve)
    values ('prueba.josefa@example.com', 'Josefa', true, '2030-01-05', '2030-01-30') returning id into josefa;
  insert into auth.users (id, email, aud, role) values (u_josefa, 'prueba.josefa@example.com', 'authenticated', 'authenticated');
  update public.personas set usuario = u_josefa where id = josefa and usuario is null;

  -- Desde la app: administra
  execute como_app using u_josefa;
  execute 'set local role authenticated';
  if not public.administro() then raise exception 'Desde la app, Josefa debería administrar'; end if;
  if public.mi_persona() is distinct from josefa then raise exception 'Desde la app, mi_persona() no es Josefa'; end if;
  execute 'reset role';

  -- Desde Claude: es Josefa, pero no administra
  execute como_ia using u_josefa;
  execute 'set local role authenticated';
  if public.administro() then raise exception 'Con client_id, Josefa no debería administrar'; end if;
  if public.mi_persona() is distinct from josefa then raise exception 'Con client_id, mi_persona() no es Josefa'; end if;
  -- Invitar es de quien administra: se rechaza
  fallo := false;
  begin
    perform public.invitar('prueba.nadie@example.com');
  exception when insufficient_privilege then
    fallo := true;
  end;
  if not fallo then raise exception 'Con client_id, Josefa pudo invitar'; end if;
  execute 'reset role';

  perform set_config('request.jwt.claims', '', true);
  raise exception 'PRUEBAS-OK';
end;
$$;
