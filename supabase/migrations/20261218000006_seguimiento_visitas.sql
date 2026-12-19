-- Mismo registro y las mismas políticas SELECT/UPDATE que el contacto.
alter table public.contactos
  add column siguiente_paso text,
  add column siguiente_fecha date,
  add constraint seguimiento_paso_valido check (
    (siguiente_paso is null and siguiente_fecha is null)
    or (siguiente_paso is not null and char_length(btrim(siguiente_paso)) between 1 and 200)
  );

grant update (siguiente_paso, siguiente_fecha) on public.contactos to authenticated;
