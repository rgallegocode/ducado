# Governance

This document explains who does what in Ducado and how decisions are made.

## Model: BDFL (Benevolent Dictator For Life)

Ducado follows the **BDFL** model. The project's creator, [@rgallegocode](https://github.com/rgallegocode), is the Benevolent Dictator For Life and has the **final say on every decision**: direction, scope, features, design, code, releases, maintainers and this document.

"Benevolent" means the BDFL listens before deciding, explains the reasons for important decisions in public and acts in the interest of the project and its users. "For life" means the role does not expire and is not elected; it only changes hands as described in [Succession](#succession).

There are no votes. Discussion is welcome and encouraged, and it shapes decisions, but it does not replace them.

## Roles

### Users

Anyone who uses the app. Users help by reporting bugs, suggesting improvements and telling others about the project.

### Contributors

Anyone who contributes anything: an issue, a review comment, a translation, docs or code. No permission is needed: read [CONTRIBUTING.md](CONTRIBUTING.md) and open an issue or a pull request.

### Maintainers

Contributors the BDFL trusts with write access to the repository. Maintainers act on the BDFL's behalf, and every decision they make can be reviewed and reversed by the BDFL. Maintainers:

- triage issues and apply labels,
- review and merge small pull requests (see below),
- keep CI green and the production deployment healthy,
- uphold the [Code of Conduct](CODE_OF_CONDUCT.md).

Maintainers are appointed and removed by the BDFL. A good record of contributions and reviews is the usual way in, but it is not a right.

### BDFL

The BDFL:

- sets the project's direction and scope (see "What we are building" in [CONTRIBUTING.md](CONTRIBUTING.md)),
- approves or rejects any change, including those already accepted by a maintainer,
- manages repository settings, secrets, the production deployment and the Google Cloud project behind the official instance,
- appoints and removes maintainers,
- resolves any disagreement, with the final word.

## How decisions are made

1. **Small changes** (bug fixes, docs, refactors, small UI tweaks): a pull request that passes CI and is approved by a maintainer or the BDFL can be merged.
2. **Larger changes** (new features, changes to the spreadsheet format, new dependencies, anything touching sign-in or privacy): open an issue first. Anyone can give their opinion; the BDFL decides and leaves the decision, and the reason, in the issue.
3. **Disagreements:** if contributors or maintainers do not agree, the BDFL decides. That decision is final.

Decisions and their reasons are recorded in the corresponding issue or pull request, so anyone can find out later why something is the way it is.

## Commitments of the BDFL

Being a benevolent dictator means keeping some promises to the community:

- **Users own their data.** It stays on their device and in their own Google Sheet; no server stores user data.
- **No analytics or tracking.**
- **The licence stays copyleft** (GPL-3.0-or-later), so every derived version remains free software.
- **Decisions are explained in public**, not made in private.

## Succession

If the BDFL decides to step down, or is unable to continue, they name a successor among the maintainers, publicly, in an issue. If no successor has been named, the maintainers choose one among themselves. If there are no maintainers, the project can continue in a fork under the GPL, as any free software can.

## Code of Conduct

Everyone taking part in the project follows the [Code of Conduct](CODE_OF_CONDUCT.md). Maintainers enforce it; the BDFL handles reports involving a maintainer and has the final say on any enforcement decision.
