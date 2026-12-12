-- Claude y ChatGPT entran a Puente como la persona que los conectó (servidor OAuth de Supabase y el servidor MCP en
-- /mcp): ven y hacen lo mismo que ella en la app, con las mismas reglas de la base. Lo único que no pueden es
-- administrar, aunque esa persona administre. Sus pases traen el claim client_id (la app conectada); los de la app no.
-- Todos los permisos de administrar pasan por administro(), así que basta con este cambio.

create or replace function public.administro()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select administra from public.personas where usuario = (select auth.uid()) and sacada_en is null),
    false
  ) and (select auth.jwt() ->> 'client_id') is null
$$;
