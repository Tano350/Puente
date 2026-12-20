# «Mis calendarios»

Cada persona conecta su Google Calendar y ve en el Calendario de Puente, solo ella, los calendarios que elige. Aparte, con otro permiso, los eventos que crea en Puente se copian a uno de sus calendarios.

Es otra cosa que «Tu calendario» (Tu perfil), el que ve el grupo: esos calendarios no salen en la lista. El tuyo va arriba, en su propia fila, que abre «Tu calendario».

Todo pasa por `api/google-personal.ts`. Mientras le falten sus llaves, la ficha «Mis calendarios» no aparece y el resto funciona igual.

## Encenderlo

1. **Supabase:** aplicar las migraciones `20261218120000`, `20261218120100` y `20261218120200`, y publicar la función `calendario`. Sin esa versión, las copias personales se verían en el grupo como rato ocupado.
2. **Google Cloud:** en un proyecto aparte, solo para esto, activar Google Calendar API y crear un cliente OAuth de tipo *Web application*, con la dirección de vuelta `https://puente-2027.vercel.app/api/google-personal`. Permisos de la pantalla de consentimiento: `calendar.calendarlist.readonly`, `calendar.events.readonly` y `calendar.events.owned`.
3. **Vercel**, como variables secretas (nunca con `VITE_`):

| Variable | Qué es |
| --- | --- |
| `GOOGLE_PERSONAL_CLIENT_ID` y `GOOGLE_PERSONAL_CLIENT_SECRET` | Los del cliente OAuth |
| `GOOGLE_PERSONAL_REDIRECT_URI` | La dirección de vuelta, igual que en Google |
| `GOOGLE_PERSONAL_ENCRYPTION_KEY` | 32 bytes al azar en base64 (`openssl rand -base64 32`). Con ella se cifran los permisos: si cambia, todos se conectan de nuevo |
| `SUPABASE_SERVICE_ROLE_KEY` | La llave de servicio de Supabase. Se salta los permisos de la base: solo en el servidor |

4. Volver a publicar.

Con la pantalla de consentimiento en *Testing*, Google corta cada conexión a los 7 días y solo entran las cuentas anotadas ahí. Publicada sin verificar, muestra antes un aviso de app no verificada.

## Qué se guarda

- El permiso de cada persona, cifrado, y los calendarios que eligió. Nadie los lee desde la app, tampoco quien administra.
- De Google, nada: títulos y horas se piden al mirar y no quedan en la base ni en el dispositivo.
- Una lista de copias pendientes, sin títulos. A Google van el título y la hora, como evento privado.

«Desconectar» borra el permiso y la lista. Las copias que ya están en Google se quedan allá.

No revoca el permiso en Google: allá se cortan juntos todos los del proyecto, y si quien administra usa la misma cuenta se caería la sincronización de los calendarios del viaje. Por lo mismo, conviene el proyecto aparte.

Nada de esto pasa por Claude ni por ChatGPT: el pase de una IA conectada no sirve en `api/google-personal.ts`.

## Copiar con la app cerrada (opcional)

Las copias se guardan mientras la persona tiene abierto el Calendario. Para que también salgan con la app cerrada:

1. Un secreto nuevo (`openssl rand -hex 32`) en Vercel como `GOOGLE_PERSONAL_CRON_SECRET` y en Supabase Vault como `google_personal_cron_secret`.
2. En Vault, `google_personal_cron_url` con la misma dirección de vuelta.
3. Correr una vez `docs/sql/mis-calendarios-cada-5-minutos.sql`.

Se apaga con `select cron.unschedule('puente-google-personal-export');`.

## Qué probar con cuentas de verdad

- Con dos personas: lo de una no lo ve la otra, aunque administre.
- Decir que no en Google, quitarle el permiso a Puente desde la cuenta de Google y conectar de nuevo.
- Un evento de todo el día, uno que pasa de medianoche y uno que se repite.
- Crear, cambiar y cancelar un evento con las copias encendidas: queda una sola copia y el grupo no la ve como rato ocupado.
