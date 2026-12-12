-- «Me pagó»: quien recibe una transferencia también la puede marcar en Saldos. Antes solo la marcaba quien transfería.
-- - Cada pago guarda quién lo marcó (marcado_por). Solo esa persona lo deshace, y el aviso le llega a la otra:
--   "Diego te pagó US$ 25,50" si lo marcó Diego; "Josefa marcó que le pagaste US$ 25,50" si lo marcó Josefa.
-- - Los pagos de antes los marcó quien transfirió. Uno que entra sin decir quién lo marcó (por ejemplo, al recuperar
--   una copia de antes de esta migración) también queda a nombre de quien transfirió.
-- - Que una transferencia no quede marcada dos veces, porque la marcaron los dos o porque alguien tenía en pantalla
--   los saldos de hace un rato: quien marca dice cuál es el pago más nuevo que tiene a la vista (visto_hasta). Si
--   entre esas dos personas, en ese sentido, hay uno más nuevo, no se marca (pista 'ya_marcado') y la app recarga.
--   Un bloqueo por pareja hace que, si los dos marcan al mismo tiempo, el segundo espere al primero y lo vea.
--   Sin visto_hasta (la app de antes de esta migración) no se revisa, como antes.

alter table public.pagos add column marcado_por uuid references public.personas (id);
update public.pagos set marcado_por = de where marcado_por is null;

create function public.pago_marcado_por()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.marcado_por := coalesce(new.marcado_por, new.de);
  return new;
end;
$$;

create trigger pago_marcado_por
before insert on public.pagos
for each row execute function public.pago_marcado_por();

alter table public.pagos
  alter column marcado_por set not null,
  add constraint lo_marca_quien_paga_o_recibe check (marcado_por in (de, a));

-- Lo común a marcar_pagado y marcar_recibido: revisa que no esté ya marcado y lo guarda a nombre de quien marca
create function public.guardar_pago(de uuid, a uuid, monto int, visto_hasta timestamptz)
returns public.pagos
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.pagos;
begin
  perform pg_advisory_xact_lock(hashtextextended(guardar_pago.de::text || '>' || guardar_pago.a::text, 0));
  if exists (select 1 from public.pagos x
              where x.de = guardar_pago.de and x.a = guardar_pago.a and x.borrado_en is null
                and x.creado_en > guardar_pago.visto_hasta) then
    raise exception 'Ese pago ya está marcado.' using errcode = '23505', hint = 'ya_marcado';
  end if;
  insert into public.pagos (de, a, monto, marcado_por)
  values (guardar_pago.de, guardar_pago.a, guardar_pago.monto, public.mi_persona())
  returning * into p;
  return p;
end;
$$;

-- Quien transfiere: "Marcar como pagado" en Saldar. Suma visto_hasta, así que se borra la anterior y se crea de nuevo.
drop function public.marcar_pagado(uuid, int);

create function public.marcar_pagado(a uuid, monto int, visto_hasta timestamptz default 'infinity')
returns public.pagos
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo uuid := public.mi_persona();
begin
  if yo is null then raise exception 'No estás en Puente.' using errcode = '42501'; end if;
  if marcar_pagado.a = yo then raise exception 'No te puedes pagar a ti.' using errcode = '22023'; end if;
  if not exists (select 1 from public.personas x where x.id = marcar_pagado.a and x.sacada_en is null) then
    raise exception 'Esa persona no está en el grupo.' using errcode = '22023';
  end if;
  return public.guardar_pago(yo, marcar_pagado.a, marcar_pagado.monto, marcar_pagado.visto_hasta);
end;
$$;

-- Quien recibe: "Me pagó" en Cómo saldar. Puede ser de alguien que ya salió del grupo: esa persona ya no lo puede marcar.
create function public.marcar_recibido(de uuid, monto int, visto_hasta timestamptz default 'infinity')
returns public.pagos
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo uuid := public.mi_persona();
begin
  if yo is null then raise exception 'No estás en Puente.' using errcode = '42501'; end if;
  if marcar_recibido.de = yo then raise exception 'No te puedes pagar a ti.' using errcode = '22023'; end if;
  if not exists (select 1 from public.personas x where x.id = marcar_recibido.de) then
    raise exception 'Esa persona no está en Puente.' using errcode = '22023';
  end if;
  return public.guardar_pago(marcar_recibido.de, yo, marcar_recibido.monto, marcar_recibido.visto_hasta);
end;
$$;

-- Lo deshace quien lo marcó (antes era siempre quien transfirió, que es quien marcó los pagos de antes)
create or replace function public.deshacer_pago(pago uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.pagos x set borrado_en = now()
   where x.id = deshacer_pago.pago and x.marcado_por = public.mi_persona() and x.borrado_en is null;
  if not found then raise exception 'Solo quien marcó el pago lo puede deshacer.' using errcode = '42501'; end if;
end;
$$;

-- El aviso, a la otra persona: si lo marcó quien recibe, a quien transfirió
create or replace function public.avisar_pago()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    if public.avisos_en_pausa() then return null; end if;
    perform public.encolar_aviso(case when new.marcado_por = new.a then new.de else new.a end, 'pago', pago => new.id);
  exception when others then
    raise warning 'Puente no pudo preparar el aviso del pago %: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;

revoke all on function public.pago_marcado_por(), public.guardar_pago(uuid, uuid, int, timestamptz) from public, anon, authenticated;
revoke all on function public.marcar_pagado(uuid, int, timestamptz), public.marcar_recibido(uuid, int, timestamptz) from public, anon;
grant execute on function public.marcar_pagado(uuid, int, timestamptz), public.marcar_recibido(uuid, int, timestamptz) to authenticated;
