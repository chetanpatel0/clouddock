# CloudDock

### One window for every disk, folder and cloud drive.

CloudDock is a local-first Windows drive hub. It indexes your local disks and cloud accounts in
place, lets you browse and search everything from one window, mounts any source as a real drive
letter, and finds byte-identical duplicates without uploading your files to a CloudDock server.

There is no CloudDock account, no telemetry, and no cloud database. Portable and per-user builds
keep the entire application state in a `CloudDockData` folder beside `CloudDock.exe`. An all-users
install keeps each Windows user's state in `%LOCALAPPDATA%\CloudDock\CloudDockData`, because
Program Files is read-only for standard users. Either way, your cloud credentials stay on your PC.

[![Release](https://img.shields.io/github/v/release/chetanpatel0/clouddock?include_prereleases&sort=semver)](https://github.com/chetanpatel0/clouddock/releases)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011%20x64-0078D4)](#requirements)
[![Providers](https://img.shields.io/badge/providers-75%20rclone%20backends%20%2B%20custom-6f42c1)](#cloud-providers)

![CloudDock Overview](docs/screenshots/overview.png)

---

## What CloudDock does

CloudDock brings three jobs into one desktop app:

1. **Index and browse.** Add local folders, whole disks, USB drives, SMB/WebDAV shares, and 75
   [rclone](https://rclone.org/) backends. CloudDock builds a searchable local index without copying
   your files.
2. **Mount and work.** Present any source as a Windows drive letter. Local folders use `subst`,
   network shares use `net use`, and cloud remotes use rclone + WinFsp. Open those letters in
   Explorer or any other Windows app.
3. **Move and clean up.** Upload, download, copy, rename, delete, preview, search, and scan for
   duplicates with verified SHA-256 hashes. Every transfer has live progress, speed, ETA, pause,
   resume, cancel, and retry controls.

CloudDock is built for people who keep files across Google Drive, OneDrive, Dropbox, MEGA, S3,
WebDAV, a NAS, and local disks, and who want one calm window instead of a dozen browser tabs.

---

## Download CloudDock 2.0.2

All builds are for **Windows 10/11 x64**. Download them from the
[latest GitHub Release](https://github.com/chetanpatel0/clouddock/releases/latest).

| Build | File | Best for |
| --- | --- | --- |
| **Installer** (recommended) | [`CloudDock-Setup-2.0.2.exe`](https://github.com/chetanpatel0/clouddock/releases/latest/download/CloudDock-Setup-2.0.2.exe) | Per-user or all-users install, Start Menu and desktop shortcuts, standard Windows uninstall entry. |
| **Portable ZIP** | [`CloudDock-2.0.2-x64.zip`](https://github.com/chetanpatel0/clouddock/releases/latest/download/CloudDock-2.0.2-x64.zip) | A fully self-contained folder. Extract anywhere and run `CloudDock.exe`. |
| **Single-file portable** | [`CloudDock-2.0.2-portable.exe`](https://github.com/chetanpatel0/clouddock/releases/latest/download/CloudDock-2.0.2-portable.exe) | One `.exe` to carry around. It unpacks to `%TEMP%` while running. |
| **Checksums** | [`SHA256SUMS.txt`](https://github.com/chetanpatel0/clouddock/releases/latest/download/SHA256SUMS.txt) | Verify that a download is complete and unmodified. |

### Verify a download

In PowerShell, in the folder where you saved the files:

```powershell
Get-FileHash .\CloudDock-Setup-2.0.2.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

The hash printed by `Get-FileHash` must match the line for that file in `SHA256SUMS.txt`. The
release page also shows the same values. If they differ, delete the download and fetch it again.

> **SmartScreen:** the builds are not code-signed, so Windows may show “Windows protected your PC”.
> Choose **More info → Run anyway**, or build and sign CloudDock yourself. Code signing requires a
> paid certificate and is not required to use the app.

---

## Quick start

### Installer

1. Run `CloudDock-Setup-2.0.2.exe`.
2. Choose **Install for me only** for a normal per-user install with no administrator rights, or
   **Install for all users** for a shared PC. The all-users option installs under Program Files and
   asks for administrator approval once.
3. Launch **CloudDock** from the Start Menu or the desktop shortcut.

The installer creates the normal Windows uninstall entry. Portable and per-user installs keep their
data in `CloudDockData` beside `CloudDock.exe` (a per-user install defaults to
`%LOCALAPPDATA%\Programs\CloudDock\`). An all-users install keeps each Windows user's data in
`%LOCALAPPDATA%\CloudDock\CloudDockData`, so every user gets a private profile without needing write
access to Program Files. **Settings → Data & maintenance → Remove all traces** wipes the profile
without uninstalling the app. Uninstalling from **Settings → Apps** removes the whole install folder,
including `CloudDockData` for portable and per-user installs, so make a backup first if you want to
keep your settings, indexes, or cloud logins.

### ZIP build

1. Download `CloudDock-2.0.2-x64.zip`.
2. Extract it anywhere you can write: Desktop, a USB stick, an external SSD.
3. Run `CloudDock.exe`.

On first launch CloudDock creates `CloudDockData` next to `CloudDock.exe`. That folder is the whole
application state. Move or copy the folder and the app keeps working. Existing `NexusDriveData`
folders are migrated automatically.

### Single-file portable build

`CloudDock-2.0.2-portable.exe` is a self-extracting launcher for the same app. It keeps
`CloudDockData` beside the `.exe` you launched, but unpacks its program files into `%TEMP%` while it
runs and removes them on exit. If you want nothing outside the application folder, even temporarily,
use the ZIP build.

### First launch

CloudDock runs a **16-step spotlight tour** across the real interface: the sidebar, global search,
source cards, Add Location, Terabox setup, the installed-browser chooser, and the floating transfer
dock. It drives the actual dialogs instead of showing screenshots. Skip it at any time, or replay it
from **Settings → How to use CloudDock → Open tutorial**.

### Requirements

- Windows 10 or 11, x64.
- No administrator rights for local folders, indexing, search, duplicates, transfers, or `subst`
  mounts.
- Administrator rights once, only if you want cloud drives as letters (installs the WinFsp driver).
- Internet access only for cloud features. The builds include rclone-extra 1.76.0; no first-run
  download is needed.

---

## Feature tour

### Files

![CloudDock Files](docs/screenshots/files.png)

- Windows Explorer-style details view by default: command bar, sortable columns, breadcrumbs,
  grid/list modes, multi-select, and keyboard navigation.
- **Select all** and **Invert selection**, plus a drag marquee across empty space to rubber-band
  select files and folders.
- Persistent right-hand inspector with previews, EXIF-style metadata, paths, dates, and quick
  actions.
- Inline previews for images, video, audio, PDF, and text. Large-icon view prefetches thumbnails in
  the background and caches them in `CloudDockData` for instant scrolling.
- Uploads and cloud-side changes appear quickly: CloudDock listens for rclone file-change events and
  invalidates the folder cache instead of waiting for a manual refresh.
- Rename, create folder, upload, download, copy, move, reveal in Explorer, and delete to the
  Recycle Bin.
- Drag files in from Explorer, or drag them out to create a copy.

### Search

![CloudDock Search](docs/screenshots/search.png)

- Full index search across every source with name, path, and extension matching.
- Filters for kind, source, size, and modified date.
- Fast prefix/fuzzy search powered by [FlexSearch](https://github.com/nextapps-de/flexsearch).
- `Ctrl+K` focuses the global search from anywhere.
- Results point back to their location, so opening one takes you straight to the folder.

### Duplicates

![CloudDock Duplicates](docs/screenshots/duplicates.png)

- Three-stage scan: group by size → sample 64 KB head/tail SHA-256 → verify full SHA-256.
- Only byte-identical files are offered; never size-only matches.
- Review groups, reclaimable space, and delete copies to the Recycle Bin in bulk.

### Mounts

![CloudDock Mounts](docs/screenshots/mounts.png)

- **Cloud drive** — mount an rclone remote as a Windows letter. Requires WinFsp. Explorer shows the
  provider's reported capacity, not the size of the local cache disk.
- **Local folder** — map any folder with `subst`; no administrator rights required.
- **Network share** — map SMB/WebDAV with `net use`, with optional credentials.
- **Mount all drives** assigns every visible cloud its next free letter in one action.
- **Unmount all drives** detaches every mount from the Mounts page, the Locations sidebar, the
  Locations manager, and the tray. Mount records disappear immediately; drive processes and caches
  are cleaned up in the background.
- Auto-assigned or explicit drive letters, one-click open, unmount, rename, and physical volume
  ejection.
- Mounted drives stay responsive with many cloud accounts: a 5-minute directory cache, 1-minute
  provider polling, a 10-second attribute cache, 32 MiB read-ahead, eight transfer slots, and
  staggered activity polling keep Explorer from re-listing every provider on each navigation.
- Volume labels are sanitized to valid Windows names, and a shell refresh is sent after mounting so
  the provider name appears without pressing F5.

### Transfers

- Every copy, upload, download, and mount write is tracked with live progress and history.
- Pause, resume, cancel, or retry a job. Open the destination when it finishes.
- Cloud transfers use rclone with a local cache inside the portable folder.
- Large transfers are tuned per provider: 32 MiB Google Drive chunks, 20 MiB OneDrive chunks, 16 MiB
  S3 chunks, eight parallel transfers and sixteen checkers for folder copies, `--fast-list`
  recursive listing, and four-stream downloads for files above 64 MiB.
- Native Windows notifications for transfer start, completion, and failure, with an optional sound
  and a configurable progress step.
- Hover the floating dock for about 1.5 seconds to expand file names, the cloud path, speed, ETA,
  queued-file counts, and folder progress. Move the pointer away to collapse it.

![CloudDock floating transfer dock](docs/screenshots/transfer-dock.png)

### Browser sign-in

![CloudDock Browser](docs/screenshots/browser.png)

CloudDock includes a general-purpose Chromium browser for provider sign-in:

- Load any `http(s)` site, with a persistent cookie jar in `CloudDockData`.
- Allows provider pop-ups and saves downloads to `CloudDockData\browser-downloads`.
- Capture the current site's cookies plus local/session storage.
- Copy a ready-to-paste `Cookie` header from the cookie drawer.
- Keep separate accounts for the same provider with named browser profiles.
- Open links in CloudDock's built-in browser or in a browser actually installed on the PC. Browsers
  that are not installed are never listed; a portable `.exe` can be picked by hand.

For OAuth providers CloudDock runs:

```text
rclone authorize <backend> --auth-no-open-browser
```

Before the link opens, the provider card shows **Choose a browser for sign-in**. It lists CloudDock's
built-in Chromium plus only the browsers detected as installed, with **Rescan** and **Choose .exe**
actions. The authorization link opens in that choice, and the token is captured by the local
callback listener. While an installed browser handles the sign-in, a floating step-by-step guide
stays on screen with **Back**/**Next** and can be closed at any time.

If a provider blocks the built-in window, the panel still offers:

- **Copy** the link for any browser, including one on another machine; or
- paste the final redirect URL (or the code) into the manual field.

Google rejects embedded Chromium sign-ins with “This browser or app may not be secure”. For Google
Drive, pick Chrome or Edge in the chooser; the provider card warns about this before you start.
Sign-in sessions time out after 20 minutes by default; **Settings → Sign-in timeout** accepts
2–60 minutes. Tokens are written by rclone to `CloudDockData\rclone\rclone.conf` and are never sent
anywhere except the provider's own API.

### Customize

- **7 themes** — Classic (the indigo-charcoal shell), Midnight, Noir, Slate, Nord, Mocha, and Light.
- **Accent color** — presets, a full color picker, or any hex value.
- **Typography** — UI font stack and base size.
- **Density** — compact, cozy, or comfortable spacing and row heights.
- **Shape** — corner radius, sidebar width, inspector width, and grid tile size.
- **Panels** — glass/blur or flat material, panel shadows.
- **Background** — solid color or your own image, with automatic contrast treatment.
- **Custom CSS** — inject any stylesheet; it applies immediately and is saved in settings.
- **Reduce motion** — disables transitions and animations.

Everything is data-driven and applied live through CSS variables.

### Settings and security

- **App lock** — optional master password at startup. While it is on, settings, provider tokens,
  search indexes, browser sessions, and thumbnails are AES-256-GCM encrypted at rest. A wrong
  password is rejected, and a forgotten password offers a clean-wipe reset.
- **Encryption vaults** — create a password-protected rclone crypt folder inside any location.
  Encrypted names and contents are stored in `YourVault_clouddockenc`; the vault stays hidden from
  normal index scans until unlocked. Passwords are never stored by CloudDock.
- **Encryption defaults** — preselect a vault for uploads, choose the default vault folder, and keep
  the cache unreadable on disk while app lock is on.
- **Windows integration** — opt-in Send To shortcut, Open With/upload verbs, clipboard context menu,
  and Start with Windows. All are per-user `HKCU` entries and can be removed from the same panel.
- **Indexing controls** — auto-index, index at startup, re-index on change, interval, concurrency,
  entry limit, and per-location overrides.
- **Browser sign-in** — choose the built-in browser or an installed PC browser, with per-provider
  account profiles for separate cookies.
- **Notifications** — native transfer notifications, sound, completion/failure toggles, and progress
  step.
- **Backup and transfer** — save a `.clouddock` data backup, create a full portable transfer
  package, or restore a backup.
- **Maintenance** — engine status for rclone-extra and WinFsp, cache cleanup, portable data folder
  viewer, and full trace purge.

### Tray and background behaviour

- Closing the window keeps CloudDock in the notification area when **Keep running when the window
  closes** is on. Uploads, indexing, and mounted drives keep working.
- Right-click the tray icon for **Mount all cloud drives**, **Unmount all drives**, an **Unmount a
  drive** submenu, and one-click mount entries for pinned providers.
- The tray menu rebuilds automatically when mounts or pinned locations change.
- **Exit CloudDock completely** stops background mounts and transfers and quits the app.

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` | Focus the global search box |
| `Ctrl+,` | Open Settings |
| `Ctrl+Shift+N` | Add a location, or create a new folder in Files |
| `Ctrl+Shift+M` | Manage locations |
| `Ctrl+1…8` / `Alt+1…8` | Jump to Overview through Settings |
| `Ctrl+A` | Select every file in the current folder |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | Copy / cut / paste the selection |
| `Ctrl+U` | Upload files to the current folder |
| `F2` | Rename the single selected item |
| `Enter` | Open the selected folder or preview |
| `Backspace` | Go up one folder |
| `Delete` | Delete the selection |
| `Esc` | Close a dialog or clear the selection |
| `Ctrl+Click` / `Shift+Click` | Add one item / select a range |
| `Ctrl+Drag` | Copy instead of move inside Files |
| `Grip+Drag` | Export a copy to Explorer |
| `Drop` | Import files or folders from Explorer |

---

## Complete feature list

### Sources and indexing

- Add any local folder, drive, or USB disk; indexing runs in the background with live progress.
- Connect any of the 75 rclone-extra backends. Browsing, indexing, search, previews, downloads,
  uploads, rename, delete, and folder creation work directly against the provider.
- **Test all** checks every connected cloud in one click and marks each one working or failing.
- Select locations with checkboxes, then **Mount selected clouds as drive** or **Mount all drives**
  without leaving the Locations window. Hidden locations are skipped by mount-all.
- Pause indexing per source, re-index, or remove a source without touching its files. Removing a cloud
  clears its index, thumbnails, caches, rclone remote, mounts, transfer history, and browser traces;
  deleting the provider-side files is a separate explicit opt-in.
- Per-location auto-index overrides, index excludes, entry limits, and concurrency controls.
- Stale mount detection removes records for drive letters that disappeared while CloudDock was
  closed.

### Files and previews

- Explorer-style details view, grid/list modes, sortable columns, breadcrumbs, and a command bar.
- Multi-select with `Ctrl`/`Shift`, select all, invert selection, and marquee selection.
- Right-hand inspector with previews, metadata, paths, dates, and actions.
- Inline previews for images, video, audio, PDF, and text.
- Background thumbnail prefetch and cache for large-icon view.
- Create folder, rename, copy, cut, paste, upload, download, reveal in Explorer, and delete to the
  Recycle Bin.
- Drag-and-drop import and export between CloudDock and Explorer.
- File-change events invalidate the folder cache so cloud changes appear quickly.
- Text/code editor settings for preview and editing behaviour.

### Search

- Full index search with name, path, and extension matching.
- Filters for kind, source, size, and modified date.
- FlexSearch prefix/fuzzy matching with configurable result limits.
- Global search from `Ctrl+K` on any page.

### Duplicates

- Size grouping, 64 KB head/tail sampling, and full SHA-256 verification.
- Byte-identical matches only.
- Reclaimable-space totals and bulk Recycle Bin cleanup.
- Per-source or all-source scans.

### Mounts

- Cloud drive letters through rclone + WinFsp.
- Local folder mapping through `subst`.
- SMB/WebDAV mapping through `net use`, with optional credentials.
- Automatic or explicit drive letters, mount-all, unmount-all, rename, open, and eject.
- Provider-reported capacity in Explorer.
- Sanitized volume labels and automatic shell refresh.
- Tray quick actions for mount-all, unmount-all, individual unmounts, and pinned providers.
- Background cleanup after unmount-all so the UI stays instant.

### Transfers

- Live progress, speed, ETA, percentage, and Queued/Running/Paused/Done/Error states.
- Pause, resume, cancel, retry, and open destination.
- Transfer history with clear-history action.
- Provider-aware chunk sizes, parallel transfers, checkers, fast listing, and multi-stream
  downloads.
- Floating dock with delayed hover details: file names, cloud path, speed, ETA, queued counts, and
  folder progress.
- Windows notifications with optional sound and progress step.
- Mount-write activity shown in the dock.

### Browser and sign-in

- Built-in Chromium browser with persistent cookies, downloads, pop-ups, and profiles.
- Cookie/storage capture and `Cookie` header copy.
- Installed-only browser chooser with rescan and manual `.exe` selection.
- OAuth callback listener, manual redirect/code paste, and per-provider setup guides.
- Terabox cookie import and manual `ndus` cookie flow.
- Provider-specific warnings for Google embedded sign-in and MEGA rate limits.

### Customization

- 7 themes, accent picker, typography, density, radius, sidebar/inspector widths, grid tile size.
- Glass/flat panels, shadows, background image or solid color, custom CSS.
- Reduce-motion mode.
- Floating dock size, width, text scale, auto-hide, and position.
- Settings persist in `CloudDockData`.

### Security and privacy

- Optional app lock with AES-256-GCM encryption at rest.
- Encrypted rclone crypt vaults with per-vault passwords.
- ACL-restricted `rclone.conf` tokens.
- No account, analytics, telemetry, or update pings.
- No application log files; caches and temp files stay in `CloudDockData`. Chromium may create a
  low-level `debug.log` beside the executable when it reports an internal error.
- Remove-all-traces purge for app-created registry values.
- Backup and restore without copying cloud files.

### Windows integration

- Optional Send To shortcut.
- Optional Open With/upload verbs.
- Optional clipboard context menu.
- Optional Start with Windows.
- Installer creates standard Start Menu, desktop, and uninstall entries.
- Single-instance lock; second launches focus the existing window.

---

## Cloud providers

CloudDock bundles **rclone-extra v1.76.0-extra**, the community build maintained at
<https://github.com/gulp79/rclone-extra>. It exposes **75 backends**, including providers that are
not in upstream rclone. Every backend is rendered from the binary's own option catalog, so required
fields, help text, defaults, sensitive flags, and OAuth status come from rclone itself. The picker
shows **76 cards**: the 75 catalog backends plus **Custom rclone backend**.

![CloudDock provider catalog](docs/screenshots/providers.png)

Highlights:

- **Mainstream** — Google Drive, OneDrive, Dropbox, Box, pCloud, Amazon S3, WebDAV, SFTP, FTP,
  Azure Blob, Google Cloud Storage, Backblaze B2, and S3-compatible storage.
- **rclone-extra additions** — Terabox, Teldrive, AList, AllDebrid, and the rest of the extra build.
- **OAuth providers** — Box, Google Drive, Dropbox, Google Photos, HiDrive, Huawei Drive, kDrive,
  OneDrive, pCloud, Put.io, ShareFile, Yandex Disk, and Zoho.
- **Token or password providers** — Jottacloud uses a personal login token, Mail.ru uses an app
  password, and Linkbox uses an API token.
- **Custom rclone backend** — paste any normal rclone config block. CloudDock writes the remote,
  tests it, and adds it as a source only if the connection works.

### Terabox (1024terabox)

Terabox uses a browser cookie rather than OAuth:

1. Choose **Add location → Cloud provider → Terabox**.
2. With **CloudDock Browser**, CloudDock opens <https://www.1024terabox.com/> and shows the sign-in
   guide directly under the address bar. Sign in, then click **Use browser cookies**; CloudDock
   imports the `ndus` session from its own browser profile.
3. With Chrome, Edge, or another installed browser, the sign-in page opens there and a floating
   **Back**/**Next** guide stays beside the app. Copy the **`ndus`** cookie value (or the full
   `Cookie` header) and paste it into the Cookie field. Keep `domain = terabox.com`, or set your
   regional domain.
4. Advanced fields include `delete_permanently`, `upload_threads`, `user_agent`, and `debug_level`.

Reference: <https://www.1024terabox.com/integrations/docs?lang=en> and
<https://github.com/x1arch/rclone/tree/backend/terabox>.

### WinFsp for cloud mounts

Windows needs the WinFsp driver to expose a cloud remote as a drive letter. CloudDock detects it and
offers **Install WinFsp** in **Mounts** or **Settings**, plus a **Manual download** link to the
official release page. The installer requires one UAC confirmation.

Without WinFsp:

- local `subst` mounts work normally;
- SMB/WebDAV `net use` mounts work normally;
- cloud mounts show a clear explanation instead of failing silently.

Cloud mounts are read-write through WinFsp. Uploads, downloads, renames, and deletes also work
through the Files page and transfer engine. Explorer shows the provider's reported quota rather than
the capacity of the disk that hosts rclone's cache.

---

## Your data and privacy

### What is in `CloudDockData`

| Path | Contents |
| --- | --- |
| `config.json` | Settings, sources, mounts, transfer history |
| `index/` | Per-source NDJSON indexes and metadata |
| `thumbs/` | Generated image/video thumbnails |
| `rclone/rclone.conf` | Cloud remotes and OAuth tokens (ACL-restricted to your user) |
| `rclone/cache/` | rclone VFS cache for cloud mounts/transfers |
| `temp/` | Preview downloads, open/download staging |
| `browser-downloads/` | Files downloaded inside the CloudDock browser |
| `session/` | Electron/Chromium profiles, including the built-in browser's persistent cookie jar |
| `crashes/` | Electron crash dumps, if Windows creates any |
| `logs/` | Reserved. CloudDock writes no application log files. |
| `bin/` | Downloaded replacement rclone, if you chose to download one |
| `backups/` | Default location offered for `.clouddock` backups |
| `lockfile` | Single-instance lock |

`TEMP`, `TMP`, `RCLONE_CONFIG`, and `RCLONE_CACHE_DIR` are redirected into this folder for the app
and every child process it starts, so rclone and PowerShell drop nothing in your user profile.

For the portable ZIP, the single-file launcher, and a per-user install, this folder sits beside
`CloudDock.exe`. An all-users install keeps it in `%LOCALAPPDATA%\CloudDock\CloudDockData`, so each
Windows user has a private profile that a standard user can write to.

### Portable guarantees

The app itself:

- writes **no** registry keys (the optional installer writes only its normal uninstall/shortcut
  entries, which Windows uninstall removes);
- creates **no** startup entries unless you explicitly enable **Start with Windows**;
- writes **no** application log files (Chromium may emit a `debug.log` beside the executable on a
  low-level error);
- keeps settings, indexes, thumbnails, caches, crash dumps, OAuth tokens, and temporary files inside
  `CloudDockData` (beside the app for portable and per-user builds; under
  `%LOCALAPPDATA%\CloudDock\CloudDockData` for an all-users install);
- disables Chromium's HTTP disk cache and shader disk cache;
- stores the cloud engine config inside `CloudDockData`, never in a shared or roaming location;
- never phones home or sends analytics/telemetry.

### Backup and transfer

**Settings → Backup & transfer** offers three operations:

| Action | What it produces |
| --- | --- |
| **Save data backup** | A `.clouddock` file — a normal ZIP containing `manifest.json`, `config.json`, the `index/` and `thumbs/` folders, and `rclone/rclone.conf` with your cloud remotes and tokens. Sessions, caches, temporary files, and crash dumps are excluded. |
| **Save full transfer package** | A `.zip` containing a ready-to-run `CloudDock-portable/` folder: the application, `CloudDockData`, and a `CLOUDDOCK-BACKUP.json` manifest. Extract it on another PC and run `CloudDock.exe`; the profile comes with it. Only available from a packaged build. |
| **Choose backup & restore** | Validates the manifest, replaces settings, indexes, thumbnails, and cloud logins, then restarts CloudDock. Cloud files themselves are never copied. |

Backups are ordinary ZIP archives, so Explorer or 7-Zip can inspect them. Credentials remain inside
the archive — store backups somewhere you trust.

### Clear caches and remove traces

**Settings → Data & maintenance → Clear caches** deletes thumbnails, temporary previews, the rclone
cache, the duplicate-hash cache, and Chromium caches. Sources, settings, indexes, and cloud logins
stay intact.

**Remove all traces** asks for confirmation, unmounts every mount, then wipes the entire profile —
settings, sources, indexes, thumbnails, caches, temporary files, transfer history, and cloud logins —
and restarts CloudDock with a clean profile. It also removes app-created registry values Windows or
older builds may have recorded:

- `HKCU\Software\CloudDock` and the legacy `HKCU\Software\NexusDrive`
- `HKCU\Software\Classes\CloudDock*` and `Applications\CloudDock.exe`
- a legacy `HKCU\...\Uninstall\CloudDock` entry, if one exists
- `HKCU\...\App Paths\CloudDock.exe`
- any `CloudDock` Run entry
- `HKCU\Network\<letter>` for drive letters this app mapped
- `MuiCache` and AppCompat Assistant values that mention `CloudDock` or `NexusDrive`

It never touches your documents, photos, or other files. A Chromium `debug.log` beside the executable
is removed when you delete the app folder or uninstall CloudDock. The installer's own uninstall record
lives under a GUID key and is removed when you uninstall CloudDock normally.

### Windows behaviour outside any app's control

CloudDock does not create these, but Windows may record them when any program runs or opens a file:

- **Recent items / Jump Lists.** The purge clears CloudDock's recent-documents list.
- **Prefetch and MuiCache.** Windows manages these; the purge removes CloudDock-specific MuiCache
  and AppCompat values, but Prefetch files are system-managed and need administrator cleanup.
- **Recycle Bin.** Deleting files in CloudDock uses the Windows Recycle Bin. Those items are your
  deleted files, not app traces.
- **WinFsp.** Cloud mounts require the WinFsp driver, which installs as a normal Windows driver and
  service. It is a system component, not app data. Uninstall it from **Settings → Apps** if you no
  longer need cloud mounts.
- **The single-file portable launcher.** It unpacks to `%TEMP%` while running and removes that
  folder when it exits. The ZIP build avoids this entirely.

---

## Build from source

Requirements: **Node.js 22+**, npm, Windows 10/11 x64.

```powershell
cd clouddock
npm install
npm run rclone        # download rclone-extra into resources/bin
npm run providers     # regenerate shared/providerCatalog.ts from the bundled binary
npm run icon          # regenerate build/icon.png and build/icon.ico from logo.png
npm run typecheck
npm run build
npm run smoke         # headless end-to-end UI/engine smoke test + screenshots
npm run dist          # unpacked build in release/win-unpacked
npm run dist:zip      # CloudDock-2.0.2-x64.zip
npm run dist:portable # CloudDock-2.0.2-portable.exe
npm run dist:installer # CloudDock-Setup-2.0.2.exe
npm run dist:all      # ZIP + portable + installer
npm run checksums     # regenerate release/SHA256SUMS.txt
```

The unpacked build runs in place and is the easiest way to verify portable behaviour:

```powershell
.\release\win-unpacked\CloudDock.exe
```

A `CloudDockData` folder appears next to `CloudDock.exe`. Delete it while the app is closed to start
fresh, or use **Remove all traces** inside the app.

> `resources/bin/rclone.exe` is about 87 MB and is intentionally **not** committed to Git. Run
> `npm run rclone` once before building. The release assets already contain it.

---

## Contributing

CloudDock is open to contributors. Whether you want to fix a bug, add a provider guide, improve the
docs, test a cloud account, or propose a feature, start with [CONTRIBUTING.md](CONTRIBUTING.md).

Quick links:

- [Report a bug](https://github.com/chetanpatel0/clouddock/issues/new?template=bug_report.yml)
- [Request a feature](https://github.com/chetanpatel0/clouddock/issues/new?template=feature_request.yml)
- [Open a pull request](https://github.com/chetanpatel0/clouddock/pulls)
- [Read the changelog](CHANGELOG.md)
- [Report a security issue privately](SECURITY.md)

Good first contributions:

- Add or correct a provider setup guide in [`shared/guides.ts`](shared/guides.ts).
- Test a provider you actually use and report which flows work.
- Improve troubleshooting entries with a precise symptom and fix.
- Add automated coverage for mount, transfer, search, or backup edge cases.
- Improve accessibility, keyboard navigation, or high-contrast behaviour.

By contributing, you agree that your contribution is licensed under the same Apache License 2.0 as
the project and that you have the right to submit it. Please do not include passwords, OAuth tokens,
cookies, or personal file paths in issues or screenshots.

---

## Credits and attribution

CloudDock is designed, built, and maintained by **Chetan Patel**
([@chetanpatel0](https://github.com/chetanpatel0)). The application code, UI, artwork, and
documentation are original work unless noted below.

### Bundled or required software

| Component | Licence | Credit |
| --- | --- | --- |
| [rclone-extra](https://github.com/gulp79/rclone-extra) `v1.76.0-extra` | MIT | Community build of rclone; upstream rclone is Copyright © 2012 Nick Craig-Wood and contributors. |
| [rclone](https://rclone.org/) | MIT | The cloud engine and provider backends. |
| [Electron](https://www.electronjs.org/) | MIT | Desktop runtime. |
| [Chromium](https://www.chromium.org/) | BSD-style and other licences | Browser engine shipped with Electron. |
| [Node.js](https://nodejs.org/) | MIT | JavaScript runtime shipped with Electron. |
| [React](https://react.dev/) / [React DOM](https://react.dev/) | MIT | User interface. |
| [Zustand](https://zustand-demo.pmnd.rs/) | MIT | Application state. |
| [FlexSearch](https://github.com/nextapps-de/flexsearch) | Apache-2.0 | Local search index. |
| [Lucide](https://lucide.dev/) | ISC | Interface icons. |
| [WinFsp](https://winfsp.dev/) | GPLv3 with a special exception | Optional system driver for cloud drive letters. Not bundled. |
| [NSIS](https://nsis.sourceforge.io/) | zlib/libpng-style | Installer and portable launcher. |
| [electron-builder](https://www.electron.build/) | MIT | Packaging. |
| [Vite](https://vite.dev/) | MIT | Renderer build. |
| [TypeScript](https://www.typescriptlang.org/) | Apache-2.0 | Type checking. |

### Services and trademarks

CloudDock connects to third-party services through rclone. Google Drive, OneDrive, Dropbox, MEGA,
Box, pCloud, Amazon S3, Terabox, and all other provider names are trademarks of their respective
owners. CloudDock is not affiliated with, endorsed by, or sponsored by those providers. Your use of
each service is governed by that provider's own terms and privacy policy.

The Terabox backend originates from the community fork at
<https://github.com/x1arch/rclone/tree/backend/terabox> and is distributed as part of rclone-extra.
CloudDock only supplies configuration fields and a cookie guide; it does not bypass Terabox
authentication or limits.

The complete third-party licence inventory is in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
The rclone licence text is included at `resources/bin/rclone-COPYING.txt` and inside the packaged
application.

### Rebranding and the credit requirement

You may copy, modify, redistribute, and rebrand CloudDock, including for commercial use, under the
Apache License 2.0. If you do, you **must** keep the copyright, licence, and attribution notices,
including [NOTICE](NOTICE) and [LICENSE](LICENSE), and you must include this credit in a visible
Credits, Attribution, or About section of your README, website, or application:

> CloudDock was originally created by Chetan Patel (https://github.com/chetanpatel0). This project
> is based on or includes CloudDock.

You may add your own copyright and branding, but you may not state or imply that the original author
endorses or maintains your version. The CloudDock name and logo are not granted as trademarks by
Apache-2.0; use your own name and icon for a rebranded build.

---

## License

CloudDock is released under the **Apache License 2.0**. See [LICENSE](LICENSE) for the full text and
[NOTICE](NOTICE) for the attribution notice.

In short:

- **You can** use, copy, modify, merge, publish, distribute, sublicense, and sell copies of
  CloudDock, including modified or rebranded versions.
- **You must** keep the copyright, licence, and NOTICE attribution, mark modified files, and include
  the credit above in a visible Credits/Attribution/About section.
- **You cannot** use the original author's name or logo to imply endorsement of your version.
- **No warranty** is provided; use at your own risk.

This is a summary, not legal advice. The [LICENSE](LICENSE) text controls.

---

## Changelog

Every public release, including features, fixes, changes, and known issues, is documented in
[CHANGELOG.md](CHANGELOG.md).

## Security

Please report vulnerabilities privately through GitHub Security Advisories. See
[SECURITY.md](SECURITY.md). Do not open a public issue containing tokens, cookies, passwords, or
personal file paths.

## Known limits (2.0)

- Cloud mounts depend on provider write support; use Files/Transfers for large or provider-sensitive
  operations.
- No peer-to-peer sync, no mobile app, no third-party library compatibility.
- Indexes are plain NDJSON, not SQLite; extremely large libraries are capped by the configurable
  entry limit (400,000 by default).
- No code-signing certificate is included, so SmartScreen may warn on first run.
- WinFsp is required for cloud mounts and is a separate system driver.
- The single-file portable launcher uses `%TEMP%` while running; use the ZIP for strict isolation.
- Terabox and some extra backends depend on provider-side web APIs that can change without notice.
- OAuth and cookie sign-in still depend on each provider's policies; MEGA can temporarily block
  repeated automated logins.

---

<p align="center">
  <strong>CloudDock</strong> — your files, every drive, one place.<br />
  Built by <a href="https://github.com/chetanpatel0">Chetan Patel</a>.
</p>
