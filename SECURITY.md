# Security policy

Ducado handles Google sign-in tokens and people's financial data, so security reports are taken seriously.

## Supported versions

Only the latest version on `main`, which is what is deployed at [rgallegocode.github.io/app_finanzas](https://rgallegocode.github.io/app_finanzas/), receives fixes. Self-hosted forks should stay up to date with `main`.

## Reporting a vulnerability

**Please do not open a public issue.** Report it privately through GitHub: go to the [Security tab](https://github.com/rgallegocode/app_finanzas/security) and click **Report a vulnerability**.

Include, if you can:

- what the problem is and what an attacker could do with it,
- the steps or a proof of concept to reproduce it,
- the affected part (web app, sync engine, `auth-server/` Worker, price workflow).

You will get an answer within 7 days. Once the fix is deployed, the advisory is published and you are credited, unless you prefer not to be.

## Especially interesting areas

- The OAuth flow and token handling (`src/sync/auth.ts`, `auth-server/`).
- Anything that could make the app read or write files other than its own spreadsheet, or send data anywhere other than Google.
- Cross-site scripting through data stored in the spreadsheet (category names, notes).

Out of scope: the public Google OAuth client ID (it is not a secret), and the public `precios.json` price file.
