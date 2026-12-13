# Renombrar el repositorio `app_finanzas` → `ducado` — Plan de migración

**Goal:** Que el repositorio y la URL pública lleven el nombre de la app (`https://rgallegocode.github.io/ducado/`) con el mínimo corte para los usuarios actuales y sin que nadie se quede atrapado en una versión vieja.

**Estado:** en curso desde el 2026-12-13: repo renombrado y redesplegado en `/ducado/`.

## Contexto

- El deploy deriva la ruta del nombre del repo (`BASE_PATH: /${{ github.event.repository.name }}/` en `.github/workflows/deploy.yml`), así que el código no necesita cambios para funcionar en la nueva ruta; solo hay que **volver a desplegar** tras renombrar.
- GitHub redirige las URLs del repo (`github.com/...`), pero **no las de GitHub Pages**: `/app_finanzas/` pasará a dar 404.
- Una rama no protege del cambio: el nombre es del repositorio entero. En cuanto se renombra, la URL vieja deja de existir para todos.
- **PWA instalada:** el service worker de `/app_finanzas/` sigue sirviendo la versión en caché offline y no puede actualizarse (ya no existe `/app_finanzas/sw.js`). Esos usuarios se quedarían en una versión congelada que sigue sincronizando con su hoja; si el formato de la hoja evoluciona (ahora v6), podría dar problemas. Se resuelve con un service worker «autodestructivo» en la URL vieja (fase 0, paso 2).
- **Datos:** IndexedDB (`finanzas`, `finanzas-demo`, `src/data/db.ts`) y localStorage (`finanzas.*`) son por origen (`rgallegocode.github.io`) y sus nombres no dependen de la ruta → datos, sesión y cambios pendientes de sincronizar se conservan al pasar a `/ducado/`.
- **Login:** el cliente OAuth y `ALLOWED_ORIGINS` del auth-server (`auth-server/wrangler.toml`) solo usan el origen → **no se tocan**. El canje de código usa `redirect_uri=postmessage`, sin ruta.

## Fase 0 — Preparación (sin impacto para los usuarios)

- [x] **1. Rama `renombrar-ducado` con PR SIN merge automático** (`gh pr create --fill`, sin `--auto`). Si se fusionara antes de renombrar, desplegaría con la ruta vieja y enlaces a un repo inexistente. Cambios:
  - `src/app/config.ts` → `REPO_URL = 'https://github.com/rgallegocode/ducado'`
  - `vite.config.ts` → ruta por defecto `'/ducado/'`
  - `playwright.config.ts` (`baseURL` y `webServer.url`) → `/ducado/`
  - `e2e/layout.spec.ts` → `const BASE = '/ducado'`
  - `README.md` (badges, demo, política de privacidad, `npm run dev`), `CONTRIBUTING.md` (clone, `cd`, URL local), `package.json` (`repository.url`)
  - `npx prettier --write` sobre todo lo tocado.
- [ ] **2. Preparar en local (sin publicar) el repo de redirección `app_finanzas`**, solo con:
  - `index.html` y `404.html`: redirigen a `/ducado/` conservando subruta, query y hash (`location.pathname.replace(/^\/app_finanzas/, '/ducado')`), con mensaje visible «Ducado se ha mudado: instálala de nuevo desde aquí» y enlace por si el JS falla.
  - `sw.js`: service worker que en `install` hace `skipWaiting()` y en `activate` borra las cachés, se desregistra (`self.registration.unregister()`) y navega las pestañas abiertas a `/ducado/` (`clients.matchAll()` → `client.navigate(...)`). Así las apps instaladas reciben esa «actualización» y abandonan la versión vieja.
  - `.nojekyll`.
- [ ] **3. Elegir un momento de poco uso** y medir cuánto tarda el workflow de deploy completo (CI + build + Pages). Esa será la duración del corte.

## Fase 1 — El cambio (corte de unos minutos)

- [x] **4. Renombrar en GitHub:** Settings → General → Repository name → `ducado`.
      ⚠️ Empieza el corte: `/ducado/` sirve la compilación vieja (página en blanco, assets apuntando a `/app_finanzas/`) y `/app_finanzas/` da 404.
- [x] **5. Fusionar inmediatamente el PR de la fase 0** (`gh pr merge --squash`). Su deploy compila con `/ducado/` → fin del corte en la URL nueva.
- [x] **6. Actualizar el remoto local:** `git remote set-url origin https://github.com/rgallegocode/ducado.git`.
      Debe hacerse **antes del paso 7**: al crear un repo `app_finanzas` nuevo, GitHub deja de redirigir el nombre viejo a `ducado`.
- [x] **7. Crear el repo `app_finanzas`** con el contenido del paso 2 y activar Pages (rama `main`, raíz) → fin del corte en la URL vieja, que pasa a redirigir.

## Fase 2 — Fuera del repo

- [ ] **8. Google Cloud Console → pantalla de consentimiento de OAuth:**
  - Página de inicio → `https://rgallegocode.github.io/ducado/`
  - Política de privacidad → `https://rgallegocode.github.io/ducado/privacidad`
  - Orígenes autorizados del cliente OAuth: sin cambios.
- [ ] **9. Avisar a los usuarios** de que reinstalen la app desde la nueva URL (si hay canal).
- [ ] **10. Reinstalar la PWA en tus dispositivos** desde `/ducado/` y borrar la vieja.

## Fase 3 — Comprobación

- [ ] **11.** `/ducado/`: carga, login con Google, sincroniza, `/ducado/privacidad` funciona, se puede instalar.
- [ ] **12.** `/app_finanzas/` y `/app_finanzas/privacidad` redirigen a sus equivalentes en `/ducado/`.
- [ ] **13.** Con una PWA instalada antes del cambio: al abrirla pasa a `/ducado/` o muestra el aviso de mudanza, y **los datos siguen ahí** (mismo origen).
- [ ] **14.** CI verde en `ducado` y la protección de `main` sigue activa (Settings → Branches).
- [ ] **15.** Al cabo de unos meses, cuando ya no haya tráfico a la URL vieja, archivar el repo `app_finanzas`.

## Inevitable

- Unos minutos de corte entre los pasos 4 y 5.
- Cada usuario reinstala la app una vez.
