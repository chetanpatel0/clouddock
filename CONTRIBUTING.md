# Contributing to CloudDock

Thanks for wanting to make CloudDock better. This guide covers the development setup, the kinds of
contributions that help most, and the checks a pull request needs before it can be merged.

By contributing, you agree that your contribution is licensed under the Apache License 2.0 and that
you have the right to submit it. You keep the copyright to your work; you grant the project the same
permissions every user receives under Apache-2.0.

---

## Ways to contribute

You do not need to write code to help.

- **Report a bug** with the exact version, Windows version, steps to reproduce, expected result, and
  actual result.
- **Test a provider** you actually use. Report which flows work: browse, index, preview, upload,
  download, rename, delete, mount, and sign-in.
- **Improve a provider guide** in [`shared/guides.ts`](shared/guides.ts). Guides should use the
  provider's current UI, not remembered labels.
- **Improve the docs** in `README.md`, `CHANGELOG.md`, `SECURITY.md`, or this file.
- **Add tests** for mounts, transfers, search, duplicates, backup/restore, or encryption.
- **Improve accessibility** — keyboard navigation, focus order, screen-reader labels, contrast, and
  reduced motion.
- **Propose a feature** with the problem it solves, not only the UI you want.

Please do **not** include passwords, OAuth tokens, cookies, API keys, personal file paths, or
screenshots containing them in public issues or pull requests.

---

## Development setup

### Requirements

- Windows 10 or 11, x64.
- Node.js 22 or newer.
- npm 10 or newer.
- Git.
- Optional: WinFsp for testing cloud drive letters.
- Optional: Visual Studio Build Tools only if a native dependency needs rebuilding.

### First run

```powershell
git clone https://github.com/chetanpatel0/clouddock.git
cd clouddock
npm ci
npm run rclone
npm run providers
npm run typecheck
npm run build
npm run smoke
```

`npm run rclone` downloads rclone-extra into `resources/bin/rclone.exe` (about 87 MB). The binary is
not committed. `npm run providers` regenerates `shared/providerCatalog.ts` from that binary; do not
hand-edit the generated catalog.

### Run the app

```powershell
npm run dev
```

The Vite renderer and the Electron main process start together. Changes to `src/` hot-reload;
changes to `electron/`, `shared/`, or `scripts/` may need a restart.

### Useful commands

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | TypeScript only, no build output |
| `npm run build` | Typecheck and build the renderer/main bundles |
| `npm run smoke` | Headless end-to-end UI and engine smoke test; writes screenshots to `smoke/` |
| `npm run dist` | Unpacked app in `release/win-unpacked` |
| `npm run dist:all` | ZIP, portable `.exe`, and NSIS installer |
| `npm run checksums` | Rebuild `release/SHA256SUMS.txt` from the three release assets |
| `npm run rclone` | Download the bundled rclone-extra build |
| `npm run providers` | Regenerate the provider catalog |
| `npm run icon` | Regenerate the app icon from `logo.png` |

---

## Project layout

```text
clouddock/
  electron/          Electron main process: windows, IPC, mounts, transfers, backup, security
  src/               React renderer: pages, components, store, styles
  shared/            Types, provider catalog, provider guides, shared constants
  scripts/           rclone download, provider generation, icon generation, checksums
  resources/bin/     rclone licence and the downloaded rclone.exe (binary is git-ignored)
  build/             Installer icons and build resources
  docs/screenshots/  Screenshots used by the README
  release/           Built artifacts (git-ignored)
```

The app is intentionally local-first. New features should not add a CloudDock account, telemetry,
analytics, a remote database, or an update phone-home.

### Where to change what

| Change | File |
| --- | --- |
| Provider sign-in steps, cookies, login URLs | `shared/guides.ts` |
| Provider catalog or backend metadata | Run `npm run providers`; do not hand-edit `shared/providerCatalog.ts` |
| Add Location flow and provider forms | `src/components/AddSourceModal.tsx` |
| Mount behaviour and drive labels | `electron/mounts.ts`, `src/pages/Mounts.tsx` |
| Transfer queue, chunking, retries | `electron/transfers.ts`, `src/pages/Transfers.tsx` |
| Search, duplicates, indexing | `electron/search.ts`, `electron/duplicates.ts`, `electron/indexer.ts` |
| Backup, app lock, vaults | `electron/backup.ts`, `electron/secure.ts`, `electron/encryption.ts` |
| Tray menu and app lifecycle | `electron/main.ts` |
| Theme, density, custom CSS | `src/pages/Customize.tsx`, renderer styles |
| Tour steps | `src/components/Tutorial.tsx` |

---

## Code style

- Match the existing style: tabs for indentation, single quotes, semicolons, TypeScript everywhere.
- Keep renderer code in `src/`, Node/Electron code in `electron/`, and shared types in `shared/`.
- Prefer small, focused changes over a large rewrite.
- Do not add a dependency without discussing it in an issue first. CloudDock keeps its install small
  and its supply chain auditable.
- Do not use `any` to silence a type error; narrow the type or add a precise interface.
- Keep user-facing strings clear and actionable. Error messages should say what failed and what to do
  next.
- Never log credentials, tokens, cookies, or full user paths.
- Keep all application state inside the resolved `CloudDockData` folder; do not add separate
  `%APPDATA%` or `%LOCALAPPDATA%` writes outside that folder.

---

## Provider guide contributions

Provider guides live in [`shared/guides.ts`](shared/guides.ts). A good guide:

1. Names the exact button or menu item the provider currently shows.
2. Says whether the flow uses OAuth, a cookie, an API token, or a username/password.
3. Explains what to do when the provider blocks an embedded browser.
4. Names the cookie or token CloudDock needs, if any.
5. Links to the provider's official documentation when one exists.
6. Includes a short "known limitations" note when the provider has one.

Test the guide in both paths where possible:

- **CloudDock Browser** — built-in Chromium.
- **Installed browser** — Chrome, Edge, Firefox, Brave, or a manually chosen `.exe`.

If a provider changes its UI, update the guide and include the date you verified it in the pull
request description.

---

## Pull request checklist

Before opening a pull request:

- [ ] `npm run typecheck` passes.
- [ ] `npm run build` passes.
- [ ] `npm run smoke` passes, or the pull request explains why smoke could not run.
- [ ] The change is focused; unrelated formatting or refactors are separate.
- [ ] New behaviour has a manual test note (what you clicked, what you expected, what happened).
- [ ] Provider changes were tested with a real account, or the limitation is stated.
- [ ] Screenshots are updated if the UI changed.
- [ ] No credentials, tokens, cookies, personal paths, or generated binaries are included.
- [ ] `CHANGELOG.md` is updated for user-visible changes.
- [ ] Documentation is updated when behaviour or setup changes.

### Commit messages

Use a short imperative subject, then a body when the reason is not obvious:

```text
mounts: keep Explorer responsive with many cloud accounts

Cache directory listings for five minutes and poll providers once a minute.
Explorer no longer re-lists every provider on each navigation.
```

Prefixes that fit the project: `mounts:`, `transfers:`, `files:`, `search:`, `providers:`, `ui:`,
`docs:`, `build:`, `fix:`, `security:`.

### Branch and pull request flow

```powershell
git checkout -b fix/provider-guide
# make changes
npm run typecheck
npm run build
npm run smoke
git add .
git commit -m "providers: correct the Terabox cookie steps"
git push -u origin fix/provider-guide
```

Open the pull request against `main`. Describe the problem, the change, how you tested it, and any
known limitation. Link the issue it fixes with `Fixes #123` when applicable.

Small pull requests are reviewed faster. If you plan a large feature, open an issue first so the
approach can be discussed before you spend days on it.

---

## Testing notes

### Smoke test

`npm run smoke` launches the packaged UI in a headless smoke mode. It exercises the main pages,
mounts, transfers, provider guides, browser chooser, tour, backup/restore, and writes screenshots to
`smoke/`. The screenshots are test output and are not committed.

### Manual test matrix

For a change that touches cloud behaviour, test at least:

1. A local folder source: index, search, preview, rename, delete, restore from Recycle Bin.
2. A cloud source you own: browse, index, upload, download, rename, delete.
3. A mount: mount, open in Explorer, copy a file in and out, unmount.
4. A transfer: pause, resume, cancel, retry, open destination.
5. A sign-in flow: built-in browser and an installed browser.

If you cannot test a provider, say so in the pull request instead of claiming it works.

---

## Release process

Maintainers build releases only after the checks above pass:

```powershell
npm ci
npm run rclone
npm run providers
npm run typecheck
npm run build
npm run smoke
npm run dist:all
npm run checksums
```

Then:

1. Update `CHANGELOG.md` with the version, date, and user-visible changes.
2. Bump `version` in `package.json` and `package-lock.json`.
3. Rebuild the artifacts and regenerate `release/SHA256SUMS.txt`.
4. Create a Git tag such as `v2.0.0`.
5. Publish a GitHub Release with the ZIP, portable `.exe`, installer, and `SHA256SUMS.txt`.
6. Never upload `win-unpacked/`, `builder-debug.yml`, or `.blockmap` files as release assets.

See [`GITHUB-PUBLISHING.md`](https://github.com/chetanpatel0/clouddock/blob/main/GITHUB-PUBLISHING.md)
for the click-by-click release walkthrough.

---

## Security

Do not open a public issue for a vulnerability. Use GitHub's private security advisory flow as
described in [`SECURITY.md`](SECURITY.md). If you accidentally include a token or cookie in a public
post, revoke it with the provider immediately.

---

## Code of conduct

Be direct, kind, and specific. Assume good intent. Critique the code, not the person. Harassment,
discrimination, and personal attacks are not welcome. Maintainers may edit or remove comments and
close contributions that violate these expectations.

---

## Credit

Contributors are credited in release notes and, for significant work, in the README credits section.
If you want a different name or link, say so in your pull request.
