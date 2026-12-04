import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import type { BrowserInfo } from '../shared/types';

interface Candidate {
	name: string;
	paths: string[];
}

const PROGRAM_FILES = [process.env['ProgramFiles'], process.env['ProgramFiles(x86)']].filter(
	(value): value is string => Boolean(value)
);
const LOCAL = process.env.LOCALAPPDATA ?? '';
const ROAMING = process.env.APPDATA ?? '';
const PROGRAM_DATA = process.env.ProgramData ?? '';

/** Executable names that are browsers, mapped to the label shown in the UI. */
const BROWSER_EXES: Record<string, string> = {
	'chrome.exe': 'Google Chrome',
	'msedge.exe': 'Microsoft Edge',
	'firefox.exe': 'Mozilla Firefox',
	'brave.exe': 'Brave',
	'vivaldi.exe': 'Vivaldi',
	'opera.exe': 'Opera',
	'opera_gx.exe': 'Opera GX',
	'chromium.exe': 'Chromium',
	'arc.exe': 'Arc',
	'waterfox.exe': 'Waterfox',
	'librewolf.exe': 'LibreWolf',
	'floorp.exe': 'Floorp',
	'palemoon.exe': 'Pale Moon',
	'seamonkey.exe': 'SeaMonkey',
	'yandex.exe': 'Yandex Browser',
	'browser.exe': 'Yandex Browser',
	'thorium.exe': 'Thorium',
	'iron.exe': 'SRWare Iron',
	'slimjet.exe': 'Slimjet',
	'dragon.exe': 'Comodo Dragon',
	'epic.exe': 'Epic Privacy Browser',
	'msedgebeta.exe': 'Microsoft Edge Beta',
	'msedgedev.exe': 'Microsoft Edge Dev',
};

/**
 * Executable names that are also used by unrelated software. A PATH or App
 * Paths hit is trusted only when the install path contains one of these
 * product segments. `arc.exe`, for example, is also the FreeArc archiver:
 * accepting `C:\Program Files (x86)\FreeArc\bin\Arc.exe` as Arc is wrong.
 */
const EXE_PATH_SIGNATURES: Record<string, string[]> = {
	'arc.exe': ['\\programs\\arc\\', '\\thebrowsercompany\\', '\\arc\\application\\'],
	'browser.exe': ['\\yandex\\yandexbrowser\\', '\\yandexbrowser\\'],
	'iron.exe': ['\\srware iron\\', '\\srware\\iron\\'],
	'dragon.exe': ['\\comodo\\dragon\\'],
	'epic.exe': ['\\epic privacy browser\\'],
	'opera.exe': ['\\opera\\', '\\opera gx\\', '\\opera software\\', '\\programs\\opera']
};

/** True when an executable found outside a known install folder is really a browser. */
function isBrowserPath(file: string): boolean {
	const base = path.basename(file).toLowerCase();
	if (!BROWSER_EXES[base]) return false;
	const lower = path.normalize(file).toLowerCase().replace(/\//g, '\\');
	if (/(^|\\)freearc(\\|$)/.test(lower)) return false;
	const signatures = EXE_PATH_SIGNATURES[base];
	if (!signatures) return true;
	return signatures.some((segment) => lower.includes(segment));
}


function expand(base: string, ...parts: string[]): string {
	return path.join(base, ...parts);
}

/** Well-known install locations, including per-user installs. */
function candidates(): Candidate[] {
	const list: Candidate[] = [
		{
			name: 'Google Chrome',
			paths: [
				...PROGRAM_FILES.map((base) => expand(base, 'Google', 'Chrome', 'Application', 'chrome.exe')),
				LOCAL ? expand(LOCAL, 'Google', 'Chrome', 'Application', 'chrome.exe') : ''
			]
		},
		{
			name: 'Microsoft Edge',
			paths: [
				...PROGRAM_FILES.map((base) => expand(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
				LOCAL ? expand(LOCAL, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : '',
				LOCAL ? expand(LOCAL, 'Microsoft', 'Edge Beta', 'Application', 'msedgebeta.exe') : '',
				LOCAL ? expand(LOCAL, 'Microsoft', 'Edge Dev', 'Application', 'msedgedev.exe') : ''
			]
		},
		{
			name: 'Mozilla Firefox',
			paths: [
				...PROGRAM_FILES.map((base) => expand(base, 'Mozilla Firefox', 'firefox.exe')),
				LOCAL ? expand(LOCAL, 'Mozilla Firefox', 'firefox.exe') : ''
			]
		},
		{
			name: 'Brave',
			paths: [
				...PROGRAM_FILES.map((base) => expand(base, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')),
				LOCAL ? expand(LOCAL, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe') : ''
			]
		},
		{
			name: 'Vivaldi',
			paths: [
				...PROGRAM_FILES.map((base) => expand(base, 'Vivaldi', 'Application', 'vivaldi.exe')),
				LOCAL ? expand(LOCAL, 'Vivaldi', 'Application', 'vivaldi.exe') : '',
				LOCAL ? expand(LOCAL, 'Programs', 'Vivaldi', 'Application', 'vivaldi.exe') : ''
			]
		},
		{
			name: 'Opera',
			paths: [
				...PROGRAM_FILES.map((base) => expand(base, 'Opera', 'opera.exe')),
				LOCAL ? expand(LOCAL, 'Programs', 'Opera', 'opera.exe') : '',
				LOCAL ? expand(LOCAL, 'Programs', 'Opera', 'launcher.exe') : '',
				ROAMING ? expand(ROAMING, 'Opera Software', 'Opera Stable', 'opera.exe') : ''
			]
		},
		{
			name: 'Opera GX',
			paths: [
				...PROGRAM_FILES.map((base) => expand(base, 'Opera GX', 'opera.exe')),
				LOCAL ? expand(LOCAL, 'Programs', 'Opera GX', 'opera.exe') : '',
				ROAMING ? expand(ROAMING, 'Opera Software', 'Opera GX Stable', 'opera.exe') : ''
			]
		},
		{
			name: 'Chromium',
			paths: [
				LOCAL ? expand(LOCAL, 'Chromium', 'Application', 'chrome.exe') : '',
				...PROGRAM_FILES.map((base) => expand(base, 'Chromium', 'Application', 'chrome.exe'))
			]
		},
		{
			name: 'Arc',
			paths: [LOCAL ? expand(LOCAL, 'Programs', 'Arc', 'Arc.exe') : '']
		},
		{
			name: 'Waterfox',
			paths: [
				...PROGRAM_FILES.map((base) => expand(base, 'Waterfox', 'Waterfox.exe')),
				LOCAL ? expand(LOCAL, 'Waterfox', 'Waterfox.exe') : ''
			]
		},
		{
			name: 'LibreWolf',
			paths: [
				...PROGRAM_FILES.map((base) => expand(base, 'LibreWolf', 'librewolf.exe')),
				LOCAL ? expand(LOCAL, 'LibreWolf', 'librewolf.exe') : ''
			]
		},
		{
			name: 'Floorp',
			paths: [
				...PROGRAM_FILES.map((base) => expand(base, 'Floorp', 'floorp.exe')),
				LOCAL ? expand(LOCAL, 'Programs', 'Floorp', 'floorp.exe') : ''
			]
		},
		{
			name: 'Pale Moon',
			paths: PROGRAM_FILES.map((base) => expand(base, 'Pale Moon', 'palemoon.exe'))
		},
		{
			name: 'SeaMonkey',
			paths: PROGRAM_FILES.map((base) => expand(base, 'SeaMonkey', 'seamonkey.exe'))
		},
		{
			name: 'Yandex Browser',
			paths: [
				...PROGRAM_FILES.map((base) => expand(base, 'Yandex', 'YandexBrowser', 'Application', 'browser.exe')),
				LOCAL ? expand(LOCAL, 'Yandex', 'YandexBrowser', 'Application', 'browser.exe') : ''
			]
		},
		{
			name: 'Thorium',
			paths: [
				LOCAL ? expand(LOCAL, 'Thorium', 'Application', 'thorium.exe') : '',
				...PROGRAM_FILES.map((base) => expand(base, 'Thorium', 'Application', 'thorium.exe'))
			]
		},
		{
			name: 'Slimjet',
			paths: PROGRAM_FILES.map((base) => expand(base, 'Slimjet', 'slimjet.exe'))
		},
		{
			name: 'SRWare Iron',
			paths: PROGRAM_FILES.map((base) => expand(base, 'SRWare Iron', 'iron.exe'))
		},
		{
			name: 'Comodo Dragon',
			paths: PROGRAM_FILES.map((base) => expand(base, 'Comodo', 'Dragon', 'dragon.exe'))
		},
		{
			name: 'Epic Privacy Browser',
			paths: [LOCAL ? expand(LOCAL, 'Epic Privacy Browser', 'Epic.exe') : '']
		}
	];
	return list;
}

function exists(file: string): boolean {
	if (!file) return false;
	try {
		return fs.statSync(file).isFile();
	} catch {
		return false;
	}
}

function guessName(file: string): string {
	const base = path.basename(file).toLowerCase();
	const lower = file.toLowerCase();
	if (lower.includes('\\google\\chrome\\')) return 'Google Chrome';
	if (lower.includes('\\microsoft\\edge')) return 'Microsoft Edge';
	if (lower.includes('\\bravesoftware\\')) return 'Brave';
	if (lower.includes('\\vivaldi\\')) return 'Vivaldi';
	if (lower.includes('opera gx')) return 'Opera GX';
	if (lower.includes('\\opera')) return 'Opera';
	if (lower.includes('\\waterfox\\')) return 'Waterfox';
	if (lower.includes('\\librewolf\\')) return 'LibreWolf';
	if (lower.includes('\\floorp\\')) return 'Floorp';
	if (lower.includes('\\yandex')) return 'Yandex Browser';
	if (lower.includes('\\thorium\\')) return 'Thorium';
	if (lower.includes('\\chromium\\')) return 'Chromium';
	return BROWSER_EXES[base] ?? path.basename(file, path.extname(file));
}

/** Read browser executables registered through Windows App Paths. */
function registryPaths(): string[] {
	if (process.platform !== 'win32') return [];
	const roots = ['HKLM', 'HKCU'].flatMap((hive) => [
		`${hive}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths`,
		`${hive}\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\App Paths`
	]);
	const found: string[] = [];
	for (const root of roots) {
		let output = '';
		try {
			output = execFileSync('reg.exe', ['query', root, '/s'], {
				encoding: 'utf8',
				windowsHide: true,
				stdio: ['ignore', 'pipe', 'ignore'],
				timeout: 4000,
				maxBuffer: 8 * 1024 * 1024
			});
		} catch {
			continue;
		}
		let current = '';
		for (const raw of output.split(/\r?\n/)) {
			const line = raw.trim();
			if (!line) continue;
			if (/^HKEY_/i.test(line)) {
				current = line;
				continue;
			}
			if (!current) continue;
			const exe = current.split('\\').pop()?.toLowerCase() ?? '';
			if (!BROWSER_EXES[exe]) continue;
			// App Paths stores the full executable in the default value. The
			// "Path" value is only a directory, so require a .exe suffix.
			const value = line.replace(/^.*?REG_(?:EXPAND_)?SZ\s+/i, '').trim();
			if (!/\.exe"?$/i.test(value)) continue;
			const file = value.replace(/^"(.*)"$/, '$1');
			if (isBrowserPath(file)) found.push(file);
		}
	}
	return found;
}

/** Find portable installs that are exposed on the user's PATH. */
function pathExecutables(): string[] {
	if (process.platform !== 'win32') return [];
	// One `where.exe` call for every browser name is much faster than one
	// process per executable. `where` exits with 1 when a name is missing but
	// still prints the matches it found, so use spawnSync and keep stdout.
	const result = spawnSync('where.exe', Object.keys(BROWSER_EXES), {
		encoding: 'utf8',
		windowsHide: true,
		stdio: ['ignore', 'pipe', 'ignore'],
		timeout: 3000,
		maxBuffer: 512 * 1024
	});
	return (result.stdout ?? '')
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line && /\.exe$/i.test(line) && isBrowserPath(line));
}

function standardRoots(): string[] {
	return [...PROGRAM_FILES, LOCAL, ROAMING, PROGRAM_DATA].filter(Boolean);
}

function isPortable(file: string): boolean {
	const lower = file.toLowerCase();
	const roots = standardRoots().map((root) => root.toLowerCase());
	return !roots.some((root) => lower === root || lower.startsWith(`${root}\\`));
}

let cache: { at: number; browsers: BrowserInfo[] } | null = null;
const CACHE_MS = 60_000;

/**
 * Every browser installed for this Windows user, including per-user installs,
 * App Paths registrations and portable builds exposed on PATH. Results are
 * cached briefly because the Settings page and Add Source both ask for the
 * list; `force` bypasses the cache from the Re-scan button.
 */
export function listBrowsers(force = false): BrowserInfo[] {
	const now = Date.now();
	if (!force && cache && now - cache.at < CACHE_MS) return cache.browsers;

	const found: BrowserInfo[] = [];
	const seen = new Set<string>();
	const add = (file: string, preferredName?: string, trusted = false) => {
		if (!file || !exists(file)) return;
		// Candidate paths are constructed from known product folders. PATH and
		// registry hits are only trusted after the product identity check.
		if (!trusted && !isBrowserPath(file)) return;
		const key = path.normalize(file).toLowerCase();
		if (seen.has(key)) return;
		seen.add(key);
		found.push({
			name: preferredName || guessName(file),
			path: file,
			portable: isPortable(file)
		});
	};

	for (const candidate of candidates()) {
		for (const file of candidate.paths) add(file, candidate.name, true);
	}
	for (const file of registryPaths()) add(file);
	for (const file of pathExecutables()) add(file);

	const order = (name: string) => {
		const index = ['Google Chrome', 'Microsoft Edge', 'Mozilla Firefox', 'Brave', 'Vivaldi', 'Opera'].indexOf(name);
		return index < 0 ? 99 : index;
	};
	const browsers = found.sort(
		(a, b) => order(a.name) - order(b.name) || a.name.localeCompare(b.name) || a.path.localeCompare(b.path)
	);
	cache = { at: now, browsers };
	return browsers;
}

/**
 * Launch a URL in an explicit browser. OAuth never falls back to the Windows
 * default: the caller must supply the exact executable the user chose.
 */
export async function openUrl(url: string, browserPath?: string): Promise<void> {
	if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
		throw new Error('Only http(s) authorization links can be opened.');
	}
	const chosen = (browserPath ?? '').trim();
	if (!chosen) {
		throw new Error('Choose a browser executable before opening the authorization link.');
	}
	if (!exists(chosen)) throw new Error('That browser executable no longer exists. Choose it again.');
	const child = spawn(chosen, [url], {
		detached: true,
		stdio: 'ignore',
		windowsHide: true
	});
	child.unref();
}

export function browserName(file: string): string {
	const found = listBrowsers().find((item) => item.path.toLowerCase() === file.toLowerCase());
	return found?.name ?? path.basename(file);
}
