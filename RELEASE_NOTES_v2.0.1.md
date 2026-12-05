CloudDock 2.0.1 is a security and maintenance release. There are no feature changes.

It upgrades the bundled Electron runtime from 33.4.11 to 42.11.16, bringing the Chromium engine and
Electron security fixes up to date, and updates `cross-spawn` to 7.1.2 in the build tooling.

## Downloads

| Build | File | Best for |
| --- | --- | --- |
| Installer (recommended) | `CloudDock-Setup-2.0.1.exe` | Normal desktop use; per-user install with shortcuts and uninstall entry. |
| Portable ZIP | `CloudDock-2.0.1-x64.zip` | Fully self-contained folder; extract anywhere and run `CloudDock.exe`. |
| Single-file portable | `CloudDock-2.0.1-portable.exe` | One `.exe`; unpacks to `%TEMP%` while running. |
| Checksums | `SHA256SUMS.txt` | Verify downloads. |

## Verify a download

```powershell
Get-FileHash .\CloudDock-Setup-2.0.1.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

The values must match. The builds are unsigned, so SmartScreen may warn on first run; choose
**More info → Run anyway** if you trust the source.

## Changed

- Upgraded Electron from 33.4.11 to 42.11.16.
- Upgraded `cross-spawn` from 7.0.6 to 7.1.2 in the build tooling.
- Added grouped Dependabot configuration for minor and patch updates.

## Security

- Electron 42.11.16 resolves the upstream Electron security advisories that affected Electron 33.
- No application feature or data-format changes.

## Known issues

- The builds are unsigned, so SmartScreen may warn on first run.
- Google Drive sign-in works best in installed Chrome or Edge; Google rejects embedded Chromium.
- Cloud mounts require WinFsp, a separate system driver.
- Terabox and some extra backends depend on provider web APIs that can change.
- MEGA can temporarily block repeated automated sign-ins.
- The single-file portable launcher uses `%TEMP%` while running; use the ZIP for strict isolation.

## SHA-256 checksums

```text
b66d3bab65c79ab08b42adc27787bcdc3e15a11c541b3a31d872d20efda87e8c  CloudDock-2.0.1-x64.zip
116e233afa364c1d8237720d3c517cbc0542e57f586f94e65f0843a2fdfbac46  CloudDock-2.0.1-portable.exe
682831c9d8840385b05be52e0ce2ae8536a93e8e0ad33b88deae53e564a2b3f5  CloudDock-Setup-2.0.1.exe
```

**Full changelog:** https://github.com/chetanpatel0/clouddock/blob/main/CHANGELOG.md
**Licence:** Apache-2.0. Rebranding is allowed; credit is required. See `NOTICE`.
**Credits:** https://github.com/chetanpatel0/clouddock#credits-and-attribution
