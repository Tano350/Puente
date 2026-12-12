-- Prueba de Grupos (20261213000000_grupos.sql): tareas con grupo (crear, cambiar como la app publicada y como la nueva,
-- personales, grupos borrados, el check personal_sin_grupo), «Sumar a alguien» (sumar_a_tema: quién puede, a quién,
-- qué devuelve y qué anota), «Deshacer» (deshacer_sumar: solo lo que sumó esa persona y dentro del minuto), que
-- crear_tema y me_interesa no anoten sumado_por, los mensajes con «grupo», los permisos de las funciones nuevas y la
-- copia diaria con las columnas nuevas.
-- Corre en una sola transacción que termina con un error a propósito: si todo está bien, el mensaje es
-- "PRUEBAS-OK" y no queda nada guardado. Si algo falla, el mensaje dice qué.
-- Se corre con la Management API de Supabase (POST /v1/projects/<ref>/database/query) como postgres, después de
-- aplicar 20261213000000_grupos.sql.
-- Las fechas son de 2030 para no cruzarse con las de verdad.
do $$
declare
  u_diego uuid := gen_random_uuid();
  u_sofia uuid := gen_random_uuid();
  u_josefa uuid := gen_random_uuid();
  u_martina uuid := gen_random_uuid();
  u_andres uuid := gen_random_uuid();
  diego uuid;
  sofia uuid;
  josefa uuid;
  martina uuid;
  andres uuid;
  tomas uuid;
  casa public.temas;
  la public.temas;
  viejo public.temas;
  efimero public.temas;
  t public.tareas;
  t1 uuid;
  t2 uuid;
  tp uuid;
  tid uuid := gen_random_uuid();
  sumados uuid[];
  esperados uuid[];
  n int;
  h text;
  m text;
  restriccion text;
  dia constant date := '2099-01-02';
  como_usuario constant text := 'select set_config(''request.jwt.claims'', json_build_object(''sub'', $1, ''role'', ''authenticated'')::text, true)';
begin
  -- Diego crea los grupos. Josefa administra. Tomás no tiene cuenta todavía (no entra, pero lo pueden sumar). A Andrés
  -- lo sacan de Puente más adelante. Los grupos se llaman «Prueba …» para no chocar con los de verdad.
  insert into public.personas (correo, nombre, llega, vuelve) values ('prueba.diego@example.com', 'Diego', '2030-01-05', '2030-01-30') returning id into diego;
  insert into public.personas (correo, nombre, llega, vuelve) values ('prueba.sofia@example.com', 'Sofía', '2030-01-05', '2030-01-30') returning id into sofia;
  insert into public.personas (correo, nombre, administra, llega, vuelve) values ('prueba.josefa@example.com', 'Josefa', true, '2030-01-05', '2030-01-30') returning id into josefa;
  insert into public.personas (correo, nombre, llega, vuelve) values ('prueba.martina@example.com', 'Martina', '2030-01-05', '2030-01-30') returning id into martina;
  insert into public.personas (correo, nombre, llega, vuelve) values ('prueba.andres@example.com', 'Andrés', '2030-01-05', '2030-01-30') returning id into andres;
  insert into public.personas (correo, nombre, llega, vuelve) values ('prueba.tomas@example.com', 'Tomás', '2030-01-05', '2030-01-30') returning id into tomas;
  insert into auth.users (id, email, aud, role) values
    (u_diego, 'prueba.diego@example.com', 'authenticated', 'authenticated'),
    (u_sofia, 'prueba.sofia@example.com', 'authenticated', 'authenticated'),
    (u_josefa, 'prueba.josefa@example.com', 'authenticated', 'authenticated'),
    (u_martina, 'prueba.martina@example.com', 'authenticated', 'authenticated'),
    (u_andres, 'prueba.andres@example.com', 'authenticated', 'authenticated');

  -- ---------- Las funciones: sin firmas viejas, con search_path vacío y solo para quien entró ----------
  select count(*) into n from pg_catalog.pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname in ('crear_tarea', 'cambiar_tarea');
  if n <> 2 then raise exception 'Quedan % versiones de crear_tarea y cambiar_tarea (esperaba una de cada una)', n; end if;
  select count(*) into n from pg_catalog.pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('crear_tarea', 'cambiar_tarea', 'sumar_a_tema', 'deshacer_sumar')
     and p.prosecdef and p.proconfig @> array['search_path=""'];
  if n <> 4 then raise exception 'Solo % de las 4 funciones nuevas son security definer con search_path vacío', n; end if;
  if has_function_privilege('anon', 'public.sumar_a_tema(uuid, uuid[])', 'execute')
     or has_function_privilege('anon', 'public.deshacer_sumar(uuid, uuid[])', 'execute')
     or has_function_privilege('anon', 'public.crear_tarea(text, boolean, boolean, uuid[], text, date, uuid, uuid)', 'execute')
     or has_function_privilege('anon', 'public.cambiar_tarea(uuid, text, boolean, boolean, uuid[], text, date, uuid, boolean)', 'execute') then
    raise exception 'Alguien sin sesión puede llamar a las funciones de grupos';
  end if;
  if not (has_function_privilege('authenticated', 'public.sumar_a_tema(uuid, uuid[])', 'execute')
          and has_function_privilege('authenticated', 'public.deshacer_sumar(uuid, uuid[])', 'execute')
          and has_function_privilege('authenticated', 'public.crear_tarea(text, boolean, boolean, uuid[], text, date, uuid, uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.cambiar_tarea(uuid, text, boolean, boolean, uuid[], text, date, uuid, boolean)', 'execute')) then
    raise exception 'La app no puede llamar a las funciones de grupos';
  end if;

  -- ---------- Diego crea los grupos ----------
  execute como_usuario using u_diego;
  execute 'set local role authenticated';
  casa := public.crear_tema('Prueba Casa Palo Alto', 'Los de la casa');
  la := public.crear_tema('Prueba Los Ángeles');
  viejo := public.crear_tema('Prueba Viejo');
  efimero := public.crear_tema('Prueba Efímero');
  perform public.borrar_tema(viejo.id);
  -- Quien crea el grupo queda dentro sin sumado_por
  select count(*) into n from public.interesados where tema = casa.id and persona = diego and sumado_por is null;
  if n <> 1 then raise exception 'crear_tema no dejó a Diego en el grupo con sumado_por vacío'; end if;

  -- ---------- Tareas con grupo ----------
  t := public.crear_tarea('Comprar café', false, false, array[diego, sofia], tema => casa.id);
  t1 := t.id;
  if t.tema is distinct from casa.id then raise exception 'crear_tarea no guardó el grupo: %', to_jsonb(t); end if;
  -- Como la llama la app publicada (por nombre, sin tema): queda sin grupo
  t := public.crear_tarea(titulo => 'Sin grupo', cada_uno => false, personal => false, personas => array[sofia], notas => null, para => null, id => tid);
  if t.id <> tid or t.tema is not null then raise exception 'crear_tarea sin tema no quedó sin grupo: %', to_jsonb(t); end if;
  -- Una personal ignora el grupo, aunque sea uno borrado
  t := public.crear_tarea('Mía', false, true, '{}'::uuid[], tema => casa.id);
  tp := t.id;
  if t.tema is not null or not t.personal then raise exception 'Una tarea personal quedó con grupo: %', to_jsonb(t); end if;
  t := public.crear_tarea('Mía también', false, true, '{}'::uuid[], tema => viejo.id);
  if t.tema is not null then raise exception 'Una personal con un grupo borrado quedó con grupo'; end if;
  -- Un grupo borrado, o que no existe, no se elige
  begin
    perform public.crear_tarea('Del viejo', false, false, '{}'::uuid[], tema => viejo.id);
    raise exception 'Se creó una tarea para un grupo borrado';
  exception when invalid_parameter_value then
    get stacked diagnostics h = pg_exception_hint, m = message_text;
    if h is distinct from 'grupo' or m <> 'Ese grupo ya no está.' then raise exception 'Una tarea de un grupo borrado dio "%" (motivo "%")', m, h; end if;
  end;
  begin
    perform public.crear_tarea('De ninguno', false, false, '{}'::uuid[], tema => gen_random_uuid());
    raise exception 'Se creó una tarea para un grupo que no existe';
  exception when invalid_parameter_value then
    get stacked diagnostics h = pg_exception_hint;
    if h is distinct from 'grupo' then raise exception 'Una tarea de un grupo que no existe dio el motivo "%"', h; end if;
  end;

  -- Cambiar como la app publicada (por nombre, sin tema ni cambia_tema): el grupo se conserva
  t := public.cambiar_tarea(tarea => t1, titulo => 'Comprar café y té', cada_uno => false, personal => false,
    personas => array[diego, sofia], notas => null, para => '2030-01-10');
  if t.tema is distinct from casa.id or t.titulo <> 'Comprar café y té' then
    raise exception 'cambiar_tarea sin cambia_tema le cambió el grupo: %', to_jsonb(t);
  end if;
  -- Sin cambia_tema, un tema suelto no cambia nada
  t := public.cambiar_tarea(t1, 'Comprar café', false, false, array[diego, sofia], tema => la.id);
  if t.tema is distinct from casa.id then raise exception 'cambiar_tarea cambió el grupo sin cambia_tema'; end if;
  -- Con cambia_tema lo cambia, o lo saca
  t := public.cambiar_tarea(t1, 'Comprar café', false, false, array[diego, sofia], tema => la.id, cambia_tema => true);
  if t.tema is distinct from la.id then raise exception 'cambiar_tarea con cambia_tema no cambió el grupo'; end if;
  t := public.cambiar_tarea(t1, 'Comprar café', false, false, array[diego, sofia], cambia_tema => true);
  if t.tema is not null then raise exception 'cambiar_tarea con cambia_tema y sin tema no le sacó el grupo'; end if;
  -- Pasarla a personal le saca el grupo (con cambia_tema o sin él)
  t := public.cambiar_tarea(t1, 'Comprar café', false, false, array[diego, sofia], tema => casa.id, cambia_tema => true);
  t := public.cambiar_tarea(t1, 'Comprar café', false, true, array[diego]);
  if t.tema is not null or not t.personal then raise exception 'Pasarla a personal no le sacó el grupo: %', to_jsonb(t); end if;
  t := public.cambiar_tarea(t1, 'Comprar café', false, true, array[diego], tema => casa.id, cambia_tema => true);
  if t.tema is not null then raise exception 'Una personal quedó con grupo al cambiarla'; end if;
  -- El grupo que ya tenía se conserva aunque se haya borrado; a otro borrado no se cambia
  t := public.crear_tarea('Del efímero', false, false, array[sofia], tema => efimero.id);
  t2 := t.id;
  perform public.borrar_tema(efimero.id);
  t := public.cambiar_tarea(t2, 'Del efímero', false, false, array[sofia, martina]);
  if t.tema is distinct from efimero.id then raise exception 'Cambiar la tarea le sacó el grupo borrado que ya tenía'; end if;
  t := public.cambiar_tarea(t2, 'Del efímero', false, false, array[sofia], tema => efimero.id, cambia_tema => true);
  if t.tema is distinct from efimero.id then raise exception 'Mandar el mismo grupo borrado no lo conservó'; end if;
  begin
    perform public.cambiar_tarea(t2, 'Del efímero', false, false, array[sofia], tema => viejo.id, cambia_tema => true);
    raise exception 'Se cambió una tarea a un grupo borrado';
  exception when invalid_parameter_value then
    get stacked diagnostics h = pg_exception_hint;
    if h is distinct from 'grupo' then raise exception 'Cambiar a un grupo borrado dio el motivo "%"', h; end if;
  end;
  if (select x.tema from public.tareas x where x.id = t2) is distinct from efimero.id then
    raise exception 'El intento de cambiar a un grupo borrado cambió la tarea';
  end if;
  -- Quien no la creó ni administra no la cambia (tampoco el grupo)
  execute 'reset role';
  execute como_usuario using u_sofia;
  execute 'set local role authenticated';
  begin
    perform public.cambiar_tarea(t2, 'Del efímero', false, false, array[sofia], tema => casa.id, cambia_tema => true);
    raise exception 'Sofía cambió el grupo de una tarea de Diego';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- Una personal nunca lleva grupo, ni escrita directo en la tabla
  begin
    update public.tareas set tema = casa.id where id = tp;
    raise exception 'Una tarea personal quedó con grupo escribiendo en la tabla';
  exception when check_violation then
    get stacked diagnostics restriccion = constraint_name;
    if restriccion is distinct from 'personal_sin_grupo' then raise exception 'La personal con grupo chocó con "%"', restriccion; end if;
  end;

  -- ---------- «Sumar a alguien» ----------
  -- Diego (está en Casa) suma a Sofía y Martina. Él ya estaba y Sofía va repetida: devuelve solo a las dos nuevas.
  execute como_usuario using u_diego;
  execute 'set local role authenticated';
  sumados := public.sumar_a_tema(casa.id, array[sofia, martina, diego, sofia]);
  select array_agg(x order by x) into sumados from unnest(sumados) x;
  select array_agg(x order by x) into esperados from unnest(array[sofia, martina]) x;
  if sumados is distinct from esperados then raise exception 'sumar_a_tema devolvió % (esperaba Sofía y Martina)', sumados; end if;
  select count(*) into n from public.interesados where tema = casa.id and persona in (sofia, martina) and sumado_por = diego;
  if n <> 2 then raise exception 'sumar_a_tema no anotó que Diego sumó a Sofía y Martina'; end if;
  if exists (select 1 from public.interesados where tema = casa.id and persona = diego and sumado_por is not null) then
    raise exception 'Sumar a quien ya estaba le cambió sumado_por';
  end if;
  -- Repetir no suma a nadie (y una lista vacía tampoco)
  sumados := public.sumar_a_tema(casa.id, array[sofia]);
  if cardinality(sumados) <> 0 then raise exception 'Sumar otra vez a Sofía devolvió %', sumados; end if;
  sumados := public.sumar_a_tema(casa.id, null);
  if sumados is distinct from '{}'::uuid[] then raise exception 'Sumar a nadie devolvió %', sumados; end if;
  -- A un grupo borrado no se suma a nadie
  begin
    perform public.sumar_a_tema(viejo.id, array[sofia]);
    raise exception 'Se sumó a alguien a un grupo borrado';
  exception when no_data_found then
    get stacked diagnostics h = pg_exception_hint, m = message_text;
    if h is distinct from 'no_esta' or m <> 'Ese grupo ya no está.' then raise exception 'Sumar a un grupo borrado dio "%" (motivo "%")', m, h; end if;
  end;
  execute 'reset role';

  -- Sofía, a quien sumaron, también suma (a Tomás, que no tiene cuenta todavía)
  execute como_usuario using u_sofia;
  execute 'set local role authenticated';
  sumados := public.sumar_a_tema(casa.id, array[tomas]);
  if sumados is distinct from array[tomas] then raise exception 'Sofía no pudo sumar a Tomás: %', sumados; end if;
  execute 'reset role';

  -- Martina no está en Los Ángeles: no suma a nadie ahí
  execute como_usuario using u_martina;
  execute 'set local role authenticated';
  begin
    perform public.sumar_a_tema(la.id, array[sofia]);
    raise exception 'Martina sumó a alguien a un grupo en el que no está';
  exception when insufficient_privilege then
    get stacked diagnostics h = pg_exception_hint, m = message_text;
    if h is distinct from 'no_estas' or m <> 'Solo los del grupo pueden sumar a otros.' then
      raise exception 'Sumar sin estar en el grupo dio "%" (motivo "%")', m, h;
    end if;
  end;
  execute 'reset role';

  -- Josefa administra: suma a Martina a Los Ángeles sin estar en él
  execute como_usuario using u_josefa;
  execute 'set local role authenticated';
  sumados := public.sumar_a_tema(la.id, array[martina]);
  if sumados is distinct from array[martina] then raise exception 'Quien administra no pudo sumar a Martina: %', sumados; end if;
  if exists (select 1 from public.interesados where tema = la.id and persona = josefa) then
    raise exception 'Sumar a otra persona dejó a Josefa en el grupo';
  end if;
  if not exists (select 1 from public.interesados where tema = la.id and persona = martina and sumado_por = josefa) then
    raise exception 'No quedó anotado que Josefa sumó a Martina';
  end if;
  execute 'reset role';

  -- A quien salió de Puente no se suma; y quien salió no suma a nadie
  update public.personas set sacada_en = now() where id = andres;
  execute como_usuario using u_diego;
  execute 'set local role authenticated';
  begin
    perform public.sumar_a_tema(casa.id, array[andres]);
    raise exception 'Se sumó a un grupo a quien ya no está en Puente';
  exception when invalid_parameter_value then
    get stacked diagnostics h = pg_exception_hint;
    if h is distinct from 'persona' then raise exception 'Sumar a quien salió dio el motivo "%"', h; end if;
  end;
  execute 'reset role';
  execute como_usuario using u_andres;
  execute 'set local role authenticated';
  begin
    perform public.sumar_a_tema(casa.id, array[josefa]);
    raise exception 'Quien ya no está en Puente sumó a alguien';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  -- Sin sesión, ni sumar ni deshacer
  execute 'set local role anon';
  begin
    perform public.sumar_a_tema(casa.id, array[josefa]);
    raise exception 'Alguien sin sesión sumó a alguien';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.deshacer_sumar(casa.id, array[sofia]);
    raise exception 'Alguien sin sesión llamó a deshacer_sumar';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  -- Las tablas siguen sin escribirse directo
  execute como_usuario using u_diego;
  execute 'set local role authenticated';
  begin
    insert into public.interesados (tema, persona, sumado_por) values (la.id, sofia, diego);
    raise exception 'Diego escribió directo en interesados';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.tareas set tema = la.id where id = t2;
    raise exception 'Diego cambió directo el grupo de una tarea';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- ---------- «Deshacer» ----------
  -- En Casa: Diego sumó a Sofía y Martina; Sofía sumó a Tomás. A Martina la sumó hace dos minutos.
  update public.interesados set desde = now() - interval '2 minutes' where tema = casa.id and persona = martina;
  -- Martina no sumó a nadie: su "Deshacer" no saca a nadie
  execute como_usuario using u_martina;
  execute 'set local role authenticated';
  perform public.deshacer_sumar(casa.id, array[sofia, tomas, diego]);
  execute 'reset role';
  select count(*) into n from public.interesados where tema = casa.id;
  if n <> 4 then raise exception 'El "Deshacer" de Martina dejó % en Casa (esperaba los 4)', n; end if;
  -- Diego saca a Sofía (la sumó él, recién); no a Martina (pasó el minuto), Tomás (lo sumó Sofía) ni a él mismo
  execute como_usuario using u_diego;
  execute 'set local role authenticated';
  perform public.deshacer_sumar(casa.id, array[sofia, martina, tomas, diego]);
  -- Repetirlo, o con la lista vacía, no falla
  perform public.deshacer_sumar(casa.id, array[sofia]);
  perform public.deshacer_sumar(casa.id, null);
  execute 'reset role';
  select array_agg(i.persona order by i.persona) into sumados from public.interesados i where i.tema = casa.id;
  select array_agg(x order by x) into esperados from unnest(array[diego, martina, tomas]) x;
  if sumados is distinct from esperados then raise exception 'Después del "Deshacer" de Diego, en Casa quedaron % (esperaba Diego, Martina y Tomás)', sumados; end if;
  -- En otro grupo no saca a nadie: Josefa sumó a Martina a Los Ángeles, no a Casa
  execute como_usuario using u_josefa;
  execute 'set local role authenticated';
  perform public.deshacer_sumar(casa.id, array[martina, tomas]);
  perform public.deshacer_sumar(la.id, array[martina]);
  execute 'reset role';
  if not exists (select 1 from public.interesados where tema = casa.id and persona = martina) then
    raise exception 'El "Deshacer" de Josefa en Los Ángeles sacó a Martina de Casa';
  end if;
  if exists (select 1 from public.interesados where tema = la.id and persona = martina) then
    raise exception 'El "Deshacer" de Josefa no sacó a Martina de Los Ángeles';
  end if;

  -- ---------- «Me interesa» no anota sumado_por ----------
  -- Sofía vuelve a Casa por su cuenta
  execute como_usuario using u_sofia;
  execute 'set local role authenticated';
  perform public.me_interesa(casa.id);
  execute 'reset role';
  if not exists (select 1 from public.interesados where tema = casa.id and persona = sofia and sumado_por is null) then
    raise exception 'me_interesa no dejó a Sofía en Casa con sumado_por vacío';
  end if;

  -- ---------- Los mensajes dicen «grupo» ----------
  execute como_usuario using u_sofia;
  execute 'set local role authenticated';
  begin
    perform public.me_interesa(viejo.id);
    raise exception 'Sofía se sumó a un grupo borrado';
  exception when no_data_found then
    get stacked diagnostics m = message_text;
    if m <> 'Ese grupo ya no está.' then raise exception '«Me interesa» en un grupo borrado dice "%"', m; end if;
  end;
  begin
    perform public.crear_tema('  ');
    raise exception 'Se creó un grupo sin nombre';
  exception when invalid_parameter_value then
    get stacked diagnostics m = message_text;
    if m <> 'Ponle un nombre al grupo.' then raise exception 'Un grupo sin nombre dice "%"', m; end if;
  end;
  begin
    perform public.crear_tema(' prueba casa palo alto ');
    raise exception 'Se crearon dos grupos con el mismo nombre';
  exception when unique_violation then
    get stacked diagnostics m = message_text;
    if m <> 'Ya hay un grupo que se llama prueba casa palo alto.' then raise exception 'Un nombre repetido dice "%"', m; end if;
  end;
  begin
    perform public.cambiar_tema(casa.id, 'Cambiado por Sofía');
    raise exception 'Sofía cambió un grupo que no creó';
  exception when insufficient_privilege then
    get stacked diagnostics m = message_text;
    if m <> 'Solo quien lo creó o quien administra puede cambiar este grupo.' then raise exception 'Cambiar un grupo ajeno dice "%"', m; end if;
  end;
  begin
    perform public.borrar_tema(casa.id);
    raise exception 'Sofía borró un grupo que no creó';
  exception when insufficient_privilege then
    get stacked diagnostics m = message_text;
    if m <> 'Solo quien lo creó o quien administra puede borrar este grupo.' then raise exception 'Borrar un grupo ajeno dice "%"', m; end if;
  end;
  begin
    insert into public.eventos (titulo, inicio, fin, organizador, tema)
    values ('De un grupo borrado', '2030-01-16 18:00Z', '2030-01-16 19:00Z', sofia, viejo.id);
    raise exception 'Se creó un evento para un grupo borrado';
  exception when invalid_parameter_value then
    get stacked diagnostics m = message_text;
    if m <> 'Ese grupo ya no está.' then raise exception 'Un evento de un grupo borrado dice "%"', m; end if;
  end;
  execute 'reset role';

  -- ---------- Copia diaria: las columnas nuevas van y vuelven ----------
  -- Una copia de mentira, de un día lejano: la tarea del grupo efímero y los de Casa (Tomás, sumado por Sofía)
  insert into respaldo.copias (dia, tabla, filas, cantidad)
  select dia, 'tareas', jsonb_agg(to_jsonb(x)), count(*) from public.tareas x where x.id = t2;
  insert into respaldo.copias (dia, tabla, filas, cantidad)
  select dia, 'interesados', jsonb_agg(to_jsonb(i)), count(*) from public.interesados i where i.tema = casa.id;
  delete from public.tareas where id = t2;
  delete from public.interesados where tema = casa.id and persona = tomas;
  -- Como en el editor SQL: sin la sesión de nadie
  perform set_config('request.jwt.claims', '', true);
  n := respaldo.recuperar('tareas', dia, array[t2]);
  if n <> 1 then raise exception 'Recuperar la tarea devolvió % (esperaba 1)', n; end if;
  if (select x.tema from public.tareas x where x.id = t2) is distinct from efimero.id then
    raise exception 'La tarea volvió sin su grupo';
  end if;
  n := respaldo.recuperar('interesados', dia, array[casa.id]);
  if n <> 1 then raise exception 'Recuperar los de Casa devolvió % (esperaba 1, Tomás)', n; end if;
  if not exists (select 1 from public.interesados where tema = casa.id and persona = tomas and sumado_por = sofia) then
    raise exception 'Tomás volvió a Casa sin decir que lo sumó Sofía';
  end if;
  if current_setting('puente.sin_avisos', true) is distinct from '' then
    raise exception 'Recuperar dejó los avisos en pausa';
  end if;

  raise exception 'PRUEBAS-OK';
end
$$;
