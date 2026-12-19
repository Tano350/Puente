-- Coordenadas de recintos compartidos (nunca ubicación de personas ni calendarios personales).
create table public.eventos_mapa (
  evento uuid primary key references public.eventos(id) on delete cascade,
  latitud double precision not null check (latitud between -90 and 90),
  longitud double precision not null check (longitud between -180 and 180)
);
alter table public.eventos_mapa enable row level security;
revoke all on public.eventos_mapa from public, anon, authenticated;
grant select, insert, update, delete on public.eventos_mapa to authenticated;

create policy "La sede se ve si el evento está disponible para mí"
on public.eventos_mapa for select to authenticated using (
  public.mi_persona() is not null
  and exists (
    select 1 from public.eventos e where e.id = evento and e.cancelado_en is null and (
      e.organizador = public.mi_persona() or public.administro()
      or exists (
        select 1 from public.asistentes a
        where a.evento = e.id and a.persona = public.mi_persona() and a.estado = 'va'
      )
      or (
        e.modo <> 'cerrado' and (
          e.tema is null or e.abierto_en is not null
          or exists (select 1 from public.interesados i where i.tema = e.tema and i.persona = public.mi_persona())
        )
      )
    )
  )
);

create policy "Organización del evento puede actualizar su sede"
on public.eventos_mapa for all to authenticated using (
  public.mi_persona() is not null
  and exists (select 1 from public.eventos e where e.id = evento and e.cancelado_en is null and (e.organizador = public.mi_persona() or public.administro()))
) with check (
  public.mi_persona() is not null
  and exists (select 1 from public.eventos e where e.id = evento and e.cancelado_en is null and (e.organizador = public.mi_persona() or public.administro()))
);

-- Que un movimiento de sede no deje una chincheta engañosa. Interpretar la coordenada
-- anterior sigue siendo válido si se cambia solo la hora, el título o los asistentes.
create function public.limpiar_sede_anterior() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.direccion is distinct from new.direccion or old.lugar is distinct from new.lugar then
    delete from public.eventos_mapa where evento = new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.limpiar_sede_anterior() from public, anon, authenticated;
create trigger eventos_mapa_sede_cambio
after update of direccion, lugar on public.eventos
for each row execute function public.limpiar_sede_anterior();

-- ---------- Copia diaria: suma las ubicaciones ----------
-- Van después de eventos y se recuperan enteras. Lo de «Mis calendarios» (google_personal_…) queda fuera a propósito:
-- son permisos de Google, y cada uno se vuelve a conectar.
create or replace function respaldo.tablas()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['personas', 'temas', 'interesados', 'contactos', 'notas', 'eventos', 'eventos_mapa', 'asistentes', 'ocupados',
               'notas_reunion', 'calendarios', 'privados_google', 'gastos', 'partes', 'pagos', 'rendiciones', 'tareas',
               'asignados']
$$;
revoke all on function respaldo.tablas() from public, anon, authenticated, service_role;
