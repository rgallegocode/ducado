<div align="center">

<img src="docs/screenshots/hero.webp" alt="Ducado: five phone screens showing spending by category, the add-expense form, the home summary and the investment projection, in light and dark mode">

# Ducado

**An offline-first personal finance PWA with conflict-free sync to the user's own Google Sheet.**<br>
No backend, no database, €0 infrastructure, and nobody but you can read your data.

[![CI](https://github.com/rgallegocode/ducado/actions/workflows/ci.yml/badge.svg)](https://github.com/rgallegocode/ducado/actions/workflows/ci.yml)
[![Deploy](https://github.com/rgallegocode/ducado/actions/workflows/deploy.yml/badge.svg)](https://github.com/rgallegocode/ducado/actions/workflows/deploy.yml)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-offline--first-2f5d50)
[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0--or--later-8a6532)](LICENSE)

### [Try the live demo →](https://rgallegocode.github.io/ducado/)

<sub>Open it and tap <b>Sign in with Google</b>: nothing to install or configure. Just browsing? Tap <b>Try the demo</b> for realistic sample data, in English or Spanish.</sub>

</div>

---

## Why Ducado exists

I wanted a budgeting app that ticked three boxes at once, and could not find one:

1. **Actually free:** not freemium, no trial, no "premium" tier holding back sync or charts.
2. **Private:** my spending is nobody's business model. No account on someone else's server, no analytics, no ads.
3. **Easy to sync** across all my devices, without setting up a server.

So I built it. Ducado is not a demo project: it is **in production**, I use it every day to track my own money, and so do several friends. It is open source under the GPL-3.0-or-later licence, so anyone can use it, read exactly what it does with their data, or host their own copy, as long as what they build on it stays open too.

## At a glance

|                          |                                                                                                                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What it is**           | A mobile-first expense tracker, budget planner and index-fund portfolio tracker, installable as an app and fully usable offline.                                                                                          |
| **Status**               | In production and in daily use by the author and several friends. Free and open source (GPL-3.0-or-later).                                                                                                                |
| **The interesting part** | A hand-written sync engine that merges several devices into a Google Sheet with no server: client-side UUIDs, last-write-wins, tombstones and deterministic ids.                                                          |
| **Architecture**         | Static site on GitHub Pages → the browser talks straight to Google APIs with OAuth 2.0 (GIS). IndexedDB is the source of truth on each device.                                                                            |
| **Privacy by design**    | Requests only the `drive.file` scope: the app can see the one spreadsheet it creates, never the rest of your Drive.                                                                                                       |
| **Quality**              | 220 unit and UI tests (pure domain logic, a multi-device sync simulation, full UI flows) plus Playwright layout tests on 7 screen sizes in Spanish and 3 in English. `main` is protected: nothing merges until CI passes. |
| **Footprint**            | ~160 KB of JavaScript gzipped. No UI library, no router library, no analytics.                                                                                                                                            |

## Log an expense in under 5 seconds

<img src="docs/screenshots/add-expense.webp" width="260" align="right" alt="Animation: tap +, type 4.50, pick Coffee, save. A toast warns that 83% of the coffee budget is used with 14 days to go.">

Amount → category → keyboard ✓. Built for one hand: the numeric keyboard opens by itself, picking a category does not close it, the Save button sticks right above the keyboard, and categories are sorted by how often you use them.

The moment you save, the app checks your budget and tells you if you are about to overspend: _“Coffee: 83% of the budget used with 14 days to go”_.

Everything after that happens in the background: the expense lands in IndexedDB instantly, joins an outbox queue and is pushed to your Google Sheet when there is a connection.

<br clear="right">

## Features

- **Home:** what you spent this month, how much is left, **how much you can spend today** and whether you are ahead of or behind your expected pace.
- **Budgets** per category and month, with green / amber / red progress bars and one-tap “copy last month”.
- **Recurring expenses** (monthly, yearly, weekly) that generate themselves each period, with the yearly cost of your subscriptions and a nudge on old ones: _“Active for 45 months. Still using it?”_.
- **Income and savings goal (“pay yourself first”):** a % of income or a fixed amount, discounting the recurring bills still to come.
- **Insights:** spending by category as a donut chart (tap a slice to see its expenses), 12-month savings-rate chart, 6-month spending trend, categories rising above your average, and the **latte factor** (small frequent purchases projected over a year).
- **Investments:** index funds, ETFs and ETPs with current value, gain, **annualised return (IRR)**, portfolio weight and a 30-year compound-interest projection. Prices update on their own.
- **Net worth:** account balance kept up to date with every entry, plus the value of your investments.
- **Self-healing sync:** network or Google hiccups retry on their own (10 s, 30 s, 1 min…) and the one-hour Google token is renewed on your next tap before it expires. “Reconnect” only shows up when Google genuinely needs you.
- **Search** across your whole history, **CSV export**, and “open my data in Google Sheets”.
- **English and Spanish UI**, switchable in Settings, with locale-aware currency, dates and number input.
- **Installable** from the Home screen, with step-by-step instructions on iPhone and iPad.
- **Mobile-first layout** checked automatically from 320 px phones to desktop. Light and dark themes, keyboard and screen-reader accessible.

<p align="center">
  <img src="docs/screenshots/light-home.webp" width="190" alt="Home: spent this month, what you can spend today and spending by category">
  <img src="docs/screenshots/light-pie.webp" width="190" alt="Insights: donut chart of spending by category">
  <img src="docs/screenshots/light-savings.webp" width="190" alt="Insights: savings rate over the last 12 months against your goal">
  <img src="docs/screenshots/light-budget.webp" width="190" alt="Budget per category with progress bars">
</p>
<p align="center">
  <img src="docs/screenshots/light-recurring.webp" width="190" alt="Recurring expenses with monthly and yearly cost">
  <img src="docs/screenshots/light-projection.webp" width="190" alt="Investment projection: monthly contribution, annual return and a 30-year chart">
  <img src="docs/screenshots/dark-home.webp" width="190" alt="Home screen in dark mode">
  <img src="docs/screenshots/light-settings.webp" width="190" alt="Settings with the English / Spanish language switch">
</p>

## Limitations

Know these before relying on it:

- **Euros only.** Amounts are formatted in EUR; there is no multi-currency support.
- **Sync needs a Google account.** Without one you can only use the demo, whose data is not saved anywhere.
- **No bank connection.** Every expense is entered by hand (or generated by a recurring rule); there is no import from your bank.
- **Last write wins, per record.** If two devices edit the _same_ expense while offline, the most recent edit is kept and the other one is lost. Different records never conflict.
- **Unsynced changes live only on the device.** Clearing the browser's site data before a sync deletes them.
- **Investment prices are delayed** (every 30 minutes during European market hours, from Yahoo Finance) and only cover the products in [`scripts/catalog.json`](scripts/catalog.json).
- **Hourly Google window** for renewing access, unless you deploy the optional [`auth-server/`](auth-server/README.md) Worker.
- **Two languages**, English and Spanish. [Translations are welcome](CONTRIBUTING.md#adding-a-language).

## Architecture

```mermaid
flowchart LR
    subgraph Device["User's device (browser / installed PWA)"]
        UI["React UI"] -->|"write + enqueue"| IDB[("IndexedDB<br/>source of truth")]
        IDB -->|"live queries"| UI
        IDB --> Sync["Sync engine<br/>(pure merge functions)"]
    end
    Sync <-->|"OAuth 2.0 · drive.file<br/>Sheets & Drive REST"| Sheet[("User's Google Sheet<br/>replica")]
    Pages["GitHub Pages<br/>static files + precios.json"] -.->|"app shell & prices"| Device
    Actions["GitHub Actions<br/>cron: Yahoo Finance prices"] -.-> Pages
```

### How one sync round works

```mermaid
sequenceDiagram
    autonumber
    participant UI as UI (React)
    participant IDB as IndexedDB (device)
    participant Sync as Sync engine
    participant GS as User's Google Sheet

    UI->>IDB: Save expense (UUID, updatedAt) + outbox entry
    Note over UI,IDB: The UI updates instantly, online or offline
    IDB-->>Sync: change notification (debounced 1 s)
    Sync->>GS: values.batchGet across all tabs
    GS-->>Sync: rows
    Sync->>Sync: drop duplicate ids + merge by id (newest updatedAt wins)
    Sync->>IDB: apply remote changes, generate due recurring charges
    Sync->>GS: new rows via values.append, edits to their exact row via values.batchUpdate
    Sync->>IDB: clear outbox entries uploaded with no edits in between
```

The spreadsheet (“Finanzas App”) has nine tabs: expenses, recurring, budgets, categories, holdings, transactions, income, settings and a meta tab with the schema version. When the app is updated, new tabs are created automatically (`planUpgrade` in `src/sync/sheetSchema.ts`). It is a normal spreadsheet you can open, read and build your own pivot tables on.

## Engineering decisions

### Why Google Sheets instead of Firebase or Supabase?

- **€0 forever, zero maintenance:** no quotas, no free tier to outgrow, no server to watch. Every user brings their own storage.
- **Privacy that is enforced, not promised:** with Firebase everyone's data would live in _my_ project and you would have to trust my security rules. Here it lives in _your_ Drive and I have no technical way to reach it.
- **You own readable data:** no export needed to leave.
- **Trade-off:** Sheets is not a database (no transactions, no queries). So IndexedDB is the source of truth on the device, Sheets is the replica, and the merge logic lives in the client.

### Avoiding duplicates and conflicts without a server

- **Client-generated ids:** every record gets a UUID before it is saved. If an upload is retried (say the `append` response was lost), the next download sees the id already in the sheet and does not add it again.
- **Last write wins:** every row carries `updatedAt`; merging by id keeps the newest version, local or remote.
- **Tombstones:** deleting marks the row as deleted instead of removing it, so a device that still has the expense cannot “resurrect” it.
- **Deterministic recurring ids:** a period's charge has id `recurringId-period` (e.g. `rent-2026-11`). Two phones opening the app at once generate _exactly_ the same row; if both upload it, the next sync keeps one. Generated charges carry a minimal timestamp, so any edit of yours always wins.
- **Never rewrite the whole sheet:** inserts with `values.append`, edits and deletes on that id's row with `values.batchUpdate`.
- **Skip unchanged downloads:** with nothing to upload, the Drive file version is compared with the last one seen; if equal, a sync costs a few bytes. A full download still happens at least every 15 minutes.
- All of it is **pure functions** (`src/domain/merge.ts`, `src/domain/recurring.ts`) covered by unit tests plus an integration test that simulates several devices against an in-memory sheet (`src/sync/engine.test.ts`).

### Investment prices without a backend

Quote APIs block browser calls (CORS) and official feeds for European funds are paid. So:

1. The [`prices.yml`](.github/workflows/prices.yml) workflow runs on GitHub Actions every 30 minutes during European market hours and three times a day otherwise.
2. [`scripts/update-prices.ts`](scripts/update-prices.ts) fetches the latest price of every product in [`scripts/catalog.json`](scripts/catalog.json) (by ISIN) from Yahoo Finance and stores it on the `precios` branch as a single, overwritten commit.
3. If prices changed, it re-triggers the deploy, which publishes `precios.json` next to the app on GitHub Pages.
4. The app downloads it from its own origin and caches it in IndexedDB for offline use.

The file is public and anonymous: the catalogue holds the most common index funds, not anyone's portfolio, and the app sends nothing when fetching it.

### Why the `drive.file` scope?

It is the smallest possible permission: the app can only see and modify files it created. Google classes it as **non-sensitive**, so publishing the app needs no security audit, and finding the sheet from a second device still works because only the app's own files are visible.

### Smaller decisions

- **Money as integer cents** everywhere, so `0.1 + 0.2` never shows up.
- **No UI or routing library:** hand-written CSS with design tokens and a tiny router over the History API.
- **SVG icons only** ([Lucide](https://lucide.dev)), never emoji: identical on every OS and they inherit the theme colour.
- **i18n without a library:** typed message catalogues (`src/i18n/es.ts`, `src/i18n/en.ts`) where a test checks that every language has the same keys and `{placeholders}`; formatting goes through `Intl`. The spreadsheet keeps fixed Spanish column headers in every language, so the data format never depends on the UI language.
- **Privacy-preserving loading:** Google's sign-in script is only loaded for signed-in users or when you are about to tap “Sign in with Google”; the demo never contacts Google.

## Tech stack

| Area            | Choice                                                                      |
| --------------- | --------------------------------------------------------------------------- |
| UI              | React 19, TypeScript (strict), hand-written CSS, Lucide icons               |
| Local data      | IndexedDB via Dexie, outbox queue for pending writes                        |
| Sync & auth     | Google Sheets API v4, Drive API v3, Google Identity Services (OAuth 2.0)    |
| PWA             | vite-plugin-pwa (Workbox): offline app shell, installable                   |
| Tooling         | Vite, Vitest, Testing Library, fake-indexeddb, Playwright, ESLint, Prettier |
| CI/CD & hosting | GitHub Actions (CI, deploy, price cron), GitHub Pages                       |

## Run it locally

```bash
npm install
npm run dev        # http://localhost:5173/ducado/  → “Try the demo”
```

| Command             | What it does                                                             |
| ------------------- | ------------------------------------------------------------------------ |
| `npm run dev`       | Development server                                                       |
| `npm test`          | Tests (Vitest): logic, sync and UI                                       |
| `npm run test:e2e`  | Layout on phone, tablet and desktop, in Spanish and English (Playwright) |
| `npm run lint`      | ESLint                                                                   |
| `npm run format`    | Prettier                                                                 |
| `npm run typecheck` | Strict TypeScript                                                        |
| `npm run build`     | Production build into `dist/`                                            |

`main` is protected: every change arrives through a pull request that must pass lint, formatting, type checks, unit tests and the Playwright layout suite. Every merge into `main` is built and deployed to GitHub Pages.

```
src/
  domain/      Pure logic: types, merge, recurring, budgets, stats, investments (+ tests)
  sync/        Google Identity Services, Sheets/Drive REST client, sync engine (+ tests)
  data/        IndexedDB (Dexie), writes with outbox queue, demo data
  lib/         Dates, money, Intl formatting, CSV (+ tests)
  i18n/        UI strings (Spanish and English) and privacy policy
  app/         Session, router, data hooks, toasts
  components/  and screens/  UI
```

## Deploy your own instance

Anyone can host their own copy for free with a GitHub and a Google account.

<details>
<summary><b>1. Fork and GitHub Pages</b></summary>

1. Fork this repository. Your app will live at `https://<your-user>.github.io/<repo-name>/`; the workflow derives the path from the repo name.
2. In your fork: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. In **Actions**, enable workflows if asked and run “Deploy a GitHub Pages” (or push to `main`). A couple of minutes later the app is live and the demo works.

</details>

<details>
<summary><b>2. Google Client ID (for sign-in)</b></summary>

In [Google Cloud Console](https://console.cloud.google.com/):

1. **Create a project.**
2. **Enable the APIs:** in _APIs & Services → Library_, enable **Google Sheets API** and **Google Drive API** (Drive is used to find the sheet from another device; with `drive.file` it only sees the app's files).
3. **Configure the OAuth consent screen** (_Google Auth Platform → Branding / Audience_):
   - User type: **External**.
   - App name, support email and developer contact email.
   - Home page: `https://<your-user>.github.io/<repo>/`
   - Privacy policy: `https://<your-user>.github.io/<repo>/privacidad`
   - Authorised domains: `<your-user>.github.io`
   - **Data access / Scopes:** add `https://www.googleapis.com/auth/drive.file`.
   - While in **testing mode**, only the accounts listed under _Test users_ can sign in (add yours). To open it to everyone, click **Publish app**; with a single non-sensitive scope no security review is required.
4. **Create the client:** _Clients → Create client → Web application_.
   - **Authorised JavaScript origins:** only `https://<your-user>.github.io`
   - No redirect URIs are needed.
   - Copy the **client ID** (`xxxx.apps.googleusercontent.com`). It is not a secret: it ships in the public web code.
   - For local development, create a **second** client with `http://localhost:5173` as its only origin and put its ID in `.env.local`. Keeping `localhost` out of the production client stops anything served on that port of a user's computer from asking for access in your app's name.
5. In your fork: **Settings → Secrets and variables → Actions → Variables → New repository variable** named `VITE_GOOGLE_CLIENT_ID` with the client ID as value.
6. Re-run the deploy workflow. “Sign in with Google” now works.
7. Optional: run “Precios de inversiones” once in **Actions** to create the `precios` branch (it then runs on its own).

</details>

<details>
<summary><b>3. Optional: no Google window every hour</b></summary>

Google only gives a browser one-hour tokens, and renewing one briefly opens Google's window. The tiny Cloudflare Worker in [`auth-server/`](auth-server/README.md) holds an encrypted refresh token so the app gets new tokens silently: users sign in once and never see that window again. Setup steps are in [auth-server/README.md](auth-server/README.md); without it the app works as before.

</details>

<details>
<summary><b>4. Locally with sign-in</b></summary>

```bash
cp .env.example .env.local   # paste your VITE_GOOGLE_CLIENT_ID
npm install
npm run dev
```

`VITE_DEFAULT_LANG` (`es` or `en`) optionally sets the initial UI language; by default the app starts in English and each user can switch in Settings.

</details>

## Privacy

- A static site on GitHub Pages: your browser talks **directly** to Google.
- Only the `drive.file` scope: the app sees **just the sheet it creates**.
- No analytics, no tracking cookies, no third parties. The optional token-renewal Worker only handles Google sign-in tokens (stored encrypted), never your data.
- Full policy (English and Spanish): [/privacidad](https://rgallegocode.github.io/ducado/privacidad).

## Contributing

Issues and pull requests are welcome, and you can run the app locally in about two minutes with no Google account. Start here:

- [CONTRIBUTING.md](CONTRIBUTING.md): how to report bugs, propose changes, run the tests and send a pull request.
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md): how we treat each other.
- [GOVERNANCE.md](GOVERNANCE.md): roles and how decisions are made (BDFL model).
- [SECURITY.md](SECURITY.md): how to report a vulnerability privately.

## License

Copyright © 2026 rgallegocode and contributors.

Ducado is free software: you can redistribute it and/or modify it under the terms of the [GNU General Public License](LICENSE) as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. Any modified version you distribute must be released under the same licence, with its source code.
