import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { app, dialog } from 'electron';
import { APP_NAME, DATA_FOLDER, LEGACY_DATA_FOLDER } from '../shared/types';

/**
 * CloudDock keeps everything it writes next to the application.
 *
 * Settings, indexes, thumbnails, rclone config, Chromium session data and
 * temporary files all live in one folder:
 *
 *   <folder containing CloudDock.exe>\CloudDockData
 *
 * The portable electron-builder launcher extracts the app to %TEMP%, but it
 * sets PORTABLE_EXECUTABLE_DIR so the data folder still ends up next to the
 * real portable .exe the user launched. The per-user installer is writable,
 * so the same layout works for an installed copy.
 *
 * An all-users install lives in Program Files, which a standard user cannot
 * write to. Those builds keep each Windows user's profile in
 * %LOCALAPPDATA%\CloudDock\CloudDockData instead of asking for elevation.
 */

const PURGE_MARKER = 'purge.pending';

// Captured before applyPortablePaths redirects TEMP. The relaunched portable
// launcher must extract into the real system temp, never inside the profile
// that is about to be wiped.
const HOST_TEMP = process.env.TEMP;
const HOST_TMP = process.env.TMP;
const HOST_RCLONE_CACHE = process.env.RCLONE_CACHE_DIR;

export interface PortableInfo {
	dataDir: string;
	baseDir: string;
	/** True when data stays beside the application; false for an all-users install. */
	portable: boolean;
	installed: boolean;
	/** True when an installed copy keeps its profile in %LOCALAPPDATA%. */
	fallback: boolean;
}

function migrateLegacyFolder(baseDir: string): void {
	const target = path.join(baseDir, DATA_FOLDER);
	const legacy = path.join(baseDir, LEGACY_DATA_FOLDER);
	if (fs.existsSync(target) || !fs.existsSync(legacy)) return;
	try {
		fs.renameSync(legacy, target);
		return;
	} catch {
		/* fall back to a copy when a file is locked */
	}
	try {
		fs.cpSync(legacy, target, { recursive: true, force: false, errorOnExist: false });
		fs.writeFileSync(
			path.join(target, 'MIGRATED-FROM-NEXUSDRIVE.txt'),
			`Copied from ${LEGACY_DATA_FOLDER} on ${new Date().toISOString()}.\n` +
				`The original folder was left in place. Delete it after confirming CloudDock works.\n`,
			'utf8'
		);
	} catch {
		/* the app will start with a fresh profile if the copy fails */
	}
}

function canWrite(dir: string): boolean {
	try {
		fs.mkdirSync(dir, { recursive: true });
		const probe = path.join(dir, `.write-test-${process.pid}`);
		fs.writeFileSync(probe, 'ok', 'utf8');
		fs.rmSync(probe, { force: true });
		return true;
	} catch {
		return false;
	}
}

function isInside(file: string, root: string | undefined): boolean {
	if (!root) return false;
	const rel = path.relative(path.resolve(root), path.resolve(file));
	return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function isProtectedInstall(): boolean {
	return [
		process.env.ProgramFiles,
		process.env['ProgramFiles(x86)'],
		process.env.ProgramW6432
	].some((root) => isInside(process.execPath, root));
}

/** NSIS creates this beside the app; a ZIP or portable copy does not. */
function hasUninstaller(baseDir: string): boolean {
	try {
		return fs.readdirSync(baseDir).some((name) => /^Uninstall .+\.exe$/i.test(name));
	} catch {
		return false;
	}
}

function perUserDataDir(): string {
	const local = (process.env.LOCALAPPDATA ?? '').trim();
	const base = local || path.join(app.getPath('home'), 'AppData', 'Local');
	return path.join(base, APP_NAME, DATA_FOLDER);
}

export function resolvePortable(): PortableInfo {
	const installed = app.isPackaged && !(process.env.PORTABLE_EXECUTABLE_DIR ?? '').trim();
	if (!app.isPackaged) {
		const root = app.getAppPath();
		migrateLegacyFolder(root);
		return {
			dataDir: path.join(root, DATA_FOLDER),
			baseDir: root,
			portable: true,
			installed: false,
			fallback: false
		};
	}

	const portableDir = (process.env.PORTABLE_EXECUTABLE_DIR ?? '').trim();
	const baseDir = portableDir || path.dirname(process.execPath);
	const besideApp = path.join(baseDir, DATA_FOLDER);

	// The single-file launcher must keep its profile beside the outer .exe so
	// the profile travels with it. Read-only media gets the normal clear error.
	if (portableDir) {
		migrateLegacyFolder(baseDir);
		return { dataDir: besideApp, baseDir, portable: true, installed, fallback: false };
	}

	// A default all-users install lives under Program Files. It is readable to
	// everyone but writable only to administrators, so a standard user cannot
	// create CloudDockData there. Use a per-user profile instead of requiring
	// elevation every time CloudDock starts.
	const protectedInstall = isProtectedInstall();
	if (!protectedInstall && canWrite(besideApp)) {
		migrateLegacyFolder(baseDir);
		return { dataDir: besideApp, baseDir, portable: true, installed, fallback: false };
	}

	// Also cover a custom all-users install folder outside Program Files. The
	// NSIS uninstaller is the marker that this is an installed copy, not a
	// read-only ZIP/portable extraction that should stay self-contained.
	if (protectedInstall || hasUninstaller(baseDir)) {
		return {
			dataDir: perUserDataDir(),
			baseDir,
			portable: false,
			installed,
			fallback: true
		};
	}

	// Portable copy on read-only media: report the unwritable location instead
	// of quietly storing data on this PC.
	return { dataDir: besideApp, baseDir, portable: true, installed, fallback: false };
}

function ensureWritable(dir: string): void {
	fs.mkdirSync(dir, { recursive: true });
	const probe = path.join(dir, `.write-test-${process.pid}`);
	fs.writeFileSync(probe, 'ok', 'utf8');
	fs.rmSync(probe, { force: true });
}

/**
 * Redirect every Electron/Chromium write location into the CloudDock folder.
 * Must run before app.whenReady() and before any service opens a file.
 */
export function applyPortablePaths(dataDir: string): void {
	const sessionDir = path.join(dataDir, 'session');
	const tempDir = path.join(dataDir, 'temp');
	const logsDir = path.join(dataDir, 'logs');
	const crashDir = path.join(dataDir, 'crashes');

	ensureWritable(dataDir);
	for (const dir of [dataDir, sessionDir, tempDir, logsDir, crashDir]) {
		fs.mkdirSync(dir, { recursive: true });
	}

	app.setPath('userData', dataDir);
	app.setPath('sessionData', sessionDir);
	app.setPath('temp', tempDir);
	app.setAppLogsPath(logsDir);
	app.setPath('crashDumps', crashDir);

	// Child processes (rclone, PowerShell, unzip) inherit these, so their
	// temporary files also stay inside the CloudDock folder.
	process.env.TEMP = tempDir;
	process.env.TMP = tempDir;
	process.env.RCLONE_CACHE_DIR = path.join(dataDir, 'rclone', 'cache');
}

/** Show a clear message instead of silently falling back to %APPDATA%. */
export function failPortable(error: unknown): void {
	const message = error instanceof Error ? error.message : String(error);
	dialog.showErrorBox(
		`${APP_NAME} cannot start`,
		`${APP_NAME} keeps its data in a CloudDockData folder next to the application, or in your Windows user profile for an all-users install.\n\n` +
			`The data folder is not writable:\n${message}\n\n` +
			`For a portable copy, move ${APP_NAME} (or the ${APP_NAME} folder) somewhere you can write, such as your Desktop or a USB drive. ` +
			`For an installed copy, reinstall ${APP_NAME} for your user or check the folder permissions shown above, then start it again.`
	);
	app.exit(1);
}

function alive(pid: number): Promise<boolean> {
	if (!pid || pid === process.pid) return Promise.resolve(false);
	return new Promise((resolve) => {
		// `process.kill(pid, 0)` is not reliable on Windows: PIDs are recycled
		// quickly, so a dead CloudDock PID can belong to an unrelated process.
		// Ask tasklist for the image name instead.
		try {
			execFile(
				'tasklist',
				['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'],
				{ windowsHide: true },
				(error, stdout) => {
					if (error) return resolve(false);
					resolve(/CloudDock\.exe|NexusDrive\.exe/i.test(stdout));
				}
			);
		} catch {
			resolve(false);
		}
	});
}

async function delay(ms: number): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, ms));
}

async function runReg(args: string[]): Promise<void> {
	await new Promise<void>((resolve) => {
		try {
			const child = execFile('reg', args, { windowsHide: true }, () => resolve());
			child.on('error', () => resolve());
		} catch {
			resolve();
		}
	});
}

async function runQuiet(command: string, args: string[]): Promise<void> {
	await new Promise<void>((resolve) => {
		try {
			const child = execFile(command, args, { windowsHide: true }, () => resolve());
			child.on('error', () => resolve());
		} catch {
			resolve();
		}
	});
}

/** Remove registry keys this app (or an installer) could ever have created. */
export async function cleanupRegistry(networkLetters: string[] = []): Promise<void> {
	if (process.platform !== 'win32') return;

	const names = ['CloudDock', 'NexusDrive'];
	const keys: string[] = [];
	for (const name of names) {
		keys.push(
			`HKCU\\Software\\${name}`,
			`HKCU\\Software\\Classes\\${name}`,
			`HKCU\\Software\\Classes\\Applications\\${name}.exe`,
			`HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${name}`,
			`HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${name}.exe`
		);
	}
	for (const key of keys) {
		await runReg(['delete', key, '/f']);
	}
	for (const name of names) {
		await runReg(['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', name, '/f']);
	}

	// Only the drive letters this app mapped, never the user's other drives.
	for (const letter of networkLetters) {
		const clean = letter.replace(':', '').trim();
		if (/^[A-Za-z]$/.test(clean)) {
			await runReg(['delete', `HKCU\\Network\\${clean.toUpperCase()}`, '/f']);
		}
	}

	// Windows shell bookkeeping (MuiCache / compatibility assistant) can record
	// the executable path just by launching it. Remove only values that mention
	// CloudDock or NexusDrive, leaving every other application untouched.
	const shellCleanup = `
$ErrorActionPreference = 'SilentlyContinue'
$paths = @(
  'HKCU:\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache',
  'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Compatibility Assistant\\Store'
)
foreach ($p in $paths) {
  if (Test-Path $p) {
    $item = Get-Item $p
    foreach ($name in $item.GetValueNames()) {
      if ($name -match 'CloudDock|NexusDrive') { Remove-ItemProperty -Path $p -Name $name -Force }
    }
  }
}
`;
	await runQuiet('powershell.exe', [
		'-NoProfile',
		'-NonInteractive',
		'-ExecutionPolicy',
		'Bypass',
		'-Command',
		shellCleanup
	]);
}

/**
 * Remove data folders left by older builds that used %APPDATA%/%LOCALAPPDATA%.
 * Nothing else on the machine is touched.
 */
export async function cleanupLegacyData(): Promise<void> {
	const roaming = process.env.APPDATA;
	const local = process.env.LOCALAPPDATA;
	const candidates: string[] = [];
	for (const base of [roaming, local]) {
		if (!base) continue;
		for (const name of ['CloudDock', 'clouddock', 'NexusDrive', 'nexusdrive']) {
			candidates.push(path.join(base, name));
		}
	}
	for (const dir of candidates) {
		await fsp.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }).catch(() => undefined);
	}
}

export interface PurgeMarker {
	pid: number;
	letters: string[];
	createdAt: number;
}

function readMarker(file: string): PurgeMarker | null {
	try {
		const raw = fs.readFileSync(file, 'utf8');
		const parsed = JSON.parse(raw) as Partial<PurgeMarker>;
		return {
			pid: Number(parsed.pid) || 0,
			letters: Array.isArray(parsed.letters) ? parsed.letters.filter((x): x is string => typeof x === 'string') : [],
			createdAt: Number(parsed.createdAt) || Date.now()
		};
	} catch {
		return null;
	}
}

/**
 * Runs before app.whenReady() on the fresh process. Deletes the previous
 * instance's data (including Chromium's locked cache files) and registry
 * entries, then lets the app start with a virgin profile.
 */
export async function purgeIfPending(dataDir: string): Promise<boolean> {
	const markerPath = path.join(dataDir, PURGE_MARKER);
	if (!fs.existsSync(markerPath)) return false;
	const marker = readMarker(markerPath);

	// The old instance asked us to clean up. Give it a moment to release files.
	const deadline = Date.now() + 12_000;
	while (marker?.pid && (await alive(marker.pid)) && Date.now() < deadline) {
		await delay(200);
	}

	let entries: fs.Dirent[] = [];
	try {
		entries = await fsp.readdir(dataDir, { withFileTypes: true });
	} catch {
		return false;
	}

	// Safety net: if this executable somehow lives inside the profile (for
	// example the portable launcher was started with a redirected TEMP), never
	// try to delete the folder it is running from. It would block for minutes
	// on locked DLLs and could destabilise the new instance.
	const exeRel = path.relative(dataDir, path.dirname(process.execPath));
	const protectedTop =
		exeRel && !exeRel.startsWith('..') && !path.isAbsolute(exeRel)
			? exeRel.split(path.sep)[0]
			: '';

	for (const entry of entries) {
		if (entry.name === PURGE_MARKER) continue;
		if (protectedTop && entry.name === protectedTop) continue;
		await fsp
			.rm(path.join(dataDir, entry.name), {
				recursive: true,
				force: true,
				maxRetries: 8,
				retryDelay: 180
			})
			.catch(() => undefined);
	}

	await cleanupRegistry(marker?.letters ?? []);
	await cleanupLegacyData();
	await fsp.rm(markerPath, { force: true }).catch(() => undefined);
	return true;
}

function restoreHostEnvironment(): void {
	if (HOST_TEMP) process.env.TEMP = HOST_TEMP;
	else delete process.env.TEMP;
	if (HOST_TMP) process.env.TMP = HOST_TMP;
	else delete process.env.TMP;
	if (HOST_RCLONE_CACHE) process.env.RCLONE_CACHE_DIR = HOST_RCLONE_CACHE;
	else delete process.env.RCLONE_CACHE_DIR;
}

function relaunchPortable(exe: string): void {
	// app.relaunch is handled by Chromium after this process exits and is not
	// tied to the portable launcher's temporary extraction folder. Point it at
	// the outer portable .exe, not the inner copy in %TEMP%.
	app.relaunch({ execPath: exe, args: process.argv.slice(1) });
}

/**
 * Marks the profile for deletion, schedules a restart and exits immediately.
 * The next process performs the actual wipe before creating a window.
 */
export function purgeAndRestart(dataDir: string, networkLetters: string[]): void {
	fs.mkdirSync(dataDir, { recursive: true });
	const marker: PurgeMarker = {
		pid: process.pid,
		letters: networkLetters,
		createdAt: Date.now()
	};
	fs.writeFileSync(path.join(dataDir, PURGE_MARKER), JSON.stringify(marker), 'utf8');

	try {
		app.clearRecentDocuments();
	} catch {
		/* not available before ready */
	}

	// The new process must start with the real system temp path. Otherwise the
	// single-file portable launcher would unpack itself inside CloudDockData.
	restoreHostEnvironment();

	const portableExe = (process.env.PORTABLE_EXECUTABLE_FILE ?? '').trim();
	if (portableExe) {
		relaunchPortable(portableExe);
	} else {
		app.relaunch();
	}
	setTimeout(() => app.exit(0), 900);
}
