-- Aviso "Diego te sumó a Casa Palo Alto": cuando otra persona te suma a un grupo con «Sumar a alguien»
-- (sumar_a_tema, de 20261213000000_grupos.sql). Tipo nuevo 'grupo', que se apaga con el mismo interruptor que los
-- cambios y "te sumó a un evento" ('cambios' en personas.avisos; la app dice "Cambios en tus eventos y cuando te suman
-- a uno o a un grupo").
-- - Solo cuando la fila nueva de interesados dice quién te sumó (sumado_por) y no fuiste tú. Quien se suma solo
--   («Me interesa») o crea el grupo no recibe nada: esas filas no llevan sumado_por.
-- - Espera sus 10 segundos para que "Deshacer" lo anule: si en ese rato te sacan del grupo (deshacer_sumar) o sales tú
--   (ya_no_me_interesa), el aviso pendiente se borra. Al mandarlo, la función revisa que el grupo no esté borrado y
--   que sigas en él.
-- - Si ya había uno igual esperando su salida (te sumó, lo deshizo y te volvió a sumar), queda uno solo.
-- - respaldo.recuperar pausa los avisos mientras vuelve a insertar interesados.
-- Como los demás triggers de avisos, nunca hace fallar lo que hizo la persona: si algo sale mal, avisa en el registro.
--
-- Para publicarlo, en este orden (la función nueva lee la columna tema de los avisos, que crea esta migración; la app
-- publicada hoy no suma a nadie, así que hasta el paso 3 no se encola ningún aviso 'grupo'):
-- 1. Aplicar 20261213000000_grupos.sql (si no se aplicó antes) y esta migración.
-- 2. npx supabase functions deploy avisos --no-verify-jwt --use-api
-- 3. Publicar la app.

-- ---------- La tabla de avisos ----------

-- Si se borra el grupo de verdad, sus avisos se van con él (borrar_tema solo lo marca: ahí los descarta la función)
alter table public.avisos add column tema uuid references public.temas (id) on delete cascade;
create index avisos_tema on public.avisos (tema) where tema is not null;

-- El tipo nuevo (el check se cambió por última vez en 20261110010000_avisos_de_tareas.sql)
alter table public.avisos drop constraint avisos_tipo_check;
alter table public.avisos add constraint avisos_tipo_check
  check (tipo in ('eventos', 'cambios', 'espera', 'recordatorio', 'contacto', 'pago', 'sumado', 'tarea', 'vence', 'grupo'));

-- El de un grupo lleva el grupo, no un evento
alter table public.avisos drop constraint con_lo_avisado;
alter table public.avisos add constraint con_lo_avisado check (
  case tipo
    when 'contacto' then contacto is not null
    when 'pago' then pago is not null
    when 'tarea' then tarea is not null
    when 'vence' then tarea is not null
    when 'grupo' then tema is not null
    else evento is not null
  end
);

-- ---------- Preferencias y encolar ----------

-- Igual que antes, salvo que 'grupo' usa la preferencia de 'cambios' (como 'sumado')
create or replace function public.quiere_aviso(persona uuid, tipo text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.personas p
     where p.id = quiere_aviso.persona
       and p.sacada_en is null
       and (p.avisos -> case
                          when quiere_aviso.tipo in ('sumado', 'grupo') then 'cambios'
                          when quiere_aviso.tipo in ('tarea', 'vence') then 'tareas'
                          else quiere_aviso.tipo
                        end) is distinct from 'false'::jsonb
       and exists (select 1 from public.suscripciones s where s.persona = p.id)
  )
$$;

-- encolar_aviso recibe el grupo (tema). Cambia la firma, así que se borra la anterior y se crea de nuevo, como en
-- 20261110010000_avisos_de_tareas.sql: el tema va al final, así quien la llamaba con los parámetros de antes (por nombre
-- o por posición) sigue funcionando. Los triggers que la llaman (avisar_salida_de_espera, avisar_contacto, avisar_pago,
-- avisar_sumado, avisar_tarea_asignada) la buscan por nombre al correr. Sin dejar la anterior al lado: dos versiones
-- harían ambiguas esas llamadas.
drop function public.encolar_aviso(uuid, text, uuid, uuid, uuid, jsonb, uuid);

create function public.encolar_aviso(persona uuid, tipo text, evento uuid default null, contacto uuid default null,
  pago uuid default null, datos jsonb default null, tarea uuid default null, tema uuid default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if encolar_aviso.persona is null
     or encolar_aviso.persona is not distinct from public.mi_persona()
     or not public.quiere_aviso(encolar_aviso.persona, encolar_aviso.tipo) then
    return false;
  end if;
  insert into public.avisos (persona, tipo, evento, contacto, pago, datos, tarea, tema)
  values (encolar_aviso.persona, encolar_aviso.tipo, encolar_aviso.evento, encolar_aviso.contacto, encolar_aviso.pago,
          encolar_aviso.datos, encolar_aviso.tarea, encolar_aviso.tema);
  perform public.despertar_avisos();
  return true;
end;
$$;

-- ---------- "Te sumó a un grupo" ----------

-- Otra persona te sumó a un grupo. En datos queda quién fue ({"quien": persona}), para escribir su nombre.
create function public.avisar_sumado_a_grupo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    if public.avisos_en_pausa() then return null; end if;
    if not exists (select 1 from public.temas t where t.id = new.tema and t.borrado_en is null) then return null; end if;
    delete from public.avisos v
     where v.tipo = 'grupo' and v.tema = new.tema and v.persona = new.persona
       and v.enviado_en is null and v.descartado is null and v.intentos = 0;
    perform public.encolar_aviso(new.persona, 'grupo', tema => new.tema,
      datos => jsonb_build_object('quien', new.sumado_por));
  exception when others then
    raise warning 'Puente no pudo preparar el aviso de sumar a % al grupo %: %', new.persona, new.tema, sqlerrm;
  end;
  return null;
end;
$$;

-- Quien se suma solo o crea el grupo no lleva sumado_por: no avisa
create trigger avisar_sumado_a_grupo
after insert on public.interesados
for each row
when (new.sumado_por is not null and new.sumado_por is distinct from new.persona)
execute function public.avisar_sumado_a_grupo();

-- Saliste del grupo ("Deshacer" de quien te sumó, o saliste tú): lo que tenías esperando de él ya no va
create function public.quitar_aviso_de_grupo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    delete from public.avisos v
     where v.tipo = 'grupo' and v.tema = old.tema and v.persona = old.persona
       and v.enviado_en is null and v.descartado is null and v.intentos = 0;
  exception when others then
    raise warning 'Puente no pudo quitar el aviso del grupo % para %: %', old.tema, old.persona, sqlerrm;
  end;
  return null;
end;
$$;

create trigger quitar_aviso_de_grupo
after delete on public.interesados
for each row execute function public.quitar_aviso_de_grupo();

-- Sin permisos para la app: solo la base y la función. La copia diaria no copia avisos (es una cola que se vacía
-- sola); interesados.sumado_por entra en la copia sola, con la fila (y una copia de antes vuelve con él vacío).
revoke all on function public.quiere_aviso(uuid, text), public.encolar_aviso(uuid, text, uuid, uuid, uuid, jsonb, uuid, uuid),
  public.avisar_sumado_a_grupo(), public.quitar_aviso_de_grupo()
  from public, anon, authenticated;
