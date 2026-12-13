# Governance

This document explains who does what in Ducado and how decisions are made. It is deliberately small, because the project is small; it will grow when the community does.

## Model: benevolent dictator with lazy consensus

Ducado was created and is led by its author. Day-to-day decisions are made by **lazy consensus**, and the project lead has the final say when consensus cannot be reached.

## Roles

### Users

Anyone who uses the app. Users help by reporting bugs, suggesting improvements and telling others about the project.

### Contributors

Anyone who contributes anything: an issue, a review comment, a translation, docs or code. No permission is needed: read [CONTRIBUTING.md](CONTRIBUTING.md) and open an issue or a pull request.

### Maintainers

Contributors trusted with write access to the repository. Maintainers:

- triage issues and apply labels,
- review and merge pull requests (never their own without another maintainer's approval, once there is more than one maintainer),
- keep CI green and the production deployment healthy,
- uphold the [Code of Conduct](CODE_OF_CONDUCT.md).

**Becoming a maintainer:** after a sustained record of good contributions and reviews (as a guide, several merged pull requests over a few months), a maintainer may propose a contributor. The proposal passes if no maintainer objects within 7 days. Maintainers who are inactive for a year move to emeritus status and can come back by asking.

### Project lead

Currently the author, [@rgallegocode](https://github.com/rgallegocode). The project lead:

- sets the project's direction and scope (see "What we are building" in [CONTRIBUTING.md](CONTRIBUTING.md)),
- breaks ties when maintainers disagree,
- manages repository settings, secrets, the production deployment and the Google Cloud project behind the official instance,
- appoints and removes maintainers,
- can hand the role over to a maintainer, publicly, in an issue.

## How decisions are made

1. **Small changes** (bug fixes, docs, refactors, small UI tweaks): a pull request that passes CI and is approved by a maintainer is merged. This is lazy consensus: silence is consent.
2. **Larger changes** (new features, changes to the spreadsheet format, new dependencies, anything touching sign-in or privacy): first an issue describing the problem and the proposal. It stays open for discussion for **at least 7 days**. If no maintainer objects, it is accepted. Objections must come with a reason and, ideally, an alternative.
3. **No consensus:** if the discussion does not converge, maintainers vote in the issue (simple majority). On a tie, or while the project has a single maintainer, the project lead decides and explains why.
4. **Changes to scope, licence or this document** are decided by the project lead after a public discussion issue of at least 14 days.

Decisions and their reasons are recorded in the corresponding issue or pull request, so anyone can find out later why something is the way it is.

## Non-negotiables

Some principles are part of what Ducado is and are not open to a vote:

- **Users own their data.** It stays on their device and in their own Google Sheet; no server stores user data.
- **No analytics or tracking.**
- **The licence stays copyleft** (GPL-3.0-or-later), so every derived version remains free software.

## Code of Conduct

Everyone taking part in the project follows the [Code of Conduct](CODE_OF_CONDUCT.md). Maintainers enforce it; the project lead handles reports involving a maintainer.
