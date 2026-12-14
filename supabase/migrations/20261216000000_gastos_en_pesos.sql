-- Gastos en pesos: un gasto se puede anotar en pesos chilenos. Puente sigue llevando todo en dólares (el monto, en
-- centavos, y las partes, que lo suman), y además guarda lo que se escribió: los pesos, el valor del dólar con que se
-- pasaron a dólares y si ese valor se puso a mano (si no, es el dólar observado del día del gasto, que la app trae de
-- mindicador.cl). En montos exactos, cada parte guarda también sus pesos, que suman los del gasto.
-- Un gasto en dólares tiene los pesos y el dólar en null, como todos los de antes.
-- Para publicarlo: aplicar esta migración antes de desplegar la app. La app de antes llama a anotar_gasto y
-- cambiar_gasto sin los parámetros nuevos (tienen valor por defecto), así que sigue funcionando; un gasto en pesos que
-- se cambie desde la app de antes queda en dólares.

alter table public.gastos
  add column pesos int check (pesos > 0),
  add column dolar numeric(10, 2) check (dolar > 0),
  add column dolar_a_mano boolean not null default false;

-- Los pesos van con su dólar ("a mano" solo en un gasto en pesos), y el monto en dólares es el de esos pesos a ese
-- dólar, redondeado al centavo como en la app (aDolares() de src/datos/dolar.ts). Se calcula con enteros: monto =
-- redondear(pesos × 10.000 / dólar en centavos de peso).
alter table public.gastos
  add constraint gastos_pesos_dolar_check check (((pesos is null) = (dolar is null)) and (pesos is not null or not dolar_a_mano)),
  add constraint gastos_pesos_monto_check check (
    pesos is null or monto = (2 * pesos::bigint * 10000 + (dolar * 100)::bigint) / (2 * (dolar * 100)::bigint)
  );

alter table public.partes add column pesos int check (pesos >= 0);

-- Las partes, ahora con sus pesos: en un gasto en pesos dividido en montos exactos cada parte trae los suyos, y suman
-- los del gasto (en dólares siguen sumando el monto). En los demás gastos las partes no llevan pesos. Se lee el gasto
-- ya guardado: anotar_gasto y cambiar_gasto lo guardan antes de llamarla.
create or replace function public.guardar_partes(gasto uuid, monto int, division text, pagado_por uuid, partes jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  suma int;
  pesos_del_gasto int;
  con_pesos boolean;
  suma_pesos bigint;
  sin_pesos bigint;
begin
  select g.pesos into pesos_del_gasto from public.gastos g where g.id = guardar_partes.gasto;
  con_pesos := pesos_del_gasto is not null and guardar_partes.division = 'exactos';
  delete from public.partes p where p.gasto = guardar_partes.gasto;
  if guardar_partes.division = 'solo' then
    insert into public.partes (gasto, persona, monto) values (guardar_partes.gasto, guardar_partes.pagado_por, guardar_partes.monto);
    return;
  end if;
  if guardar_partes.partes is null or jsonb_typeof(guardar_partes.partes) <> 'array' or jsonb_array_length(guardar_partes.partes) = 0 then
    raise exception 'Elige al menos una persona.' using errcode = '22023';
  end if;
  insert into public.partes (gasto, persona, monto, pesos)
  select guardar_partes.gasto, (x ->> 'persona')::uuid, (x ->> 'monto')::int, case when con_pesos then (x ->> 'pesos')::int end
    from jsonb_array_elements(guardar_partes.partes) x;
  select coalesce(sum(p.monto), 0) into suma from public.partes p where p.gasto = guardar_partes.gasto;
  if suma <> guardar_partes.monto then
    raise exception 'Las partes suman % centavos y el gasto es de %.', suma, guardar_partes.monto using errcode = '22023';
  end if;
  if con_pesos then
    select coalesce(sum(p.pesos), 0), count(*) filter (where p.pesos is null) into suma_pesos, sin_pesos
      from public.partes p where p.gasto = guardar_partes.gasto;
    if sin_pesos > 0 then
      raise exception 'En un gasto en pesos, cada parte lleva sus pesos.' using errcode = '22023';
    end if;
    if suma_pesos <> pesos_del_gasto then
      raise exception 'Las partes suman % pesos y el gasto es de %.', suma_pesos, pesos_del_gasto using errcode = '22023';
    end if;
  end if;
  if exists (
    select 1 from public.partes p join public.personas pe on pe.id = p.persona
     where p.gasto = guardar_partes.gasto and pe.sacada_en is not null
  ) then
    raise exception 'Alguien de la lista ya no está en el grupo.' using errcode = '22023';
  end if;
end;
$$;

-- Anotar, con los pesos si el gasto se anotó en pesos. Sin pesos, el dólar y "a mano" no se guardan.
drop function public.anotar_gasto(text, text, int, date, uuid, text, jsonb, uuid);

create function public.anotar_gasto(titulo text, categoria text, monto int, fecha date, pagado_por uuid, division text, partes jsonb,
                                    id uuid default null, pesos int default null, dolar numeric default null, dolar_a_mano boolean default false)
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
  insert into public.gastos (id, titulo, categoria, monto, fecha, pagado_por, division, creado_por, pesos, dolar, dolar_a_mano)
  values (coalesce(anotar_gasto.id, gen_random_uuid()), btrim(anotar_gasto.titulo), anotar_gasto.categoria, anotar_gasto.monto,
          anotar_gasto.fecha, anotar_gasto.pagado_por, anotar_gasto.division, yo,
          anotar_gasto.pesos, case when anotar_gasto.pesos is not null then anotar_gasto.dolar end,
          anotar_gasto.pesos is not null and coalesce(anotar_gasto.dolar_a_mano, false))
  returning * into g;
  perform public.guardar_partes(g.id, g.monto, g.division, g.pagado_por, anotar_gasto.partes);
  return g;
end;
$$;

-- Cambiar, también los pesos: sin pesos, el gasto queda en dólares
drop function public.cambiar_gasto(uuid, text, text, int, date, uuid, text, jsonb);

create function public.cambiar_gasto(gasto uuid, titulo text, categoria text, monto int, fecha date, pagado_por uuid, division text, partes jsonb,
                                     pesos int default null, dolar numeric default null, dolar_a_mano boolean default false)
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
  update public.gastos x
     set titulo = btrim(cambiar_gasto.titulo), categoria = cambiar_gasto.categoria, monto = cambiar_gasto.monto,
         fecha = cambiar_gasto.fecha, pagado_por = cambiar_gasto.pagado_por, division = cambiar_gasto.division,
         pesos = cambiar_gasto.pesos, dolar = case when cambiar_gasto.pesos is not null then cambiar_gasto.dolar end,
         dolar_a_mano = cambiar_gasto.pesos is not null and coalesce(cambiar_gasto.dolar_a_mano, false),
         cambiado_en = now()
   where x.id = antes.id
  returning * into g;
  perform public.guardar_partes(g.id, g.monto, g.division, g.pagado_por, cambiar_gasto.partes);
  return g;
end;
$$;

revoke all on function public.anotar_gasto(text, text, int, date, uuid, text, jsonb, uuid, int, numeric, boolean),
  public.cambiar_gasto(uuid, text, text, int, date, uuid, text, jsonb, int, numeric, boolean) from public, anon;
grant execute on function public.anotar_gasto(text, text, int, date, uuid, text, jsonb, uuid, int, numeric, boolean),
  public.cambiar_gasto(uuid, text, text, int, date, uuid, text, jsonb, int, numeric, boolean) to authenticated;
