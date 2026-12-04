# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| 2.0.x | Yes |
| Earlier builds | No |

CloudDock 2.0.0 is the first public release. Security fixes are applied to the latest 2.0.x release.

## Reporting a vulnerability

Please report security issues **privately** through GitHub Security Advisories:

1. Open <https://github.com/chetanpatel0/clouddock/security/advisories/new>.
2. Describe the issue, the version, the Windows version, and the steps to reproduce it.
3. Include a proof of concept if it is safe to share. Do not include real credentials, OAuth tokens,
   cookies, or personal file contents.
4. Give the maintainer a reasonable amount of time to investigate and publish a fix before disclosing
   the issue publicly.

Do **not** open a public issue for a vulnerability. If you accidentally post a token or cookie in a
public issue, revoke it with the provider immediately.

There is no paid bug bounty. Credit is given in the release notes when the reporter wants it.

## What is in scope

- CloudDock application code in `electron/`, `src/`, and `shared/`.
- Credential handling: rclone config storage, OAuth callback handling, browser cookie import, app
  lock, and encrypted vaults.
- Mount and transfer behaviour that could expose files outside the selected source.
- The built-in browser's profile, cookie, download, and navigation isolation.
- Backup and restore handling, including archive path traversal or manifest validation.
- Update, installer, and portable launcher behaviour.
- Any way a malicious file, provider response, or website could execute code or read data it should
  not.

## What is out of scope

- Provider outages, provider API changes, and provider-side rate limits.
- Bugs in rclone, rclone-extra, Electron, Chromium, Node.js, or WinFsp that are not caused by
  CloudDock's integration. Report those upstream; CloudDock can still ship a workaround.
- SmartScreen warnings caused by the builds being unsigned.
- The single-file portable launcher writing to `%TEMP%` while it runs; this is documented behaviour.
- Attacks that require an already-compromised Windows account, administrator malware, or physical
  access to an unlocked PC.
- Social engineering, spam, or denial-of-service against third-party providers.

## Security design notes

- CloudDock has no account, telemetry, analytics, crash reporting, or auto-updater.
- Cloud credentials and OAuth tokens live in `CloudDockData\rclone\rclone.conf`, ACL-restricted to
  the current Windows user.
- App lock encrypts local state with AES-256-GCM. The password is not stored.
- Encrypted vaults use rclone crypt. CloudDock does not store the vault password; losing it means
  losing access to the vault.
- The built-in browser keeps its profile inside `CloudDockData\session`.
- Backups contain credentials. Treat a `.clouddock` file like a password vault.
- Builds are not code-signed. Verify downloads against the published `SHA256SUMS.txt`.

## Disclosure policy

The maintainer will acknowledge a private report as soon as practical, investigate, and coordinate a
fix and disclosure date with the reporter. Please avoid public disclosure until a fixed release is
available.
