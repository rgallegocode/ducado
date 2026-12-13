# Contributing to Ducado

Thanks for wanting to make Ducado better! Bug reports, ideas, translations, docs and code are all welcome. This guide gets you from zero to a merged pull request.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). How decisions are made is described in [GOVERNANCE.md](GOVERNANCE.md).

## What we are building

Ducado puts **simplicity, speed and visual clarity** ahead of extra features. A good change makes logging an expense faster, makes the numbers clearer or makes sync more reliable.

**Out of scope:** bank connections or bank sync, shared accounts, multiple currencies, a backend that stores user data, and any analytics or user tracking.

Before starting a large feature, **open an issue to talk about it first**, so nobody spends a weekend on something that will not be merged.

## Ways to contribute

- **Report a bug** with the [bug template](https://github.com/rgallegocode/app_finanzas/issues/new?template=bug.yml).
- **Suggest an improvement** with the [improvement template](https://github.com/rgallegocode/app_finanzas/issues/new?template=mejora.yml).
- **Pick up an issue.** Issues labelled `good first issue` are a gentle start. Comment on the issue so others know you are on it.
- **Translate the app** into a new language (see [Adding a language](#adding-a-language)).
- **Improve the docs**: typos and unclear steps count too.

**Never post screenshots or data with your real expenses.** Reproduce problems in demo mode whenever you can.

Found a security problem? Do not open a public issue: follow [SECURITY.md](SECURITY.md).

## Run it locally (about 2 minutes)

You only need **Node 20 or newer** and git. No Google account, API key or configuration is needed to work on the interface.

```bash
git clone https://github.com/rgallegocode/app_finanzas.git
cd app_finanzas
npm install
npm run dev
```

Open `http://localhost:5173/app_finanzas/` and tap **Try the demo**: the app loads realistic sample data and never contacts Google.

### Optional: sign-in and sync

To test Google sign-in and sync against a real spreadsheet, create your own OAuth Client ID (steps in the [README](README.md#deploy-your-own-instance)) and put it in `.env.local`:

```bash
cp .env.example .env.local
# VITE_GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com
```

The token-renewal service in [`auth-server/`](auth-server/README.md) is optional; without it the app falls back to Google's hourly sign-in window.

## Tests

| Command                | What it checks                                                       |
| ---------------------- | -------------------------------------------------------------------- |
| `npm test`             | Unit and UI tests (Vitest): domain logic, multi-device sync, UI flow |
| `npm run test:e2e`     | Layout on phone, tablet and desktop in both languages (Playwright)   |
| `npm run lint`         | ESLint                                                               |
| `npm run format:check` | Prettier (`npm run format` fixes it)                                 |
| `npm run typecheck`    | Strict TypeScript                                                    |

The first time, `npx playwright install chromium` downloads the test browser (or use an installed Edge: `PW_CHANNEL=msedge npm run test:e2e`). If the layout test fails in CI, the `informe-maquetacion` artifact has a screenshot of every screen at every size.

You do not have to run everything locally: **CI runs all of it on every pull request** and is the source of truth.

## Sending a pull request

1. Fork the repository and create a branch from an up-to-date `main`: `git switch -c short-description`.
2. Make your change, with tests for any logic you add or fix.
3. Run `npx prettier --write` on every file you created or changed (Markdown included), or the format check will fail.
4. Push and open a pull request. Fill in the template: what changes and how you tested it. Link the issue it closes (`Closes #12`).
5. CI must pass (`check` and `layout`). A maintainer reviews it, may ask for changes, and squash-merges it when it is ready.

`main` is protected: nobody, maintainers included, can push to it directly. Every merge into `main` is deployed to production on GitHub Pages, so keep pull requests small and focused; one topic per pull request is much easier to review.

Commit messages: short and in the imperative mood, e.g. "Add CSV export", "Fix the day-31 calculation". English or Spanish are both fine.

## Code conventions

- **Strict TypeScript.** No `any` unless there is a good, commented reason.
- **Logic lives outside React.** Calculations, merging, recurring charges and formatting are pure functions in `src/domain` and `src/lib`, with tests next to them (`*.test.ts`). Components only display data and call `src/data/repo.ts`.
- **Every write goes through `src/data/repo.ts`**, which sets `updatedAt` and queues the row for sync. Never write to IndexedDB directly from the UI.
- **Money is integer cents.** Use `parseAmount` to read user input and `fmt.money` to display it.
- **Dates are `yyyy-mm-dd` strings.** Use the helpers in `src/lib/dates.ts` (they do not depend on the time zone).
- **No hard-coded text in components:** every string lives in `src/i18n/es.ts` and `src/i18n/en.ts` and is used with `t('key')`.
- **SVG icons, never emoji.** Use [Lucide](https://lucide.dev). Category icons come from `src/components/categoryIcons.ts`.
- **Accessibility:** touch targets of 44 px or more, `aria-label` on icon-only buttons, and information never conveyed by colour alone.
- **If you change the spreadsheet format**, bump `SCHEMA_VERSION` in `src/sync/sheetSchema.ts` and add the matching migration. Existing users' sheets must keep working.
- Code comments are in Spanish, like the rest of the codebase; English comments in your contribution are fine too.

## Adding a language

1. Copy `src/i18n/en.ts` to, say, `src/i18n/fr.ts`, export `export const fr: Messages = { ... }` and translate the values. TypeScript and `src/i18n/i18n.test.ts` will tell you about missing keys or `{placeholders}`.
2. Translate the privacy policy too (`src/i18n/privacy.en.ts` → `privacy.fr.ts`).
3. Register both in `src/i18n/index.ts` (`catalogs` and `privacy`) and add the language to `LANGUAGES` in `src/i18n/language.ts`. It then shows up in the Settings language picker.
4. Spreadsheet column headers stay in Spanish in every language, so do not translate those.

## Licence of contributions

Ducado is licensed under the [GNU General Public License v3.0 or later](LICENSE). By submitting a contribution you agree that it is distributed under that same licence. You keep the copyright of your work; there is no CLA to sign.
