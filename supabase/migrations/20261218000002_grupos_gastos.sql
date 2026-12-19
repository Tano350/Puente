-- Los grupos clasifican gastos; no conceden visibilidad ni cambian sus divisiones.
alter table public.gastos add column tema uuid references public.temas (id) on delete set null;
create index gastos_tema_idx on public.gastos(tema) where tema is not null;

create function public.puedo_etiquetar_gasto(grupo uuid, persona uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.temas t
    join public.interesados i on i.tema = t.id
    where t.id = grupo and t.borrado_en is null and i.persona = puedo_etiquetar_gasto.persona
  );
$$;
revoke all on function public.puedo_etiquetar_gasto(uuid, uuid) from public, anon, authenticated;

-- Anotar, con los pesos si el gasto se anotó en pesos. Sin pesos, el dólar y "a mano" no se guardan.
drop function public.anotar_gasto(text, text, int, date, uuid, text, jsonb, uuid, int, numeric, boolean);

create function public.anotar_gasto(titulo text, categoria text, monto int, fecha date, pagado_por uuid, division text, partes jsonb,
                                    id uuid default null, pesos int default null, dolar numeric default null, dolar_a_mano boolean default false, grupo uuid default null)
returns public.gastos
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo uuid := public.mi_persona();
  g public.gastos;
begin
  if yo is null then raise exception 'No estás en Puente.' using errcode = '42501'; end if;
  -- Un reintento: si ya lo anotaste, se devuelve tal cual; el id de un gasto de otra persona no se puede usar
  if anotar_gasto.id is not null then
    select * into g from public.gastos x where x.id = anotar_gasto.id;
    if found then
      if g.creado_por is distinct from yo then
        raise exception 'Ese gasto ya existe.' using errcode = '23505';
      end if;
      return g;
    end if;
  end if;
  if anotar_gasto.division = 'solo' and anotar_gasto.pagado_por is distinct from yo then
    raise exception 'Un gasto solo tuyo lo pagas tú.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.personas p where p.id = anotar_gasto.pagado_por and p.sacada_en is null) then
    raise exception 'Quien pagó no está en el grupo.' using errcode = '22023';
  end if;
  if anotar_gasto.pesos is not null and anotar_gasto.dolar is null then
    raise exception 'Falta el valor del dólar.' using errcode = '22023';
  end if;
  if anotar_gasto.grupo is not null and not public.puedo_etiquetar_gasto(anotar_gasto.grupo, yo) then
    raise exception 'No puedes elegir ese grupo.' using errcode = '42501';
  end if;
  insert into public.gastos (id, titulo, categoria, monto, fecha, pagado_por, division, creado_por, pesos, dolar, dolar_a_mano, tema)
  values (coalesce(anotar_gasto.id, gen_random_uuid()), btrim(anotar_gasto.titulo), anotar_gasto.categoria, anotar_gasto.monto,
          anotar_gasto.fecha, anotar_gasto.pagado_por, anotar_gasto.division, yo,
          anotar_gasto.pesos, case when anotar_gasto.pesos is not null then anotar_gasto.dolar end,
          anotar_gasto.pesos is not null and coalesce(anotar_gasto.dolar_a_mano, false), anotar_gasto.grupo)
  returning * into g;
  perform public.guardar_partes(g.id, g.monto, g.division, g.pagado_por, anotar_gasto.partes);
  return g;
end;
$$;

-- Cambiar, también los pesos: sin pesos, el gasto queda en dólares
drop function public.cambiar_gasto(uuid, text, text, int, date, uuid, text, jsonb, int, numeric, boolean);

create function public.cambiar_gasto(gasto uuid, titulo text, categoria text, monto int, fecha date, pagado_por uuid, division text, partes jsonb,
                                     pesos int default null, dolar numeric default null, dolar_a_mano boolean default false, grupo uuid default null, actualizar_grupo boolean default false)
returns public.gastos
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo uuid := public.mi_persona();
  antes public.gastos;
  g public.gastos;
begin
  select * into antes from public.gastos x where x.id = cambiar_gasto.gasto for update;
  if not found or antes.borrado_en is not null then raise exception 'Ese gasto ya no está.' using errcode = 'P0002'; end if;
  if not public.cambio_gasto(antes.id) then
    raise exception 'Solo quien lo anotó, quien pagó o quien administra puede cambiar este gasto.' using errcode = '42501';
  end if;
  if cambiar_gasto.division = 'solo' and (cambiar_gasto.pagado_por is distinct from yo or antes.creado_por is distinct from yo) then
    raise exception 'Un gasto solo tuyo lo anotas y lo pagas tú.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.personas p where p.id = cambiar_gasto.pagado_por and p.sacada_en is null) then
    raise exception 'Quien pagó no está en el grupo.' using errcode = '22023';
  end if;
  if cambiar_gasto.pesos is not null and cambiar_gasto.dolar is null then
    raise exception 'Falta el valor del dólar.' using errcode = '22023';
  end if;
  if cambiar_gasto.actualizar_grupo and cambiar_gasto.grupo is not null
    and cambiar_gasto.grupo is distinct from antes.tema and not public.puedo_etiquetar_gasto(cambiar_gasto.grupo, yo) then
    raise exception 'No puedes elegir ese grupo.' using errcode = '42501';
  end if;
  update public.gastos x
     set titulo = btrim(cambiar_gasto.titulo), categoria = cambiar_gasto.categoria, monto = cambiar_gasto.monto,
         fecha = cambiar_gasto.fecha, pagado_por = cambiar_gasto.pagado_por, division = cambiar_gasto.division,
         pesos = cambiar_gasto.pesos, dolar = case when cambiar_gasto.pesos is not null then cambiar_gasto.dolar end,
         dolar_a_mano = cambiar_gasto.pesos is not null and coalesce(cambiar_gasto.dolar_a_mano, false),
         tema = case when cambiar_gasto.actualizar_grupo then cambiar_gasto.grupo else antes.tema end,
         cambiado_en = now()
   where x.id = antes.id
  returning * into g;
  perform public.guardar_partes(g.id, g.monto, g.division, g.pagado_por, cambiar_gasto.partes);
  return g;
end;
$$;

revoke all on function public.anotar_gasto(text, text, int, date, uuid, text, jsonb, uuid, int, numeric, boolean, uuid),
  public.cambiar_gasto(uuid, text, text, int, date, uuid, text, jsonb, int, numeric, boolean, uuid, boolean) from public, anon;
grant execute on function public.anotar_gasto(text, text, int, date, uuid, text, jsonb, uuid, int, numeric, boolean, uuid),
  public.cambiar_gasto(uuid, text, text, int, date, uuid, text, jsonb, int, numeric, boolean, uuid, boolean) to authenticated;
