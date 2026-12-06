# Changelog

All notable changes to CloudDock are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

CloudDock 2.0.0 is the first public release. CloudDock 2.0.1 is a security and maintenance update,
and 2.0.2 fixes all-users installs. Earlier builds were private development snapshots and were not
tagged or published, so there is no reliable historical patch list to reproduce. If you have notes
for a pre-2.0 build, add them above 2.0.0.

---

## [Unreleased]

Nothing yet. Add upcoming user-visible changes here before a release.

---

## [2.0.2] — 2026-12-06

Bug-fix release for all-users installs. There are no feature changes.

### Fixed

- CloudDock now starts after an **all-users** install under `C:\Program Files`. Program Files is
  read-only for standard users, so an installed copy automatically keeps its data in
  `%LOCALAPPDATA%\CloudDock\CloudDockData` instead of failing with `EPERM` while creating
  `CloudDockData` beside `CloudDock.exe`.
- Each Windows user on an all-users install gets a private profile, so cloud credentials, cookies,
  and browser sessions are not shared between accounts.
- Portable ZIPs, the single-file portable launcher, and per-user installs keep the original
  beside-the-app `CloudDockData` layout.
- Updated the startup error message, in-app text, and README to explain the data location for each
  install type.

### Release assets

| Asset | Purpose |
| --- | --- |
| `CloudDock-2.0.2-x64.zip` | Portable ZIP build |
| `CloudDock-2.0.2-portable.exe` | Single-file portable launcher |
| `CloudDock-Setup-2.0.2.exe` | NSIS installer (per-user or all-users) |
| `SHA256SUMS.txt` | SHA-256 checksums for all three builds |

Download them from the [v2.0.2 release](https://github.com/chetanpatel0/clouddock/releases/tag/v2.0.2).

### Known issues

The [2.0.0 known issues](https://github.com/chetanpatel0/clouddock/blob/main/CHANGELOG.md#known-issues-in-200)
still apply. The builds remain unsigned, Google Drive still needs installed Chrome or Edge, and cloud
mounts still require WinFsp.

An all-users install starts each Windows user with a fresh private profile. If an administrator
previously created settings by running the old all-users build elevated, that old profile remains in
the install folder and is not copied automatically; use **Settings → Backup & transfer** to move
anything you need.

---

## [2.0.1] — 2026-12-05

Security and maintenance release. There are no feature changes.

### Changed

- Upgraded the bundled Electron runtime from 33.4.11 to 42.11.16, bringing the Chromium engine and
  Electron security fixes up to date.
- Upgraded `cross-spawn` from 7.0.6 to 7.1.2 in the build tooling.
- Added grouped Dependabot configuration so minor and patch dependency updates arrive as one weekly
  pull request, while major upgrades remain separate for testing.

### Security

- Electron 42.11.16 resolves the upstream Electron security advisories that affected Electron 33.
- This is a runtime security update; application behaviour and features are unchanged.

### Release assets

| Asset | Purpose |
| --- | --- |
| `CloudDock-2.0.1-x64.zip` | Portable ZIP build |
| `CloudDock-2.0.1-portable.exe` | Single-file portable launcher |
| `CloudDock-Setup-2.0.1.exe` | NSIS installer |
| `SHA256SUMS.txt` | SHA-256 checksums for all three builds |

Download them from the [v2.0.1 release](https://github.com/chetanpatel0/clouddock/releases/tag/v2.0.1).

### Known issues

The [2.0.0 known issues](https://github.com/chetanpatel0/clouddock/blob/main/CHANGELOG.md#known-issues-in-200)
still apply. The builds remain unsigned, Google Drive still needs installed Chrome or Edge, and cloud
mounts still require WinFsp.

---

## [2.0.0] — 2026-12-04

### Added

#### Sources and providers

- 75 rclone-extra backends plus a **Custom rclone backend** card, for 76 provider cards in total.
- Provider catalog rendered from the bundled rclone binary's own option metadata: required fields,
  help text, defaults, sensitive flags, and OAuth status.
- Terabox setup with built-in-browser cookie import, manual `ndus` cookie paste, and provider-specific
  limitations.
- Browser sign-in guides for OAuth and cookie providers, including Google Drive, Dropbox, OneDrive,
  MEGA, Box, pCloud, Yandex Disk, Zoho, Jottacloud, Mail.ru, and the rest of the guided set.
- **Test all** for connected cloud sources, with per-provider working/failing status.
- Checkbox selection in Locations with **Mount selected clouds as drive** and **Mount all drives**.
- Per-source pause, re-index, remove, and auto-index overrides.
- Legacy `NexusDriveData` migration on first launch.

#### Files and search

- Explorer-style Files page with details view, grid/list modes, sortable columns, breadcrumbs, and a
  command bar.
- Multi-select, **Select all**, **Invert selection**, and marquee rubber-band selection.
- Persistent inspector with previews, metadata, paths, dates, and actions.
- Inline previews for images, video, audio, PDF, and text.
- Background thumbnail prefetch and cache for large-icon view.
- Create folder, rename, upload, download, copy, move, reveal in Explorer, and delete to the Recycle
  Bin.
- Drag-and-drop import from Explorer and drag-out export to Explorer.
- Full index search with name, path, and extension matching.
- Filters for kind, source, size, and modified date.
- FlexSearch prefix/fuzzy search and `Ctrl+K` global focus.
- Three-stage duplicate scan: size grouping, 64 KB head/tail sampling, then full SHA-256.
- Bulk duplicate cleanup to the Recycle Bin.

#### Mounts

- Cloud drives as Windows letters through rclone + WinFsp.
- Local folder mounts through `subst`, with no administrator rights.
- SMB/WebDAV mounts through `net use`, with optional credentials.
- Automatic or explicit drive letters, mount-all, unmount-all, rename, open, and eject.
- Provider-reported capacity in Explorer instead of the local cache disk size.
- Sanitized Windows volume labels and automatic shell refresh after mounting.
- **Unmount all drives** from the Mounts page, Locations sidebar, Locations manager, and tray.
- Instant unmount records with background process/cache cleanup.
- Tray quick actions for mount-all, unmount-all, individual unmounts, and pinned providers.
- Dynamic tray menu that rebuilds when mounts or pinned locations change.
- **Exit CloudDock completely** to stop background mounts and transfers.

#### Transfers

- Live progress, speed, ETA, percentage, and Queued/Running/Paused/Done/Error/Cancelled states.
- Pause, resume, cancel, retry, and open destination.
- Transfer history with clear-history action.
- Provider-aware chunk sizes: 32 MiB Google Drive, 20 MiB OneDrive, 16 MiB S3.
- Eight parallel transfers, sixteen checkers for folder copies, `--fast-list` recursive listing, and
  four-stream downloads for files above 64 MiB.
- Floating transfer dock with delayed hover details: file names, cloud path, speed, ETA, queued
  counts, and folder progress.
- Native Windows notifications with completion/failure toggles, optional sound, and configurable
  progress step.
- Mount-write activity shown in the floating dock.

#### Customization

- Seven themes: Classic, Midnight, Noir, Slate, Nord, Mocha, and Light.
- Accent presets, full color picker, and hex input.
- UI font stack and base size.
- Compact, cozy, and comfortable density.
- Corner radius, sidebar width, inspector width, and grid tile size.
- Glass/flat panels and panel shadows.
- Solid or image background with automatic contrast treatment.
- Custom CSS applied immediately and saved.
- Reduce-motion mode.
- Floating dock size, width, text scale, auto-hide, and position.

#### Security, backup, and privacy

- Optional app lock with AES-256-GCM encryption at rest for settings, provider tokens, search
  indexes, browser sessions, and thumbnails.
- Encrypted rclone crypt vaults with per-vault passwords; vault contents hidden from normal index
  scans until unlocked.
- Vault password change and destroy flows.
- ACL-restricted `rclone.conf` tokens.
- `.clouddock` data backup and restore.
- Full portable transfer package that includes the app and `CloudDockData`.
- Cache cleanup and full remove-all-traces purge.
- No account, no analytics, no telemetry, no update pings, and no application log files.
- `TEMP`, `TMP`, `RCLONE_CONFIG`, and `RCLONE_CACHE_DIR` redirected into `CloudDockData`.

#### Windows integration

- Optional Send To shortcut.
- Optional Open With/upload verbs.
- Optional clipboard context menu.
- Optional Start with Windows.
- Per-user installer with Start Menu shortcut, desktop shortcut, and standard uninstall entry.
- Single-instance lock that focuses the existing window.

#### Onboarding and documentation

- 16-step spotlight tour that drives the real interface, including Add Location, Terabox setup, and
  the installed-browser chooser.
- Replayable tour from Settings.
- Provider-specific setup guides and troubleshooting.
- Built-in About dialog with version and data-folder details.

### Changed

- Mounted drives now use a 5-minute directory cache, 1-minute provider polling, a 10-second attribute
  timeout, 32 MiB read-ahead, and eight transfer slots.
- Activity polling is staggered: active mounts every 1.5 seconds, idle mounts in two groups, with a
  1-second rclone RC timeout.
- Transfer tuning is provider-aware rather than one global chunk/concurrency setting.
- Explorer volume labels are sanitized (`Google Drive · My Drive` becomes
  `Google Drive - My Drive`).
- The floating dock waits about 1.4 seconds before showing details and collapses on pointer leave.
- The tray menu is rebuilt dynamically when mounts or pinned providers change.
- The browser chooser lists the built-in browser plus only browsers actually installed on the PC,
  with **Rescan** and **Choose .exe**.
- Closing the window can keep CloudDock running in the notification area, with a complete exit action
  in the tray.
- Backup archives are ordinary ZIP files with a manifest, so they can be inspected outside the app.

### Fixed

- Invalid characters in Windows volume labels no longer make a mount fail.
- Explorer now receives a shell refresh after mounting, so the provider label appears without F5.
- Stale mount records are removed when their drive letter no longer exists.
- Failed mounts no longer leave a phantom row that blocks mounting the same source again.
- **Mount all** skips hidden locations instead of mounting everything indiscriminately.
- **Unmount all** clears the UI immediately instead of waiting for process teardown.
- Drive letters disappear promptly after bulk unmount.
- The sign-in browser list no longer offers browsers that are not installed.
- Provider sign-in panels stay usable when a provider blocks the embedded browser.
- Google's “This browser or app may not be secure” rejection now has a Chrome/Edge workaround in the
  provider card.
- MEGA's temporary “User blocked” response now has a wait-and-retry explanation.
- Terabox cookie import validates the `ndus` cookie before connecting.
- Backup restore validates the manifest before replacing data.
- The Mounts page now labels cloud mounts **read-write**, matching the actual rclone mount.
- The app no longer writes Chromium HTTP/shader caches outside `CloudDockData`.

### Security

- App lock encrypts local state with AES-256-GCM.
- Vault passwords are never stored by CloudDock; rclone keeps an obscured copy in the local config.
- `rclone.conf` is ACL-restricted to the current Windows user.
- Transfer notifications never include credentials or provider tokens.
- Remove-all-traces clears app-created registry values, caches, sessions, and cloud logins.
- The builds do not include telemetry, analytics, crash reporting, or an auto-updater.

### Release assets

| Asset | Purpose |
| --- | --- |
| `CloudDock-2.0.0-x64.zip` | Portable ZIP build |
| `CloudDock-2.0.0-portable.exe` | Single-file portable launcher |
| `CloudDock-Setup-2.0.0.exe` | NSIS installer |
| `SHA256SUMS.txt` | SHA-256 checksums for all three builds |

Download them from the [v2.0.0 release](https://github.com/chetanpatel0/clouddock/releases/tag/v2.0.0).

### Known issues in 2.0.0

- Google still rejects the embedded Chromium sign-in for Google Drive. Use installed Chrome or Edge.
- The builds are unsigned, so SmartScreen may warn on first run.
- Cloud mounts require WinFsp, a separate system driver.
- Terabox and some rclone-extra backends depend on provider web APIs that can change without notice.
- MEGA can temporarily block repeated automated sign-ins.
- Real multi-provider verification depends on the accounts each tester owns; see
  [CONTRIBUTING.md](CONTRIBUTING.md) if you can test one.
- The single-file portable launcher uses `%TEMP%` while running; use the ZIP for strict isolation.

---

## Version history

| Version | Date | Status |
| --- | --- | --- |
| 2.0.2 | 2026-12-06 | All-users install fix |
| 2.0.1 | 2026-12-05 | Security and maintenance release |
| 2.0.0 | 2026-12-04 | First public release |
| 1.x | — | Private development builds; no public tags or reliable patch notes |

[Unreleased]: https://github.com/chetanpatel0/clouddock/compare/v2.0.2...HEAD
[2.0.2]: https://github.com/chetanpatel0/clouddock/releases/tag/v2.0.2
[2.0.1]: https://github.com/chetanpatel0/clouddock/releases/tag/v2.0.1
[2.0.0]: https://github.com/chetanpatel0/clouddock/releases/tag/v2.0.0
