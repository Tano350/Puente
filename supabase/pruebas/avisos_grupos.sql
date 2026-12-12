-- Prueba del aviso "Diego te sumó a Casa Palo Alto" (tipo 'grupo', 20261213010000_aviso_te_sumaron_a_un_grupo.sql):
-- a quién le llega cuando otra persona lo suma a un grupo, con qué datos y cuándo sale; que no llegue a quien se suma
-- solo ni a quien crea el grupo; que "Deshacer" y salir del grupo borren el que esperaba salir; la preferencia
-- 'cambios', los avisos en pausa, y que los demás avisos sigan encolándose con la firma nueva de encolar_aviso. Que
-- el aviso sobre al mandarlo (grupo borrado, ya no estás) lo decide la función (mensajes.ts); aquí solo se revisa la
-- cola.
-- Corre en una sola transacción que termina con un error a propósito: si todo está bien, el mensaje es
-- "PRUEBAS-OK" y no queda nada guardado (tampoco sale ningún pedido a la función: pg_net solo manda lo que se guarda).
-- Se corre con la Management API de Supabase (POST /v1/projects/<ref>/database/query) como postgres, después de
-- aplicar 20261213000000_grupos.sql y 20261213010000_aviso_te_sumaron_a_un_grupo.sql.
-- Las fechas son de 2030 para no cruzarse con las de verdad.
do $$
declare
  u_diego uuid := gen_random_uuid();
  u_sofia uuid := gen_random_uuid();
  u_josefa uuid := gen_random_uuid();
  u_martina uuid := gen_random_uuid();
  diego uuid;
  sofia uuid;
  josefa uuid;
  martina uuid;
  vicente uuid;
  tomas uuid;
  casa uuid;
  la uuid;
  borrable uuid;
  ev uuid;
  k1 uuid;
  t1 uuid;
  p1 public.pagos;
  n int;
  quienes uuid[];
  aviso public.avisos;
  como_usuario constant text := 'select set_config(''request.jwt.claims'', json_build_object(''sub'', $1, ''role'', ''authenticated'')::text, true)';
begin
  -- Diego crea los grupos. Josefa administra. Vicente apagó los cambios (con eso, también "te sumó a un grupo").
  -- Tomás no activó los avisos en ningún dispositivo. Los demás tienen uno. Los grupos se llaman «Prueba …» para no
  -- chocar con los de verdad.
  insert into public.personas (correo, nombre, llega, vuelve) values ('prueba.diego@example.com', 'Diego', '2030-01-05', '2030-01-30') returning id into diego;
  insert into public.personas (correo, nombre, llega, vuelve) values ('prueba.sofia@example.com', 'Sofía', '2030-01-05', '2030-01-30') returning id into sofia;
  insert into public.personas (correo, nombre, administra, llega, vuelve) values ('prueba.josefa@example.com', 'Josefa', true, '2030-01-05', '2030-01-30') returning id into josefa;
  insert into public.personas (correo, nombre, llega, vuelve) values ('prueba.martina@example.com', 'Martina', '2030-01-05', '2030-01-30') returning id into martina;
  insert into public.personas (correo, nombre, llega, vuelve, avisos) values ('prueba.vicente@example.com', 'Vicente', '2030-01-05', '2030-01-30', '{"cambios": false}') returning id into vicente;
  insert into public.personas (correo, nombre, llega, vuelve) values ('prueba.tomas@example.com', 'Tomás', '2030-01-05', '2030-01-30') returning id into tomas;
  insert into auth.users (id, email, aud, role) values
    (u_diego, 'prueba.diego@example.com', 'authenticated', 'authenticated'),
    (u_sofia, 'prueba.sofia@example.com', 'authenticated', 'authenticated'),
    (u_josefa, 'prueba.josefa@example.com', 'authenticated', 'authenticated'),
    (u_martina, 'prueba.martina@example.com', 'authenticated', 'authenticated');
  insert into public.suscripciones (endpoint, persona, p256dh, auth)
  select 'https://push.example.com/' || x.id, x.id, 'llave-de-prueba', 'secreto-de-prueba'
    from unnest(array[diego, sofia, josefa, martina, vicente]) as x(id);

  -- ---------- La preferencia ----------
  if public.quiere_aviso(vicente, 'grupo') or public.quiere_aviso(vicente, 'sumado') then
    raise exception 'Vicente apagó los cambios y quiere_aviso dice que quiere "te sumó"';
  end if;
  if not public.quiere_aviso(vicente, 'tarea') or not public.quiere_aviso(vicente, 'eventos') or not public.quiere_aviso(martina, 'grupo') then
    raise exception 'La preferencia de cambios apagó otra cosa, o le faltó la clave a alguien y no contó como encendida';
  end if;
  if public.quiere_aviso(tomas, 'grupo') then raise exception 'Tomás no tiene dispositivos y quiere_aviso dice que sí'; end if;

  -- ---------- Crear el grupo o sumarse solo no avisa ----------
  execute como_usuario using u_diego;
  execute 'set local role authenticated';
  casa := (public.crear_tema('Prueba Casa Palo Alto', 'Los de la casa')).id;
  la := (public.crear_tema('Prueba Los Ángeles')).id;
  borrable := (public.crear_tema('Prueba Borrable')).id;
  -- La app no ve los avisos ni los puede encolar
  begin
    perform count(*) from public.avisos;
    raise exception 'Alguien de Puente pudo leer la tabla de avisos';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.encolar_aviso(martina, 'grupo', tema => casa);
    raise exception 'Alguien de Puente pudo encolar un aviso de grupo a mano';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  execute como_usuario using u_sofia;
  execute 'set local role authenticated';
  perform public.me_interesa(casa);
  execute 'reset role';
  select count(*) into n from public.avisos v where v.tipo = 'grupo' and v.tema in (casa, la, borrable);
  if n <> 0 then raise exception 'Crear los grupos o sumarse solo dejó % avisos', n; end if;

  -- ---------- Diego suma a otros ----------
  -- Suma a Sofía (ya estaba), Martina, Vicente (apagó los cambios) y Tomás (sin dispositivos): le llega solo a Martina
  execute como_usuario using u_diego;
  execute 'set local role authenticated';
  perform public.sumar_a_tema(casa, array[sofia, martina, vicente, tomas]);
  execute 'reset role';
  select array_agg(v.persona order by v.persona) into quienes from public.avisos v where v.tipo = 'grupo' and v.tema = casa;
  if quienes is distinct from array[martina] then raise exception 'Sumar a Casa avisó a % (esperaba solo a Martina)', quienes; end if;
  select * into aviso from public.avisos v where v.tipo = 'grupo' and v.tema = casa and v.persona = martina;
  if aviso.datos ->> 'quien' is distinct from diego::text or aviso.evento is not null or aviso.tarea is not null then
    raise exception 'El aviso de grupo no dice que fue Diego, o trae otra cosa: %', to_jsonb(aviso);
  end if;
  if aviso.sale_en <> aviso.creado_en + interval '10 seconds' or aviso.enviado_en is not null or aviso.intentos <> 0 then
    raise exception 'El aviso de grupo no quedó esperando sus 10 segundos para "Deshacer": %', to_jsonb(aviso);
  end if;

  -- "Deshacer" lo borra antes de que salga; volver a sumarla deja uno solo
  execute como_usuario using u_diego;
  execute 'set local role authenticated';
  perform public.deshacer_sumar(casa, array[martina]);
  execute 'reset role';
  select count(*) into n from public.avisos v where v.tipo = 'grupo' and v.persona = martina;
  if n <> 0 then raise exception '"Deshacer" dejó % avisos de grupo para Martina', n; end if;
  execute como_usuario using u_diego;
  execute 'set local role authenticated';
  perform public.sumar_a_tema(casa, array[martina]);
  execute 'reset role';
  select count(*) into n from public.avisos v where v.tipo = 'grupo' and v.tema = casa and v.persona = martina;
  if n <> 1 then raise exception 'Volver a sumar a Martina le dejó % avisos (esperaba 1)', n; end if;

  -- Josefa (administra, no está en Los Ángeles) suma a Martina ahí: el aviso dice que fue Josefa
  execute como_usuario using u_josefa;
  execute 'set local role authenticated';
  perform public.sumar_a_tema(la, array[martina]);
  -- Josefa se suma a sí misma: no se avisa
  perform public.sumar_a_tema(la, array[josefa]);
  execute 'reset role';
  select count(*) into n from public.avisos v where v.tipo = 'grupo' and v.tema = la and v.persona = martina and v.datos ->> 'quien' = josefa::text;
  if n <> 1 then raise exception 'Martina recibió % avisos de Los Ángeles diciendo que fue Josefa (esperaba 1)', n; end if;
  select count(*) into n from public.avisos v where v.persona = josefa;
  if n <> 0 then raise exception 'Josefa se sumó sola y recibió % avisos', n; end if;

  -- Martina sale de Casa antes de que salga: se borra ese, no el de Los Ángeles
  execute como_usuario using u_martina;
  execute 'set local role authenticated';
  perform public.ya_no_me_interesa(casa);
  execute 'reset role';
  select count(*) into n from public.avisos v where v.tipo = 'grupo' and v.tema = casa and v.persona = martina;
  if n <> 0 then raise exception 'Salir de Casa dejó % avisos de Casa para Martina', n; end if;
  select count(*) into n from public.avisos v where v.tipo = 'grupo' and v.tema = la and v.persona = martina;
  if n <> 1 then raise exception 'Salir de Casa borró el aviso de Los Ángeles'; end if;

  -- Si ya había uno esperando (por ejemplo, porque no se pudo borrar), sumarla otra vez deja uno solo, el nuevo
  insert into public.avisos (persona, tipo, tema, datos) values (martina, 'grupo', casa, jsonb_build_object('quien', josefa));
  execute como_usuario using u_diego;
  execute 'set local role authenticated';
  perform public.sumar_a_tema(casa, array[martina]);
  execute 'reset role';
  select count(*) into n from public.avisos v
   where v.tipo = 'grupo' and v.tema = casa and v.persona = martina and v.datos ->> 'quien' = diego::text;
  if n <> 1 or (select count(*) from public.avisos v where v.tipo = 'grupo' and v.tema = casa and v.persona = martina) <> 1 then
    raise exception 'Sumar a Martina con un aviso esperando no dejó uno solo, el de Diego';
  end if;

  -- El que ya salió no se borra al salir del grupo (queda el registro de lo enviado)
  update public.avisos v set enviado_en = now(), intentos = 1 where v.tipo = 'grupo' and v.tema = casa and v.persona = martina;
  execute como_usuario using u_martina;
  execute 'set local role authenticated';
  perform public.ya_no_me_interesa(casa);
  execute 'reset role';
  select count(*) into n from public.avisos v where v.tipo = 'grupo' and v.tema = casa and v.persona = martina and v.enviado_en is not null;
  if n <> 1 then raise exception 'Salir del grupo borró el aviso que ya había salido'; end if;

  -- Un aviso de grupo sin el grupo no se puede guardar
  begin
    insert into public.avisos (persona, tipo) values (martina, 'grupo');
    raise exception 'Se guardó un aviso de grupo sin el grupo';
  exception when check_violation then null;
  end;

  -- ---------- Con los avisos en pausa no se encola nada ----------
  execute como_usuario using u_diego;
  execute 'set local role authenticated';
  perform set_config('puente.sin_avisos', 'si', true);
  perform public.sumar_a_tema(casa, array[martina]);
  perform set_config('puente.sin_avisos', '', true);
  execute 'reset role';
  select count(*) into n from public.avisos v where v.tipo = 'grupo' and v.tema = casa and v.persona = martina and v.enviado_en is null;
  if n <> 0 then raise exception 'Sumar a Martina en pausa dejó % avisos', n; end if;

  -- ---------- Si se borra el grupo de verdad, sus avisos se van con él ----------
  execute como_usuario using u_diego;
  execute 'set local role authenticated';
  perform public.sumar_a_tema(borrable, array[sofia]);
  execute 'reset role';
  select count(*) into n from public.avisos v where v.tipo = 'grupo' and v.tema = borrable;
  if n <> 1 then raise exception 'Sumar a Sofía a Borrable dejó % avisos (esperaba 1)', n; end if;
  delete from public.temas where id = borrable;
  select count(*) into n from public.avisos v where v.tema = borrable;
  if n <> 0 then raise exception 'Borrar el grupo de verdad dejó % avisos', n; end if;

  -- ---------- Los avisos de antes siguen con la firma nueva de encolar_aviso ----------
  execute como_usuario using u_diego;
  execute 'set local role authenticated';
  p1 := public.marcar_pagado(sofia, 1000);
  insert into public.contactos (nombre, responsable) values ('Contacto para Sofía', sofia) returning id into k1;
  t1 := (public.crear_tarea('Para Sofía', false, false, array[sofia])).id;
  insert into public.eventos (titulo, inicio, fin, modo, organizador)
  values ('Cena de la casa', '2030-01-12 03:00Z', '2030-01-12 05:00Z', 'cerrado', diego) returning id into ev;
  perform public.sumar_a_evento(ev, sofia);
  execute 'reset role';
  select count(*) into n from public.avisos v where v.pago = p1.id and v.persona = sofia and v.tipo = 'pago';
  if n <> 1 then raise exception 'Sofía recibió % avisos del pago de Diego (esperaba 1)', n; end if;
  select count(*) into n from public.avisos v where v.contacto = k1 and v.persona = sofia and v.tipo = 'contacto';
  if n <> 1 then raise exception 'Sofía recibió % avisos del contacto asignado (esperaba 1)', n; end if;
  select count(*) into n from public.avisos v where v.tarea = t1 and v.persona = sofia and v.tipo = 'tarea';
  if n <> 1 then raise exception 'Sofía recibió % avisos de la tarea asignada (esperaba 1)', n; end if;
  select count(*) into n from public.avisos v where v.evento = ev and v.persona = sofia and v.tipo = 'sumado' and v.datos ->> 'quien' = diego::text;
  if n <> 1 then raise exception 'Sofía recibió % avisos de "te sumó" al evento (esperaba 1)', n; end if;
  -- Ninguno de estos lleva grupo
  select count(*) into n from public.avisos v
   where v.tema is not null and v.tipo <> 'grupo' and v.persona in (diego, sofia, josefa, martina);
  if n <> 0 then raise exception 'Hay % avisos que no son de grupo con un grupo', n; end if;

  -- Nunca a quien apagó los cambios ni a quien no tiene dispositivos
  select count(*) into n from public.avisos v where v.persona in (vicente, tomas);
  if n <> 0 then raise exception 'Hay % avisos para Vicente o Tomás', n; end if;

  raise exception 'PRUEBAS-OK';
end
$$;
