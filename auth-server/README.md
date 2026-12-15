# Servicio de renovación del permiso de Google

Sin este servicio, Google solo da a la app tokens de una hora y renovarlos abre un momento la
ventana de Google. Con él, el usuario inicia sesión una vez y la app consigue tokens nuevos en
segundo plano, sin ventanas.

Cómo funciona:

1. Al iniciar sesión, la app pide a Google un **código** (popup de Google Identity Services).
2. El servicio lo canjea con la **clave secreta** del cliente OAuth y recibe un **refresh token**.
3. Lo guarda cifrado (AES-GCM) en KV por id de cuenta y devuelve a la app una «sesión» opaca,
   también cifrada.
4. Cada hora la app manda esa sesión a `/token` y recibe un token nuevo. Los datos de la hoja
   nunca pasan por aquí.

Google solo entrega el refresh token la primera vez que una cuenta da permiso. Por eso se guarda
en KV: así un segundo dispositivo de la misma cuenta también lo obtiene.

## Puesta en marcha (una vez)

Necesitas una cuenta gratuita de [Cloudflare](https://dash.cloudflare.com/sign-up). El plan gratis
sobra (100 000 peticiones al día).

1. **Clave secreta de Google.** En Google Cloud Console → _Google Auth Platform → Clients_, abre el
   cliente web de la app y copia el **Client secret** (o crea uno con _Add secret_). En
   _Authorised JavaScript origins_ solo debe estar el de GitHub Pages (`localhost` va en un cliente
   aparte de desarrollo, ver abajo). No hacen falta redirect URIs.
2. **Publicar la app en Google.** En _Google Auth Platform → Audience_, si el estado es
   **Testing**, pulsa **Publish app**. En modo Testing Google caduca los refresh tokens a los 7
   días. Los scopes (`openid` y `drive.file`) no son sensibles: no hace falta auditoría.
3. **Desplegar el Worker** (desde esta carpeta, `auth-server/`):

   ```bash
   npx wrangler login
   npx wrangler kv namespace create TOKENS      # copia el id en wrangler.toml
   npx wrangler secret put GOOGLE_CLIENT_ID     # el client ID (xxxx.apps.googleusercontent.com)
   npx wrangler secret put GOOGLE_CLIENT_SECRET # el client secret del paso 1
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   npx wrangler secret put SESSION_KEY          # pega lo que imprimió el comando anterior
   npx wrangler deploy
   ```

   Revisa `ALLOWED_ORIGINS` en `wrangler.toml`: debe ser solo el origen de tu app (sin ruta). Al
   terminar, `wrangler deploy` imprime la URL, del tipo `https://ducado-auth.<algo>.workers.dev`.

4. **Conectar la app.** En GitHub: _Settings → Secrets and variables → Actions → Variables_, crea
   `VITE_AUTH_SERVER_URL` con esa URL y vuelve a lanzar el despliegue (o haz cualquier merge a
   `main`). En local, ponla en `.env.local`.

## Desarrollo en local

El Worker de producción y el cliente OAuth de producción no admiten `http://localhost:5173`: así
nada que se sirva en ese puerto del equipo de un usuario puede pedir acceso en nombre de la app ni
usar el servicio. Para probar en local, monta un Worker y un cliente de desarrollo:

1. En Google Cloud Console, crea un segundo cliente web («Ducado dev») con `http://localhost:5173`
   como único origen y copia su client ID y su client secret.
2. Despliega el Worker de desarrollo, con sus propios secretos y KV (sección `[env.dev]` de
   `wrangler.toml`):

   ```bash
   npx wrangler kv namespace create TOKENS --env dev   # copia el id en [[env.dev.kv_namespaces]]
   npx wrangler secret put GOOGLE_CLIENT_ID --env dev
   npx wrangler secret put GOOGLE_CLIENT_SECRET --env dev
   npx wrangler secret put SESSION_KEY --env dev        # otra clave distinta de la de producción
   npx wrangler deploy --env dev
   ```

3. En `.env.local`, pon el client ID de desarrollo en `VITE_GOOGLE_CLIENT_ID` y la URL de
   `ducado-auth-dev` en `VITE_AUTH_SERVER_URL`.

## Qué notan los usuarios

- **Quien ya tenía sesión:** la próxima vez que su token caduque, al tocar la pantalla Google le
  pedirá permiso una vez (es un permiso nuevo: renovar sin ventanas). Desde entonces no vuelve a
  ver la ventana.
- **Quien entra por primera vez:** inicia sesión como siempre y ya no ve más ventanas.
- Cada sesión dura como mucho 90 días desde que se inició. Después, la app pide «Volver a
  conectar»: es elegir la cuenta en la ventana de Google, sin dar permiso de nuevo. Las sesiones de
  antes de existir este límite cuentan los 90 días desde su primera renovación.
- También tendrá que volver a entrar si quita el acceso desde su cuenta de Google, cambia la
  contraseña o pasa unos seis meses sin usar la app.
- Al cerrar sesión, la app anula esa sesión en el servicio (`/revoke`): aunque alguien se hubiera
  llevado una copia, deja de dar tokens. Los demás dispositivos de la cuenta siguen conectados.

## Notas

- Tras cambiar `wrangler.toml` o `src/`, hay que volver a desplegar a mano (`npx wrangler deploy`):
  el CI no despliega el Worker.

- `SESSION_KEY` no se puede perder ni cambiar sin consecuencias: si cambia, todas las sesiones
  dejan de valer y cada usuario tendrá que volver a pulsar «Volver a conectar».
- Si el servicio no está disponible, la app sigue funcionando sin conexión con Google y lo
  reintenta sola.
- Tests: `npm test` en la raíz también ejecuta `src/worker.test.ts`.
