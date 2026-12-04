CloudDock 2.0.0 is the first public release: a local-first Windows drive hub with 75 rclone
backends, drive-letter mounts, full-index search, verified duplicate detection, and a live transfer
queue.

## Downloads

| Build | File | Best for |
| --- | --- | --- |
| Installer (recommended) | `CloudDock-Setup-2.0.0.exe` | Normal desktop use; per-user install with shortcuts and uninstall entry. |
| Portable ZIP | `CloudDock-2.0.0-x64.zip` | Fully self-contained folder; extract anywhere and run `CloudDock.exe`. |
| Single-file portable | `CloudDock-2.0.0-portable.exe` | One `.exe`; unpacks to `%TEMP%` while running. |
| Checksums | `SHA256SUMS.txt` | Verify downloads. |

## Verify a download

```powershell
Get-FileHash .\CloudDock-Setup-2.0.0.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

The values must match. The builds are unsigned, so SmartScreen may warn on first run; choose
**More info → Run anyway** if you trust the source.

## Highlights

- 75 rclone-extra backends plus a Custom rclone backend card (76 cards).
- Terabox cookie setup and browser-based sign-in guides.
- Installed-browser chooser with rescan and manual `.exe` selection.
- Real Windows drive letters for cloud, local folder, and network sources.
- Mount-all, unmount-all, tray quick actions, and instant bulk unmount.
- Search, previews, verified duplicates, and a live transfer queue with pause/resume/retry.
- 7 themes, custom CSS, app lock, encrypted vaults, backup/restore, and remove-all-traces.
- 16-step spotlight tour over the real interface.

## Added

- 75 rclone-extra backends and a Custom rclone backend card.
- Terabox cookie flow, installed-browser chooser, and provider sign-in guides.
- Explorer-style Files page, inspector previews, thumbnail cache, and drag-and-drop.
- Full-index search with filters and FlexSearch prefix/fuzzy matching.
- Three-stage duplicate detection with full SHA-256 verification.
- Cloud, local folder, and SMB/WebDAV mounts with mount-all and unmount-all.
- Transfer queue with pause, resume, cancel, retry, history, and native notifications.
- Floating transfer dock with hover details.
- 7 themes, custom CSS, density, typography, shape, and background controls.
- App lock, encrypted vaults, backup/restore, cache cleanup, and remove-all-traces.
- Optional Send To, Open With, clipboard menu, and Start with Windows integration.
- 16-step guided tour across the real interface.

## Changed

- Mount caching tuned to 5-minute directory cache, 1-minute provider polling, 10-second attributes,
  32 MiB read-ahead, and eight transfer slots.
- Activity polling staggered for active and idle mounts.
- Provider-aware transfer chunk sizes and concurrency.
- Sanitized volume labels and automatic Explorer refresh after mount.
- Tray menu rebuilt dynamically when mounts or pinned providers change.
- Dock details appear after a short hover and collapse on pointer leave.

## Fixed

- Invalid Windows volume label characters no longer break mounts.
- Stale mount records are removed when their drive letter disappears.
- Failed mounts no longer block remounting the same source.
- Mount-all skips hidden locations.
- Unmount-all clears the UI immediately and removes drive letters promptly.
- The sign-in browser list only shows browsers actually installed.
- Provider sign-in remains usable when an embedded browser is blocked.
- Google and MEGA provider guidance covers their known rejection/rate-limit cases.
- Terabox cookie import validates the `ndus` cookie.
- Backup restore validates the manifest before replacing data.
- The Mounts page labels cloud mounts read-write, matching the actual rclone mount.

## Security

- App lock uses AES-256-GCM encryption at rest.
- Vault passwords are never stored by CloudDock.
- `rclone.conf` is ACL-restricted to the current Windows user.
- No telemetry, analytics, crash reporting, or auto-updater.
- Remove-all-traces clears app-created registry values, caches, sessions, and cloud logins.

## Known issues

- Google Drive sign-in works best in installed Chrome or Edge; Google rejects embedded Chromium.
- Cloud mounts require WinFsp, a separate system driver.
- Terabox and some extra backends depend on provider web APIs that can change.
- MEGA can temporarily block repeated automated sign-ins.
- The builds are unsigned, so SmartScreen may warn.
- The single-file portable launcher uses `%TEMP%` while running; use the ZIP for strict isolation.

## SHA-256 checksums

The release includes `SHA256SUMS.txt`. The values are:

```text
7aec79061cca01e801ada10331ce85437af02430eb16edb3248c91a75de5a142  CloudDock-2.0.0-x64.zip
022077956460d6899bff3f9a3391817cc82451e01057c075511a53a6e82f65ec  CloudDock-2.0.0-portable.exe
3098fb9c9cdb31ed660ca884551ddfaac9615a1b1f20d7fcad2990c7dcb363fb  CloudDock-Setup-2.0.0.exe
```

**Full changelog:** https://github.com/chetanpatel0/clouddock/blob/main/CHANGELOG.md
**Licence:** Apache-2.0. Rebranding is allowed; credit is required. See `NOTICE`.
**Credits:** https://github.com/chetanpatel0/clouddock#credits-and-attribution
