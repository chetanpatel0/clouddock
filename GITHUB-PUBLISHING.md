# Publish CloudDock on GitHub — complete walkthrough

This guide takes CloudDock from the folder on your PC to a public GitHub repository with a polished
README, an Apache-2.0 licence, contribution docs, a changelog, and a **v2.0.0** release with
downloadable builds and SHA-256 checksums.

> This walkthrough was written for the first public release, v2.0.0. For later releases, replace the
> version numbers and use the matching `RELEASE_NOTES_v*.md` file. The repository and release process
> are otherwise unchanged.

You will do everything manually. Commands are written for **PowerShell** on Windows. Replace
`Chetan Patel` and the email with your own details where shown.

> **Do not publish yet** if you have not reviewed the files. Read Part 2 first. The repository will be
> public the moment you push.

---

## Part 0 — What you are publishing

### Repository

- Owner: `chetanpatel0`
- Name: `clouddock`
- URL: <https://github.com/chetanpatel0/clouddock>
- Visibility: **Public**
- Default branch: `main`

### Source files that go into Git

```text
.github/                     Issue forms and pull request template
docs/screenshots/            README screenshots
electron/                    Electron main process
shared/                      Types, provider catalog, guides
src/                         React renderer
scripts/                     rclone download, provider generation, checksums
build/                       App icons and build resources
resources/bin/rclone-COPYING.txt
README.md
LICENSE
NOTICE
THIRD-PARTY-NOTICES.md
CONTRIBUTING.md
CHANGELOG.md
SECURITY.md
GITHUB-PUBLISHING.md
package.json
package-lock.json
tsconfig.json
vite.config.ts
index.html
browser.html
logo.png
.gitignore
```

### Files that must stay out of Git

```text
node_modules/                installed dependencies
dist/                        renderer build output
dist-electron/               main-process build output
release/                     installers, ZIPs, checksums, unpacked app
smoke/                       smoke-test screenshots and test secrets
resources/bin/rclone.exe     ~87 MB binary; download with "npm run rclone"
CloudDockData/               local app state
*.log                        local logs
```

The `.gitignore` in the repository already excludes these. The release assets are uploaded
separately to GitHub Releases, not committed to Git.

### Release assets to upload

Only these four files from `release/`:

```text
CloudDock-2.0.0-x64.zip
CloudDock-2.0.0-portable.exe
CloudDock-Setup-2.0.0.exe
SHA256SUMS.txt
```

Do **not** upload `win-unpacked/`, `builder-debug.yml`, or `CloudDock-Setup-2.0.0.exe.blockmap`.

---

## Part 1 — Create the empty GitHub repository

1. Sign in to GitHub as **chetanpatel0**.
2. Open <https://github.com/new>.
3. Fill in:
   - **Owner:** `chetanpatel0`
   - **Repository name:** `clouddock`
   - **Description:**
     `One window for every disk, folder and cloud drive. Local-first Windows hub with 75 rclone backends, drive-letter mounts, search, duplicate detection, and transfers.`
   - **Visibility:** **Public**
4. Leave these **unchecked**:
   - Add a README file
   - Add .gitignore
   - Choose a license
5. Click **Create repository**.
6. Keep the page open. Copy the HTTPS URL:

   ```text
   https://github.com/chetanpatel0/clouddock.git
   ```

Why empty? Your local folder already has the README, licence, and `.gitignore`. If GitHub creates its
own, you get a merge conflict on the first push.

---

## Part 2 — Prepare the local repository

Open **PowerShell** and go to the project folder:

```powershell
cd "C:\Users\CHETAN\Desktop\HIS\vscode-portable\data\projects\drive\clouddock"
```

### 2.1 Check that the release assets exist

```powershell
Get-ChildItem .\release | Select-Object Name, Length
Get-Content .\release\SHA256SUMS.txt
```

You should see the ZIP, portable `.exe`, installer, and `SHA256SUMS.txt`. If the checksums are
missing or old, rebuild and regenerate them later (Part 5).

### 2.2 Initialise Git

```powershell
git init
git branch -M main
```

### 2.3 Set your Git identity

Use the name and email attached to your GitHub account. If you use a GitHub noreply address, use that
instead of your private email.

```powershell
git config user.name "Chetan Patel"
git config user.email "your-github-email@example.com"
```

Check it:

```powershell
git config user.name
git config user.email
```

This sets the identity for this repository only. Add `--global` if you want it for every repository.

### 2.4 Stage everything, then inspect before committing

```powershell
git add .
git status --short
```

You should see many `A` (added) lines for source files and docs. **Stop and check** that you do **not**
see any of these:

```text
node_modules/
release/
dist/
dist-electron/
smoke/
resources/bin/rclone.exe
CloudDockData/
*.log
```

If any appear, do not commit yet. See Part 8, “A file I excluded still appears”.

### 2.5 Scan for accidentally staged secrets

```powershell
git ls-files |
  Select-String -Pattern "rclone\.exe|\.clouddock|vault-secret|folder-secret|^smoke/|^release/|^node_modules/"
```

This should print nothing. Then search for common token markers:

```powershell
git grep -n -I -E "ghp_|github_pat_|AIza[0-9A-Za-z_-]{20,}|refresh_token|client_secret|ndus=" -- .
```

Some documentation may legitimately mention `ndus` or `client_secret`. Read every match. Do not
commit real values. If you find a real token, remove it, rotate it with the provider, and only then
continue.

### 2.6 Commit

```powershell
git commit -m "CloudDock 2.0.0"
```

### 2.7 Connect the GitHub remote

```powershell
git remote add origin https://github.com/chetanpatel0/clouddock.git
git remote -v
```

You should see `origin` for both fetch and push.

### 2.8 Push

```powershell
git push -u origin main
```

Git Credential Manager will open a browser window. Sign in to GitHub and approve access. If it asks
for a password, GitHub wants a **Personal Access Token**, not your account password. See Part 8.

After the push finishes, refresh <https://github.com/chetanpatel0/clouddock>. Your README should be on
the repository home page.

---

## Part 3 — Polish the repository page

### 3.1 About section

On the repository home page, click the **gear icon** next to **About**.

- **Description:**
  `One window for every disk, folder and cloud drive. Local-first Windows hub with 75 rclone backends, drive-letter mounts, search, duplicate detection, and transfers.`
- **Website:** leave blank for now, or use the Releases page:
  `https://github.com/chetanpatel0/clouddock/releases`
- **Topics**, one at a time:
  `cloud-storage`, `rclone`, `windows`, `electron`, `react`, `typescript`, `drive-mount`,
  `google-drive`, `onedrive`, `dropbox`, `mega`, `file-manager`, `portable-app`, `local-first`
- Click **Save changes**.

### 3.2 Social preview

1. Open **Settings → General**.
2. Scroll to **Social preview**.
3. Click **Edit → Upload an image**.
4. Choose `docs/screenshots/overview.png`.
5. Save.

GitHub recommends 1280×640. The screenshot is 1280×800, so GitHub may crop the top or bottom. You
can crop it to 1280×640 first if you want a perfect card.

### 3.3 Features and security

1. Open **Settings → General → Features**.
2. Keep **Issues** on.
3. Turn **Discussions** on if you want a place for questions and provider reports. Optional.
4. Open **Settings → Security**.
5. Enable **Private vulnerability reporting**.
6. Enable **Dependabot alerts** and **Dependabot security updates** if available.

### 3.4 Verify the licence

Open <https://github.com/chetanpatel0/clouddock>. In the right sidebar, GitHub should show
**Apache-2.0 license**. If it shows “View license” or nothing:

- Confirm `LICENSE` is in the repository root.
- Confirm it contains the full Apache License 2.0 text.
- Confirm `package.json` has `"license": "Apache-2.0"`.

### 3.5 Pin the repository

1. Open your profile: <https://github.com/chetanpatel0>.
2. Click **Customize your pins**.
3. Select `clouddock`.
4. Save.

---

## Part 4 — Create the v2.0.0 tag

A tag marks the exact commit that produced the release.

```powershell
cd "C:\Users\CHETAN\Desktop\HIS\vscode-portable\data\projects\drive\clouddock"
git tag -a v2.0.0 -m "CloudDock 2.0.0"
git push origin v2.0.0
```

Check:

```powershell
git tag
git log --oneline -1
```

If you already published a release and need to move the tag, delete it locally and remotely, then
recreate it:

```powershell
git tag -d v2.0.0
git push origin :refs/tags/v2.0.0
```

Only do that before anyone depends on the release.

---

## Part 5 — Rebuild and checksum the release assets

Do this after the final README, licence, and code changes. The installer and ZIP embed `README.md`,
`LICENSE`, `NOTICE`, and `THIRD-PARTY-NOTICES.md`, so changing those files changes the build.

```powershell
cd "C:\Users\CHETAN\Desktop\HIS\vscode-portable\data\projects\drive\clouddock"
npm ci
npm run rclone
npm run providers
npm run typecheck
npm run build
npm run smoke
npm run dist:all
npm run checksums
```

`npm run dist:all` can take several minutes. `npm run checksums` writes
`release\SHA256SUMS.txt` for the three public assets.

Verify the hashes before uploading:

```powershell
Get-Content .\release\SHA256SUMS.txt
Get-FileHash .\release\CloudDock-2.0.0-x64.zip -Algorithm SHA256
Get-FileHash .\release\CloudDock-2.0.0-portable.exe -Algorithm SHA256
Get-FileHash .\release\CloudDock-Setup-2.0.0.exe -Algorithm SHA256
```

Each `Get-FileHash` value must match the corresponding line. If you changed any file after building,
rebuild and rerun `npm run checksums`.

If you changed the repository contents after the first commit, commit and push again:

```powershell
git add .
git commit -m "docs: finalize 2.0.0 release notes"
git push
```

If you already created the `v2.0.0` tag before this commit, delete and recreate it (Part 4) so the tag
points at the final commit.

---

## Part 6 — Create the GitHub Release

1. Open <https://github.com/chetanpatel0/clouddock/releases/new>.
2. **Choose a tag:** select `v2.0.0`.
3. **Release title:** `CloudDock 2.0.0`
4. **Describe this release:** copy the text below, or paste the contents of
   `RELEASE_NOTES_v2.0.0.md`.
5. **Attach binaries:** drag these four files from `release\`:
   - `CloudDock-2.0.0-x64.zip`
   - `CloudDock-2.0.0-portable.exe`
   - `CloudDock-Setup-2.0.0.exe`
   - `SHA256SUMS.txt`
6. Leave **Set as the latest release** checked.
7. Click **Publish release**.

### Release notes to paste

````markdown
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

## Notes and known issues

- Google Drive sign-in works best in installed Chrome or Edge; Google rejects embedded Chromium.
- Cloud mounts require WinFsp, a separate system driver.
- Terabox and some extra backends depend on provider web APIs that can change.
- MEGA can temporarily block repeated automated sign-ins.
- The builds are unsigned, so SmartScreen may warn.

## SHA-256 checksums

```text
7aec79061cca01e801ada10331ce85437af02430eb16edb3248c91a75de5a142  CloudDock-2.0.0-x64.zip
022077956460d6899bff3f9a3391817cc82451e01057c075511a53a6e82f65ec  CloudDock-2.0.0-portable.exe
3098fb9c9cdb31ed660ca884551ddfaac9615a1b1f20d7fcad2990c7dcb363fb  CloudDock-Setup-2.0.0.exe
```

**Full changelog:** https://github.com/chetanpatel0/clouddock/blob/main/CHANGELOG.md
**Licence:** Apache-2.0. Rebranding is allowed; credit is required. See `NOTICE`.
**Credits:** https://github.com/chetanpatel0/clouddock#credits-and-attribution
````

### After publishing

1. Open <https://github.com/chetanpatel0/clouddock/releases/latest>.
2. Confirm all four assets are listed and downloadable.
3. Click each asset once. If GitHub shows a 404, the upload did not finish; edit the release and
   re-attach it.
4. Copy the `SHA256SUMS.txt` text. It must match the values you generated locally.

---

## Part 7 — Verify the public page

Open the repository in a private/incognito window so you see what a visitor sees.

- [ ] README title, tagline, badges, and hero screenshot render.
- [ ] All eight screenshots in `docs/screenshots/` load.
- [ ] `LICENSE`, `NOTICE`, `CONTRIBUTING.md`, `CHANGELOG.md`, and `SECURITY.md` links work.
- [ ] The **Releases** section shows `CloudDock 2.0.0`.
- [ ] The latest release has exactly four assets.
- [ ] The download links use the correct file names.
- [ ] GitHub detects **Apache-2.0**.
- [ ] The **Issues** page shows the bug and feature forms.
- [ ] The **Actions** tab has no failing workflow (there is no workflow by default).
- [ ] The About description and topics are present.
- [ ] The page looks reasonable on a phone-width window.

Test the checksum flow on a clean download:

```powershell
mkdir "$env:TEMP\clouddock-check"
cd "$env:TEMP\clouddock-check"
Invoke-WebRequest "https://github.com/chetanpatel0/clouddock/releases/latest/download/SHA256SUMS.txt" -OutFile SHA256SUMS.txt
Invoke-WebRequest "https://github.com/chetanpatel0/clouddock/releases/latest/download/CloudDock-Setup-2.0.0.exe" -OutFile CloudDock-Setup-2.0.0.exe
Get-FileHash .\CloudDock-Setup-2.0.0.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

The hash must match. Delete the test folder afterwards:

```powershell
cd $env:TEMP
Remove-Item .\clouddock-check -Recurse -Force
```

---

## Part 8 — Troubleshooting

### “Authentication failed” or GitHub asks for a password

GitHub does not accept account passwords for Git over HTTPS. Use one of these:

1. **Git Credential Manager** — install it from <https://git-scm.com/download/win> (the Windows
   installer includes it), then push again and sign in through the browser.
2. **Personal Access Token** — GitHub → **Settings → Developer settings → Personal access tokens →
   Tokens (classic)** → **Generate new token** → scope `repo` → copy the token → use it as the
   password when Git asks. Never paste the token into an issue, chat, or screenshot.

### “remote origin already exists”

```powershell
git remote set-url origin https://github.com/chetanpatel0/clouddock.git
git remote -v
```

### “failed to push some refs” / “fetch first”

The remote has a commit you do not have. If you created the repository empty, this should not happen.
If it does:

```powershell
git pull --rebase origin main
git push -u origin main
```

Resolve any conflict, then commit and push again.

### “File is 87.00 MB; this exceeds GitHub's file size limit”

You staged `resources/bin/rclone.exe`. Remove it from Git tracking, keep it on disk, and commit:

```powershell
git rm --cached resources/bin/rclone.exe
git commit -m "build: stop tracking downloaded rclone binary"
git push
```

Confirm `.gitignore` contains `resources/bin/rclone.exe`.

### A file I excluded still appears

`.gitignore` only affects untracked files. If a file was already staged or committed, remove it from
the index without deleting it from disk:

```powershell
git rm --cached -r node_modules
git rm --cached -r release
git rm --cached -r dist
git rm --cached -r dist-electron
git rm --cached -r smoke
git commit -m "chore: remove ignored build output from Git"
git push
```

If it was already pushed, it remains in history. For a brand-new repository, the cleanest fix is to
delete the GitHub repository, fix `.gitignore`, and push again. Never rewrite history on a repository
other people already cloned without warning them.

### README images are broken

- Check the path case: GitHub is case-sensitive. `docs/screenshots/overview.png` must match exactly.
- Check the file is committed: `git ls-files docs/screenshots`.
- Check the image is not ignored: `git check-ignore -v docs/screenshots/overview.png` should print
  nothing.
- Use forward slashes in Markdown, even on Windows.

### GitHub does not detect the licence

- `LICENSE` must be at the repository root.
- It must contain the full Apache License 2.0 text.
- `package.json` should say `"license": "Apache-2.0"`.
- Wait a minute and refresh; GitHub's licence detector can lag.

### Release asset names do not match the README

The README links to:

```text
CloudDock-Setup-2.0.0.exe
CloudDock-2.0.0-x64.zip
CloudDock-2.0.0-portable.exe
SHA256SUMS.txt
```

If you bump the version, rebuild with `npm run dist:all`, update the README links, and upload the new
names. GitHub's `releases/latest/download/<name>` URL only works when the asset name matches exactly.

### SmartScreen warns on first run

The builds are not code-signed. This is expected. Users can choose **More info → Run anyway**. Code
signing requires a paid certificate; do not claim the builds are signed.

### The release page shows old checksums

You uploaded an old `SHA256SUMS.txt`, or you rebuilt after generating it. Rebuild, rerun
`npm run checksums`, delete the old asset from the release, and upload the new one.

### I need to edit the release after publishing

Open the release, click **Edit release**, change the notes or assets, and save. To replace an asset,
delete it first, then upload the new file. Re-check the checksums afterwards.

---

## Part 9 — Future release checklist

For every new version:

1. Update `CHANGELOG.md` with the new version, date, and user-visible changes.
2. Bump `version` in `package.json` and `package-lock.json`.
3. Run:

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

4. Commit and push:

   ```powershell
   git add .
   git commit -m "release: CloudDock X.Y.Z"
   git push
   ```

5. Tag and push:

   ```powershell
   git tag -a vX.Y.Z -m "CloudDock X.Y.Z"
   git push origin vX.Y.Z
   ```

6. Create a GitHub Release with the new ZIP, portable `.exe`, installer, and `SHA256SUMS.txt`.
7. Verify the download links and hashes in an incognito window.

---

## Part 10 — What to tell people

Short description for social posts or directories:

> CloudDock is a free, local-first Windows drive hub. It indexes local disks and 75 cloud backends,
> mounts any source as a real drive letter, searches everything in one window, finds byte-identical
> duplicates, and moves files with a live transfer queue. No account, no telemetry, and your
> credentials stay on your PC. Apache-2.0, source on GitHub.

Link:

```text
https://github.com/chetanpatel0/clouddock
```

Release link:

```text
https://github.com/chetanpatel0/clouddock/releases/latest
```

---

## Final pre-publish checklist

- [ ] `LICENSE`, `NOTICE`, and `THIRD-PARTY-NOTICES.md` are present and accurate.
- [ ] `README.md` explains what CloudDock is, what it does, how to install it, and where the downloads are.
- [ ] `CONTRIBUTING.md` explains setup, testing, and pull requests.
- [ ] `CHANGELOG.md` documents 2.0.0 honestly.
- [ ] `SECURITY.md` explains private reporting.
- [ ] `.gitignore` excludes dependencies, builds, release assets, smoke output, and the 87 MB rclone binary.
- [ ] No tokens, cookies, passwords, or personal paths are staged.
- [ ] `npm run typecheck`, `npm run build`, and `npm run smoke` pass.
- [ ] `release/SHA256SUMS.txt` matches the three uploaded assets.
- [ ] The GitHub repository is public and the README renders.
- [ ] The v2.0.0 release has exactly four assets.
- [ ] The licence is detected as Apache-2.0.
- [ ] The About section and topics are filled in.
