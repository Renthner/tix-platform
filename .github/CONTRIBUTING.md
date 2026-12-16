# Contributing

**English** | [Deutsch](https://github.com/Renthner/tix-platform/blob/main/.github/CONTRIBUTING.de.md)

Thank you for helping! Bug reports, documentation fixes and pull requests are welcome.

## Licence

TIX is free software under the [GNU Affero General Public License v3.0 only](https://github.com/Renthner/tix-platform/blob/main/LICENSE)
(AGPL-3.0-only). Inbound = outbound: by contributing you agree that your contribution is licensed
under the AGPL-3.0-only as well. Please read the plain-words summary in the
[README](https://github.com/Renthner/tix-platform/blob/main/README.md#licence) first.

Running a **modified** version as a network service (e.g. your own ticket shop) obliges you to offer
its complete source code to the shop's users (AGPL-3.0 § 13). The admin account menu links to the
update repository (Settings → General, empty = the repository the release was built from); point it
at your public fork and add a link to it in the shop footer.

## Development setup

See [Development in the README](https://github.com/Renthner/tix-platform/blob/main/README.md#development): Node.js 24.7+, pnpm, Docker, then
`pnpm install`, `pnpm infra:up`, `pnpm db:migrate && pnpm db:seed`, `pnpm dev`. The Android app
(`apps/android`) is a separate Gradle build, see [apps/android/README.md](https://github.com/Renthner/tix-platform/blob/main/apps/android/README.md).

## Before you open a pull request

- `pnpm typecheck` and `pnpm test` pass (the database/Redis integration tests only run with `TIX_TEST_THROWAWAY=1`, `TEST_DATABASE_URL` and `TEST_REDIS_URL` pointing at a throw-away server; otherwise they are skipped).
- Changes to the shop, checkout or admin UI: run `pnpm test:e2e` (see below).
- Run `pnpm prettier --check` on the files you changed (`pnpm prettier --write` fixes them).
- **Every user-visible text exists in English and German.** Texts live in
  `apps/web/messages/en/*.json` and `apps/web/messages/de/*.json`; `pnpm test` checks that both
  have the same keys. The Android app has `values/` and `values-de/` with the same rule.
- Database changes need a migration (`pnpm db:generate`). Never edit a migration that was
  released. Constraints on large tables are added as `NOT VALID` and checked later with `VALIDATE CONSTRAINT`;
  big index builds go into their own migration file (the runner uses one transaction, so `CONCURRENTLY` needs a
  runner change first). Details in
  [docs/reference/DATABASE.md](https://github.com/Renthner/tix-platform/blob/main/docs/reference/DATABASE.md#migration-rules).
- Nothing organisation-specific in the repository: no real names, domains, bank data or secrets.
  Business settings belong in the Admin Portal, not in code.
- Update the documentation and add a line under `[Unreleased]` in [CHANGELOG.md](https://github.com/Renthner/tix-platform/blob/main/CHANGELOG.md)
  when behaviour changes.

## End-to-end tests

`pnpm test:e2e` runs the Playwright suite in `apps/e2e/` (shop, admin, CSP, accessibility checks
with axe, and more) against an isolated Docker stack: it builds the single `tix` image of your
working tree, starts it as compose project `tix-e2e` on port 18090 (nothing else on your machine is
touched), creates an admin, seeds the demo event, runs the tests and removes the stack again. Needs
Docker, `pnpm install` and the browser once: `npx playwright install chromium`.

| Variable           | Effect                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------- |
| `E2E_SKIP_BUILD=1` | Reuse the image of the last run (`tix-e2e/tix:local`).                                 |
| `E2E_KEEP=1`       | Leave the stack running afterwards; prints the admin login and the command to stop it. |
| `E2E_PORT`         | Change the HTTP port (default 18090).                                                  |

Run single tests with `pnpm test:e2e -- shop.spec.ts` (arguments go to Playwright). The Playwright
projects in `apps/e2e/playwright.config.ts` list their spec files explicitly (`testMatch`): **a new
spec file must be added there**, otherwise it never runs. In CI the HTML report and traces are
uploaded on failure.

## Pull requests

- Keep them small and focused: one topic per pull request.
- Use short, imperative commit messages ("Fix seat release on cart expiry").
- Describe what changed and why, and how you tested it.
- For larger changes open an issue first so we can agree on the approach.

## Security problems

Please do not report them in public issues; see [SECURITY.md](https://github.com/Renthner/tix-platform/blob/main/.github/SECURITY.md).
