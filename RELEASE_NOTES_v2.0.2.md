CloudDock 2.0.2 fixes the **all-users install** startup failure. There are no feature changes.

CloudDock normally keeps its data in `CloudDockData` beside `CloudDock.exe`. A default all-users
install lives in `C:\Program Files\CloudDock`, which standard users cannot write to, so the app
previously stopped with `EPERM: operation not permitted, mkdir 'C:\Program Files\CloudDock\CloudDockData'`
unless it was run as administrator.

2.0.2 fixes this: an all-users install now keeps each Windows user's data in
`%LOCALAPPDATA%\CloudDock\CloudDockData`, which is always writable without elevation. Each user gets
a private profile, so cloud credentials, cookies, and browser sessions are not shared between
Windows accounts. Portable ZIPs, the single-file portable launcher, and per-user installs keep the
original beside-the-app layout.

## Downloads

| Build | File | Best for |
| --- | --- | --- |
| Installer (recommended) | `CloudDock-Setup-2.0.2.exe` | Per-user or all-users install with shortcuts and an uninstall entry. |
| Portable ZIP | `CloudDock-2.0.2-x64.zip` | Fully self-contained folder; extract anywhere and run `CloudDock.exe`. |
| Single-file portable | `CloudDock-2.0.2-portable.exe` | One `.exe`; unpacks to `%TEMP%` while running. |
| Checksums | `SHA256SUMS.txt` | Verify downloads. |

## Verify a download

```powershell
Get-FileHash .\CloudDock-Setup-2.0.2.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

The values must match. The builds are unsigned, so SmartScreen may warn on first run; choose
**More info → Run anyway** if you trust the source.

## Fixed

- All-users installs now start without administrator rights.
- An installed copy detects when its program folder is read-only and uses a per-user profile in
  `%LOCALAPPDATA%\CloudDock\CloudDockData`.
- Per-user installs, portable ZIPs, and the single-file launcher are unchanged and still keep
  `CloudDockData` beside the app.
- The startup error message now explains both data locations.

## Upgrading an all-users install

Install 2.0.2 over the old version. On first launch, each Windows user gets a fresh profile in
`%LOCALAPPDATA%\CloudDock\CloudDockData`.

If an administrator previously ran the old all-users build elevated and created settings, that old
profile remains in the install folder and is **not** copied automatically — copying it to every
Windows user would expose one person's cloud logins to the others. Use **Settings → Backup &
transfer** as the administrator to save what you need, then restore it in the new profile.

Existing portable and per-user profiles are not moved and continue to work as before.

## Known issues

- The builds are unsigned, so SmartScreen may warn on first run.
- Google Drive sign-in works best in installed Chrome or Edge; Google rejects embedded Chromium.
- Cloud mounts require WinFsp, a separate system driver.
- Terabox and some extra backends depend on provider web APIs that can change.
- MEGA can temporarily block repeated automated sign-ins.
- The single-file portable launcher uses `%TEMP%` while running; use the ZIP for strict isolation.

## SHA-256 checksums

```text
010f47143d55fe3f2a7c5b22c07590f38bdcfcbab785f7ca89dc040bfcef4c3a  CloudDock-2.0.2-x64.zip
e34444c0f81a1a25d48251acd174bef83b9f14c0c3a70ac60a05aeaac8254caa  CloudDock-2.0.2-portable.exe
24924515e345678f05050039e860dc5f2040c8b322048a9049684479003b9e76  CloudDock-Setup-2.0.2.exe
```

**Full changelog:** https://github.com/chetanpatel0/clouddock/blob/main/CHANGELOG.md
**Licence:** Apache-2.0. Rebranding is allowed; credit is required. See `NOTICE`.
**Credits:** https://github.com/chetanpatel0/clouddock#credits-and-attribution
