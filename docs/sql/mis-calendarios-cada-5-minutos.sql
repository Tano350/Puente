-- Opcional: guarda las copias pendientes de «Mis calendarios» con la app cerrada. Ver docs/mis-calendarios.md.
-- Se corre una vez, a mano, cuando ya están las llaves en Vercel y en Vault 'google_personal_cron_url' y
-- 'google_personal_cron_secret'. Llama solo si hay copias pendientes; el secreto no viaja: firma la hora.
select cron.schedule(
  'puente-google-personal-export',
  '*/5 * * * *',
  $job$
  with config as (
    select
      (select decrypted_secret from vault.decrypted_secrets where name = 'google_personal_cron_url') as url,
      (select decrypted_secret from vault.decrypted_secrets where name = 'google_personal_cron_secret') as secret,
      floor(extract(epoch from now()))::bigint::text as ts
  )
  select net.http_post(
    url := config.url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Puente-Personal-Timestamp', config.ts,
      'X-Puente-Personal-Worker', encode(extensions.hmac(config.ts || '.puente-google-personal-export', config.secret, 'sha256'), 'hex')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 45000
  )
  from config
  where config.url ~ '^https://[^/]+/api/google-personal$'
    and length(config.secret) >= 32
    and exists (
      select 1 from public.google_personal_connections c
      join public.personas p on p.id = c.persona and p.sacada_en is null
      join public.google_personal_exports e on e.persona = c.persona and e.calendar = c.destination and e.pending
      where c.write_enabled and c.background_after < now() and c.sync_until < now()
    );
  $job$
);
