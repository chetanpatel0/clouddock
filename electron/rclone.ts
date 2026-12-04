import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import type { Ctx } from './context';
import { PROVIDER_MAP } from '../shared/providers';
import { ENCRYPTED_FILE_SUFFIX, type ProviderId } from '../shared/types';
import {
	ensureDir,
	errMessage,
	fileExists,
	runCommand,
	runPowerShell,
	sleep
} from './util';

export interface RcloneInfo {
	available: boolean;
	path?: string;
	version?: string;
	source?: 'settings' | 'bundled' | 'userData' | 'path';
}

export interface CloudEntry {
	name: string;
	path: string;
	size: number;
	modified: number;
	isDir: boolean;
	ext: string;
}

export interface TransferStats {
	bytesDone: number;
	bytesTotal: number;
	percent: number;
	speed: number;
	eta: number;
}

const RCONE_DOWNLOAD =
	'https://github.com/gulp79/rclone-extra/releases/download/v1.76.0-extra/rclone-windows-amd64.zip';

function unitsToBytes(value: number, unit: string): number {
	const u = unit.toLowerCase();
	if (u.startsWith('k')) return value * 1024;
	if (u.startsWith('m')) return value * 1024 ** 2;
	if (u.startsWith('g')) return value * 1024 ** 3;
	if (u.startsWith('t')) return value * 1024 ** 4;
	return value;
}

export function parseStatsLine(line: string): TransferStats | null {
	// rclone 1.76 with --stats-one-line logs lines such as:
	//   2026/11/28 12:12:16 INFO  :    10.996 MiB / 100 MiB, 11%, 20.9 MiB/s, ETA 4s
	// Older versions include a "Transferred:" prefix, so both forms are valid.
	// The percentage can be -1 while rclone is still counting, and ETA can be "-".
	const m = line.match(
		/(?:Transferred:\s*)?(-?[\d.]+)\s*([KMGTP]?i?B)\s*\/\s*(-?[\d.]+)\s*([KMGTP]?i?B),\s*(-?\d+)%,\s*([\d.]+)\s*([KMGTP]?i?B)\/s(?:,\s*ETA\s*([\dhms-]+))?/i
	);
	if (!m) return null;
	const bytesDone = Math.max(0, unitsToBytes(Number(m[1]), m[2]));
	const bytesTotal = Math.max(0, unitsToBytes(Number(m[3]), m[4]));
	const percent = Math.max(0, Math.min(100, Number(m[5]) || 0));
	const speed = unitsToBytes(Number(m[6]), m[7]);
	let eta = 0;
	if (m[8] && m[8] !== '-') {
		const parts = m[8].match(/(\d+)([hms])/g) ?? [];
		for (const part of parts) {
			const value = Number(part.slice(0, -1));
			const unit = part.slice(-1);
			eta += unit === 'h' ? value * 3600 : unit === 'm' ? value * 60 : value;
		}
	}
	return { bytesDone, bytesTotal, percent, speed, eta };
}

/**
 * Feed a byte stream into a line callback. rclone can terminate stats with
 * "\r", "\n" or "\r\n", and a chunk can split a line anywhere, so keep the
 * trailing partial line until the next chunk arrives.
 */
export function lineReader(onLine: (line: string) => void): (chunk: Buffer) => void {
	let carry = '';
	return (chunk: Buffer) => {
		carry += stripAnsi(chunk.toString('utf8'));
		const parts = carry.split(/\r\n|\n|\r/);
		carry = parts.pop() ?? '';
		for (const line of parts) {
			if (line) onLine(line);
		}
	};
}

function stripAnsi(value: string): string {
	return value.replace(/\u001b\[[0-9;]*m/g, '');
}

export class Rclone {
	configPath: string;
	cacheDir: string;
	private resolved: RcloneInfo | null = null;
	private children = new Map<string, ChildProcess>();

	constructor(private ctx: Ctx) {
		this.configPath = path.join(ctx.dirs.rclone, 'rclone.conf');
		this.cacheDir = path.join(ctx.dirs.rclone, 'cache');
		ensureDir(ctx.dirs.rclone);
		ensureDir(this.cacheDir);
		if (!fileExists(this.configPath)) {
			fs.writeFileSync(this.configPath, '', 'utf8');
		}
		// Keep the config readable by the current user only where possible.
		try {
			runCommand('icacls', [this.configPath, '/inheritance:r', '/grant:r', `${process.env.USERNAME}:F`], {
				timeoutMs: 5000
			}).catch(() => undefined);
		} catch {
			/* best effort */
		}
	}

	private bundledPath(): string {
		const base = app.isPackaged
			? path.join(process.resourcesPath, 'resources')
			: path.join(app.getAppPath(), 'resources');
		return path.join(base, 'bin', 'rclone.exe');
	}

	async detect(force = false): Promise<RcloneInfo> {
		if (this.resolved && !force) return this.resolved;
		const candidates: { path: string; source: RcloneInfo['source'] }[] = [];
		const custom = this.ctx.store.data.settings.rclonePath;
		if (custom) candidates.push({ path: custom, source: 'settings' });
		candidates.push({ path: this.bundledPath(), source: 'bundled' });
		candidates.push({ path: path.join(this.ctx.dirs.bin, 'rclone.exe'), source: 'userData' });

		const pathEntries = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
		for (const entry of pathEntries) {
			const candidate = path.join(entry.replace(/^"|"$/g, ''), 'rclone.exe');
			if (fileExists(candidate)) candidates.push({ path: candidate, source: 'path' });
		}

		for (const candidate of candidates) {
			if (!fileExists(candidate.path)) continue;
			try {
				const result = await runCommand(candidate.path, ['version'], { timeoutMs: 15_000 });
				if (result.code === 0) {
					const version = result.stdout.split(/\r?\n/)[0]?.trim();
					this.resolved = { available: true, path: candidate.path, version, source: candidate.source };
					return this.resolved;
				}
			} catch {
				/* try next */
			}
		}
		this.resolved = { available: false };
		return this.resolved;
	}

	async ensure(): Promise<RcloneInfo> {
		const current = await this.detect();
		if (current.available) return current;
		this.ctx.log('rclone not found; downloading engine');
		const zipPath = path.join(this.ctx.dirs.temp, 'rclone.zip');
		const extractDir = path.join(this.ctx.dirs.temp, 'rclone-extract');
		await fsp.rm(extractDir, { recursive: true, force: true });
		ensureDir(extractDir);
		const response = await fetch(RCONE_DOWNLOAD, { redirect: 'follow' });
		if (!response.ok) {
			throw new Error(`Could not download rclone (HTTP ${response.status}). Check your connection.`);
		}
		const array = new Uint8Array(await response.arrayBuffer());
		await fsp.writeFile(zipPath, array);
		await runPowerShell(
			`Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
			120_000
		);
		const dirs = await fsp.readdir(extractDir, { withFileTypes: true });
		let source: string | null = null;
		for (const entry of dirs) {
			if (!entry.isDirectory()) continue;
			const candidate = path.join(extractDir, entry.name, 'rclone.exe');
			if (fileExists(candidate)) {
				source = candidate;
				break;
			}
		}
		if (!source) {
			const direct = path.join(extractDir, 'rclone.exe');
			if (fileExists(direct)) source = direct;
		}
		if (!source) throw new Error('rclone archive did not contain rclone.exe');
		ensureDir(this.ctx.dirs.bin);
		const dest = path.join(this.ctx.dirs.bin, 'rclone.exe');
		await fsp.copyFile(source, dest);
		await fsp.rm(zipPath, { force: true });
		await fsp.rm(extractDir, { recursive: true, force: true });
		const info = await this.detect(true);
		if (!info.available) throw new Error('rclone downloaded but did not run');
		this.ctx.log(`rclone ready: ${info.version} (${dest})`);
		return info;
	}

	async run(
		args: string[],
		options: { timeoutMs?: number; maxOutput?: number } = {}
	): Promise<{ code: number; stdout: string; stderr: string }> {
		const info = await this.detect();
		if (!info.available || !info.path) throw new Error('Cloud engine (rclone) is not installed yet.');
		try {
			return await runCommand(info.path, ['--config', this.configPath, '--cache-dir', this.cacheDir, ...args], {
				timeoutMs: options.timeoutMs ?? 90_000,
				maxOutput: options.maxOutput ?? 32 * 1024 * 1024,
				env: {
					RCLONE_CONFIG: this.configPath,
					RCLONE_CACHE_DIR: this.cacheDir
				}
			});
		} catch (error) {
			throw new Error(`Cloud engine failed: ${errMessage(error)}`);
		}
	}

	async version(): Promise<string> {
		const info = await this.detect();
		return info.version ?? 'not available';
	}

	async obscure(value: string): Promise<string> {
		const result = await this.run(['obscure', value], { timeoutMs: 15_000 });
		if (result.code !== 0) throw new Error(result.stderr.trim() || 'Could not obscure password');
		return result.stdout.trim();
	}

	private async configCreate(remote: string, type: string, values: Record<string, string>): Promise<void> {
		const args = ['config', 'create', remote, type];
		for (const [key, value] of Object.entries(values)) {
			if (value === undefined || value === null || value === '') continue;
			args.push(`${key}=${value}`);
		}
		// rclone starts interactive prompts—including its own browser OAuth
		// flow—whenever an option is missing. CloudDock supplies every value or
		// accepts rclone's defaults, so programmatic creation must never prompt.
		args.push('--non-interactive');
		const result = await this.run(args, { timeoutMs: 60_000 });
		if (result.code !== 0) {
			throw new Error(cleanRcloneError(result.stderr) || `Could not create remote (${result.code})`);
		}
	}

	/**
	 * Set one or more options on an existing remote. rclone obscures its own
	 * `IsPassword` options inside `config create`/`update`, so passwords must be
	 * passed in clear text here and never pre-obscured by the app.
	 */
	async configUpdate(remote: string, values: Record<string, string>): Promise<void> {
		if (!remote) throw new Error('No remote was selected.');
		const args = ['config', 'update', remote];
		for (const [key, value] of Object.entries(values)) {
			if (value === undefined || value === null) continue;
			args.push(`${key}=${value}`);
		}
		if (args.length === 3) return;
		const result = await this.run(args, { timeoutMs: 60_000 });
		if (result.code !== 0) {
			throw new Error(cleanRcloneError(result.stderr) || 'Could not update the remote settings.');
		}
	}

	async configUpdateOne(remote: string, key: string, value: string): Promise<void> {
		await this.configUpdate(remote, { [key]: value });
	}

	/**
	 * Store an OAuth token captured by `rclone authorize`. `config update`
	 * starts its own browser flow unless `--non-interactive` is set, which is
	 * exactly why a successful browser sign-in used to time out and discard
	 * the remote. The token is verified in the raw config afterwards and
	 * written atomically if this rclone build did not persist it.
	 */
	async configUpdateToken(remote: string, token: string): Promise<void> {
		if (!remote) throw new Error('No remote was selected.');
		let normalized: string;
		try {
			const parsed = JSON.parse(token) as { access_token?: unknown };
			if (!parsed || typeof parsed !== 'object' || !parsed.access_token) {
				throw new Error('missing access_token');
			}
			normalized = JSON.stringify(parsed);
		} catch {
			throw new Error('The authorization token is not valid JSON.');
		}
		const result = await this.run(
			['config', 'update', remote, 'token', normalized, '--non-interactive'],
			{ timeoutMs: 60_000 }
		);
		if (result.code !== 0) {
			throw new Error(cleanRcloneError(result.stderr) || 'Could not save the authorization token.');
		}
		const stored = await this.rawRemoteConfig(remote);
		if (!stored.includes(normalized)) {
			await this.writeRawRemoteValue(remote, 'token', normalized);
		}
	}

	/** Atomically set one key in a remote block of rclone.conf. */
	private async writeRawRemoteValue(remote: string, key: string, value: string): Promise<void> {
		const content = await fsp.readFile(this.configPath, 'utf8');
		const lines = content.split(/\r?\n/);
		const start = lines.findIndex((line) => line.trim() === `[${remote}]`);
		if (start < 0) throw new Error('The saved remote configuration could not be found.');
		let end = lines.length;
		for (let index = start + 1; index < lines.length; index += 1) {
			const trimmed = lines[index].trim();
			if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
				end = index;
				break;
			}
		}
		const block = lines.slice(start + 1, end);
		const existing = block.findIndex((line) => {
			const trimmed = line.trim();
			return trimmed.startsWith(`${key}=`) || trimmed.startsWith(`${key} `);
		});
		const entry = `${key} = ${value}`;
		if (existing >= 0) block[existing] = entry;
		else block.push(entry);
		const next = [...lines.slice(0, start + 1), ...block, ...lines.slice(end)];
		const temp = `${this.configPath}.${process.pid}.tmp`;
		await fsp.writeFile(temp, next.join('\n'), 'utf8');
		await fsp.rename(temp, this.configPath);
	}

	/**
	 * Build the unpadded base64 config blob `rclone authorize <backend> <blob>`
	 * expects. It carries the remote's OAuth settings (custom client id/secret,
	 * tenant, region, auth/token URLs, scope) so the sign-in uses the same app
	 * that is stored on the remote. rclone rejects padded base64 here.
	 */
	async oauthConfigBlob(remote: string): Promise<string> {
		const raw = await this.rawRemoteConfig(remote);
		if (!raw) return '';
		const values: Record<string, string> = {};
		for (const line of raw.split(/\r?\n/)) {
			const trimmed = line.trim();
			if (!trimmed || trimmed.startsWith('[') || trimmed.startsWith(';') || trimmed.startsWith('#')) {
				continue;
			}
			const eq = trimmed.indexOf('=');
			if (eq <= 0) continue;
			const key = trimmed.slice(0, eq).trim();
			const value = trimmed.slice(eq + 1).trim();
			if (!key || !value || key === 'type' || key === 'token') continue;
			values[key] = value;
		}
		if (!Object.keys(values).length) return '';
		return Buffer.from(JSON.stringify(values), 'utf8')
			.toString('base64')
			.replace(/=+$/, '');
	}

	async configShow(remote: string): Promise<string> {
		const result = await this.run(['config', 'show', remote], { timeoutMs: 20_000 });
		return result.code === 0 ? result.stdout : '';
	}

	/**
	 * Read a remote's raw config block. `rclone config show` masks passwords as
	 * "*** ENCRYPTED ***", so cloning a crypt must read the obscured values
	 * straight from rclone.conf instead.
	 */
	async rawRemoteConfig(remote: string): Promise<string> {
		if (!remote) return '';
		const content = await fsp.readFile(this.configPath, 'utf8').catch(() => '');
		const lines = content.split(/\r?\n/);
		const out: string[] = [];
		let inside = false;
		for (const line of lines) {
			const trimmed = line.trim();
			if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
				const name = trimmed.slice(1, -1).trim();
				if (inside && name !== remote) break;
				inside = name === remote;
				if (inside) out.push(line);
				continue;
			}
			if (inside) out.push(line);
		}
		return out.join('\n');
	}

	async configPassword(remote: string, key: string, value: string): Promise<void> {
		const result = await this.run(['config', 'password', remote, key, value], { timeoutMs: 30_000 });
		if (result.code !== 0) {
			throw new Error(cleanRcloneError(result.stderr) || 'Could not change the vault password.');
		}
	}

	/** Create a crypt overlay. rclone obscures password/password2 in the config. */
	async createCryptRemote(
		remote: string,
		target: string,
		password: string,
		salt: string,
		format: 'marker' | 'standard' = 'marker'
	): Promise<void> {
		const marker = format === 'marker';
		const args = [
			'config',
			'create',
			remote,
			'crypt',
			`remote=${target}`,
			`filename_encryption=${marker ? 'off' : 'standard'}`,
			`directory_name_encryption=${marker ? 'false' : 'true'}`,
			`password=${password}`,
			`password2=${salt}`
		];
		if (marker) args.push(`suffix=${ENCRYPTED_FILE_SUFFIX}`);
		const result = await this.run(args, { timeoutMs: 60_000 });
		if (result.code !== 0) {
			throw new Error(cleanRcloneError(result.stderr) || 'Could not create the encryption vault.');
		}
	}

	/**
	 * Create another crypt remote that uses the same password as an existing
	 * vault but points at a different folder. The obscured secrets are copied
	 * verbatim from the raw config file (rclone's `config show` masks them), so
	 * the plain password never has to be kept in memory or on disk.
	 */
	async cloneCryptRemote(
		existing: string,
		remote: string,
		target: string,
		format: 'marker' | 'standard' = 'standard'
	): Promise<void> {
		const config = await this.rawRemoteConfig(existing);
		if (!config.includes('type = crypt')) {
			throw new Error('The encryption vault configuration is missing. Restore a backup that includes rclone.conf.');
		}
		const value = (key: string): string => {
			const match = new RegExp(`^${key}\\s*=\\s*(.+)$`, 'mi').exec(config);
			return match ? match[1].trim() : '';
		};
		const password = value('password');
		const password2 = value('password2');
		if (!password) throw new Error('The encryption vault has no password configured.');
		const marker = format === 'marker';
		const args = [
			'config',
			'create',
			remote,
			'crypt',
			`remote=${target}`,
			`filename_encryption=${marker ? 'off' : value('filename_encryption') || 'standard'}`,
			`directory_name_encryption=${marker ? 'false' : value('directory_name_encryption') || 'true'}`,
			`password=${password}`
		];
		if (marker) args.push(`suffix=${ENCRYPTED_FILE_SUFFIX}`);
		else if (value('suffix')) args.push(`suffix=${value('suffix')}`);
		if (password2) args.push(`password2=${password2}`);
		args.push('--no-obscure');
		const result = await this.run(args, { timeoutMs: 60_000 });
		if (result.code !== 0) {
			throw new Error(cleanRcloneError(result.stderr) || 'Could not create the encrypted folder.');
		}
	}

	async createRemote(remote: string, providerId: ProviderId, config: Record<string, string>): Promise<void> {
		const def = PROVIDER_MAP[providerId];
		if (!def) throw new Error(`Unknown provider: ${providerId}`);
		if (def.auth === 'config') {
			const block = (config.block ?? '').trim();
			if (!block) throw new Error('Paste a config block first.');
			const parsed = parseConfigBlock(block);
			if (!parsed.type) throw new Error('The config block must contain a "type = ..." line.');
			await this.configCreate(remote, parsed.type, parsed.values);
			return;
		}
		const allowed = new Set([
			...def.fields.map((field) => field.key),
			...(def.advancedFields ?? []).map((field) => field.key)
		]);
		const values: Record<string, string> = {};
		for (const [key, value] of Object.entries(config)) {
			if (value === undefined || value === null || value === '') continue;
			// Accept any option the form rendered; the catalog defines them.
			if (!allowed.has(key)) continue;
			values[key] = value;
		}
		// Jottacloud's standard sign-in trades a single-use personal login token
		// (generated in the Jottacloud web UI) for a regular OAuth token. These
		// are config questions rather than backend options, so pass them here.
		if (providerId === 'jottacloud') {
			values.config_type = 'standard';
		}
		await this.configCreate(remote, def.remoteType ?? providerId, values);
	}

	async oauthSetup(remote: string, providerId: ProviderId, config: Record<string, string>): Promise<void> {
		// Kept for reconnect flows: write the pre-token settings only. Actual
		// sign-in is handled by OAuthManager so no browser is opened implicitly.
		await this.createRemote(remote, providerId, config);
	}

	async deleteRemote(remote: string): Promise<void> {
		if (!remote) return;
		try {
			await this.run(['config', 'delete', remote], { timeoutMs: 20_000 });
		} catch {
			/* remote may already be gone */
		}
	}

	async list(root: string): Promise<CloudEntry[]> {
		const result = await this.run(['lsjson', root, '--max-depth', '1'], { timeoutMs: 60_000 });
		if (result.code !== 0) {
			throw new Error(cleanRcloneError(result.stderr) || 'Could not list this remote.');
		}
		return parseLsjson(result.stdout);
	}

	async listRecursive(root: string, limit: number): Promise<CloudEntry[]> {
		const result = await this.run(['lsjson', root, '-R', '--files-only', '--no-mimetype'], {
			timeoutMs: 15 * 60_000,
			maxOutput: 160 * 1024 * 1024
		});
		if (result.code !== 0) {
			throw new Error(cleanRcloneError(result.stderr) || 'Could not list this remote.');
		}
		const entries = parseLsjson(result.stdout);
		return entries.slice(0, limit);
	}

	async stat(remote: string): Promise<CloudEntry | null> {
		const result = await this.run(['lsjson', remote, '--stat'], { timeoutMs: 45_000 });
		if (result.code !== 0) return null;
		try {
			const row = JSON.parse(result.stdout);
			if (!row || typeof row.Path !== 'string') return null;
			return {
				name: String(row.Name ?? row.Path.split('/').pop() ?? ''),
				path: String(row.Path ?? ''),
				size: Number(row.Size ?? 0),
				modified: row.ModTime ? Date.parse(row.ModTime) || 0 : 0,
				isDir: Boolean(row.IsDir),
				ext: row.IsDir ? '' : String(row.Name ?? '').includes('.')
					? String(row.Name).split('.').pop()!.toLowerCase()
					: ''
			};
		} catch {
			return null;
		}
	}

	async test(root: string): Promise<{ ok: boolean; message: string; entries?: number }> {
		const info = await this.detect();
		if (!info.available) return { ok: false, message: 'Cloud engine (rclone) is not installed.' };
		const result = await this.run(['lsjson', root, '--max-depth', '1'], { timeoutMs: 45_000 });
		if (result.code !== 0) {
			return { ok: false, message: cleanRcloneError(result.stderr) || 'Connection failed.' };
		}
		try {
			const entries = JSON.parse(result.stdout || '[]') as unknown[];
			return { ok: true, message: `Connected · ${entries.length} item${entries.length === 1 ? '' : 's'}`, entries: entries.length };
		} catch {
			return { ok: true, message: 'Connected', entries: 0 };
		}
	}

	/**
	 * Ask the backend for its real capacity. Windows otherwise reports the
	 * capacity of the disk that hosts rclone's cache (usually C:), which is why
	 * mounted drives appeared to have the system drive's size.
	 */
	async about(root: string): Promise<{ total?: number; used?: number; free?: number } | null> {
		const result = await this.run(['about', root, '--json'], { timeoutMs: 25_000 });
		if (result.code !== 0) return null;
		try {
			const parsed = JSON.parse(result.stdout || '{}') as {
				total?: number;
				used?: number;
				free?: number;
			};
			const pick = (value: unknown): number | undefined =>
				typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
			let total = pick(parsed.total);
			const used = pick(parsed.used);
			let free = pick(parsed.free);
			// Some backends omit one field. Derive it so Explorer still gets a
			// real capacity instead of the local cache disk's size.
			if (!total && used && free) total = used + free;
			if (!free && total && used) free = Math.max(0, total - used);
			if (!total && !used && !free) return null;
			return { total, used, free };
		} catch {
			return null;
		}
	}

	async mkdir(root: string): Promise<void> {
		const result = await this.run(['mkdir', root], { timeoutMs: 30_000 });
		if (result.code !== 0) throw new Error(cleanRcloneError(result.stderr) || 'Could not create folder.');
	}

	async deletePath(root: string, isDir: boolean): Promise<void> {
		const result = await this.run([isDir ? 'purge' : 'deletefile', root], { timeoutMs: 120_000 });
		if (result.code !== 0) throw new Error(cleanRcloneError(result.stderr) || 'Could not delete.');
	}

	async moveTo(from: string, to: string): Promise<void> {
		const result = await this.run(['moveto', from, to], { timeoutMs: 60_000 });
		if (result.code !== 0) throw new Error(cleanRcloneError(result.stderr) || 'Could not rename.');
	}

	async copyTo(
		from: string,
		to: string,
		onStats: (stats: TransferStats) => void,
		jobId: string,
		options: { extraArgs?: string[] } = {}
	): Promise<{ promise: Promise<void>; cancel: () => void }> {
		const info = await this.detect();
		if (!info.available || !info.path) throw new Error('Cloud engine is not installed.');
		const child = spawn(
			info.path,
			[
				'--config',
				this.configPath,
				'--cache-dir',
				this.cacheDir,
				'copyto',
				from,
				to,
				'--stats',
				'500ms',
				'--stats-one-line',
				'--stats-log-level',
				'INFO',
				// Multi-thread downloads only activate for large remote-to-local
				// files; rclone ignores these for uploads. Lower the cutoff so
				// ordinary media files benefit too.
				'--multi-thread-streams',
				'4',
				'--multi-thread-cutoff',
				'64M',
				...(options.extraArgs ?? []),
				'-v'
			],
			{ windowsHide: true }
		);
		this.children.set(jobId, child);
		let stderr = '';
		let lastEmit = 0;
		const consume = lineReader((line) => {
			const stats = parseStatsLine(line);
			if (!stats) return;
			const now = Date.now();
			if (now - lastEmit > 120) {
				lastEmit = now;
				onStats(stats);
			}
		});
		const handle = (chunk: Buffer) => {
			const text = stripAnsi(chunk.toString('utf8'));
			stderr += text;
			if (stderr.length > 200_000) stderr = stderr.slice(-120_000);
			consume(chunk);
		};
		child.stderr.on('data', handle);
		child.stdout.on('data', handle);

		const promise = new Promise<void>((resolve, reject) => {
			child.on('error', (error) => {
				this.children.delete(jobId);
				reject(error);
			});
			child.on('close', (code) => {
				this.children.delete(jobId);
				if (code === 0) resolve();
				else reject(new Error(cleanRcloneError(stderr) || `Transfer failed (exit ${code})`));
			});
		});
		const cancel = () => {
			if (process.platform === 'win32' && child.pid) {
				runCommand('taskkill', ['/PID', String(child.pid), '/T', '/F'], { timeoutMs: 10_000 }).catch(() => undefined);
			} else {
				child.kill('SIGKILL');
			}
		};
		return { promise, cancel };
	}

	/**
	 * Copy a whole folder. rclone skips files whose size/modtime already match,
	 * so restarting a folder transfer continues where it stopped. `--partial`
	 * keeps incomplete files out of the destination tree.
	 */
	async copyTree(
		from: string,
		to: string,
		onStats: (stats: TransferStats) => void,
		onObject: (name: string) => void,
		jobId: string,
		options: { ignoreExisting?: boolean; dryRun?: boolean; extraArgs?: string[] } = {}
	): Promise<{ promise: Promise<void>; cancel: () => void }> {
		const info = await this.detect();
		if (!info.available || !info.path) throw new Error('Cloud engine is not installed.');
		const args = [
			'--config',
			this.configPath,
			'--cache-dir',
			this.cacheDir,
			'copy',
			from,
			to,
			'--stats',
			'500ms',
			'--stats-one-line',
			'--stats-log-level',
			'INFO',
			'--transfers',
			'8',
			'--checkers',
			'16',
			'--create-empty-src-dirs',
			'--partial',
			'--partial-suffix',
			'.clouddock-part',
			// Recursive listing is one request per directory tree instead of one
			// per folder. Backends without fast-list support fall back to the
			// normal walk automatically.
			'--fast-list',
			...(options.extraArgs ?? []),
			'-v'
		];
		if (options.ignoreExisting) args.push('--ignore-existing');
		if (options.dryRun) args.push('--dry-run');
		const child = spawn(info.path, args, { windowsHide: true });
		this.children.set(jobId, child);
		let combined = '';
		let lastEmit = 0;
		const seen = new Set<string>();
		const consume = lineReader((line) => {
			const stats = parseStatsLine(line);
			if (stats) {
				const now = Date.now();
				if (now - lastEmit > 120) {
					lastEmit = now;
					onStats(stats);
				}
			}
			const object = /^\s*(?:INFO|NOTICE)\s*:\s*(.+?):\s*(?:Copied|Moved|Unchanged|Deleted|Updated)/i.exec(
				line
			);
			if (object && !seen.has(object[1])) {
				seen.add(object[1]);
				onObject(object[1]);
			}
		});
		const handle = (chunk: Buffer) => {
			const text = stripAnsi(chunk.toString('utf8'));
			combined += text;
			if (combined.length > 300_000) combined = combined.slice(-150_000);
			consume(chunk);
		};
		child.stderr.on('data', handle);
		child.stdout.on('data', handle);
		const promise = new Promise<void>((resolve, reject) => {
			child.on('error', (error) => {
				this.children.delete(jobId);
				reject(error);
			});
			child.on('close', (code) => {
				this.children.delete(jobId);
				if (code === 0) resolve();
				else reject(new Error(cleanRcloneError(combined) || `Folder transfer failed (exit ${code})`));
			});
		});
		const cancel = () => {
			if (process.platform === 'win32' && child.pid) {
				runCommand('taskkill', ['/PID', String(child.pid), '/T', '/F'], { timeoutMs: 10_000 }).catch(
					() => undefined
				);
			} else {
				child.kill('SIGKILL');
			}
		};
		return { promise, cancel };
	}

	async startMount(
		root: string,
		letter: string,
		volName: string,
		rcPort: number,
		totalBytes?: number
	): Promise<ChildProcess> {
		const info = await this.detect();
		if (!info.available || !info.path) throw new Error('Cloud engine is not installed.');
		const args = [
			'--config',
			this.configPath,
			'--cache-dir',
			this.cacheDir,
			'mount',
			root,
			letter,
			'--vfs-cache-mode',
			'full',
			'--vfs-cache-max-age',
			'24h',
			// A short directory cache makes Explorer re-list cloud folders
			// constantly, which is what makes This PC feel sluggish with many
			// mounts. Five minutes plus a one-minute provider poll keeps the
			// cache fresh without turning every navigation into network I/O.
			'--dir-cache-time',
			'5m',
			'--poll-interval',
			'1m',
			// Explorer stats files repeatedly. Holding attributes for ten
			// seconds removes most of that chatter while still refreshing on
			// the next folder read.
			'--attr-timeout',
			'10s',
			'--vfs-read-ahead',
			'32M',
			// rclone's default is four upload slots per mount. Eight keeps large
			// Explorer copies moving without opening an unbounded number of
			// provider connections.
			'--transfers',
			'8',
			'--volname',
			volName,
			'--rc',
			'--rc-addr',
			`127.0.0.1:${rcPort}`,
			'--rc-no-auth',
			'--log-level',
			'ERROR',
			'--stats',
			'0'
		];
		if (typeof totalBytes === 'number' && Number.isFinite(totalBytes) && totalBytes > 0) {
			// Report the provider's real capacity instead of the local disk that
			// hosts the VFS cache. rclone parses a bare number as KiB, so the
			// explicit `b` suffix is required or Explorer shows 1024x the quota.
			args.push('--vfs-disk-space-total-size', `${Math.round(totalBytes)}b`);
		}
		const child = spawn(
			info.path,
			args,
			{
				windowsHide: true,
				detached: false,
				env: {
					...process.env,
					RCLONE_CONFIG: this.configPath,
					RCLONE_CACHE_DIR: this.cacheDir,
					TEMP: this.ctx.dirs.temp,
					TMP: this.ctx.dirs.temp
				}
			}
		);
		child.unref();
		return child;
	}

	async unmountRc(rcPort: number, letter: string): Promise<void> {
		try {
			await fetch(`http://127.0.0.1:${rcPort}/mount/unmount`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ mountPoint: letter }),
				signal: AbortSignal.timeout(8000)
			});
		} catch {
			/* rclone falls back to terminating the process */
		}
	}

	async killTree(pid: number): Promise<void> {
		try {
			if (process.platform === 'win32') {
				await runCommand('taskkill', ['/PID', String(pid), '/T', '/F'], { timeoutMs: 15_000 });
			} else {
				process.kill(pid, 'SIGKILL');
			}
		} catch {
			/* already gone */
		}
	}

	cancelTransfer(jobId: string): void {
		const child = this.children.get(jobId);
		if (!child) return;
		if (process.platform === 'win32' && child.pid) {
			runCommand('taskkill', ['/PID', String(child.pid), '/T', '/F'], { timeoutMs: 10_000 }).catch(() => undefined);
		} else {
			child.kill('SIGKILL');
		}
	}

	async waitForMount(letter: string, child: ChildProcess, timeoutMs = 25_000): Promise<void> {
		const start = Date.now();
		while (Date.now() - start < timeoutMs) {
			if (child.exitCode !== null) {
				throw new Error('The mount process exited before the drive appeared. WinFsp may not be installed.');
			}
			try {
				const stat = fs.statSync(`${letter}\\`);
				if (stat.isDirectory()) return;
			} catch {
				/* not ready yet */
			}
			await sleep(500);
		}
		throw new Error('Timed out waiting for the drive letter to appear.');
	}

	async isWinFspInstalled(): Promise<{ installed: boolean; path?: string }> {
		const candidates = [
			path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'WinFsp'),
			path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'WinFsp')
		];
		for (const candidate of candidates) {
			if (fileExists(path.join(candidate, 'bin', 'winfsp-x64.dll')) || fileExists(candidate)) {
				return { installed: true, path: candidate };
			}
		}
		try {
			const result = await runCommand('sc', ['query', 'WinFsp.Launcher'], { timeoutMs: 5000 });
			if (result.code === 0 && /RUNNING|STOPPED/.test(result.stdout)) {
				return { installed: true };
			}
		} catch {
			/* not installed */
		}
		return { installed: false };
	}
}

export function cleanRcloneError(output: string): string {
	const text = stripAnsi(output)
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean)
		.filter((line) => !line.startsWith('NOTICE:'))
		.filter((line) => !line.startsWith('INFO  :'))
		.filter((line) => !line.startsWith('DEBUG :'))
		.filter((line) => !line.startsWith('Transferred:'))
		.slice(-4)
		.join(' ')
		.replace(/\s+/g, ' ');
	return text.slice(0, 500);
}

/** Decode standard or URL-safe base64, with or without padding. */
function decodeBase64(value: string): string | null {
	const clean = value.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
	if (!clean || clean.length < 8) return null;
	const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
	try {
		const text = Buffer.from(padded, 'base64').toString('utf8');
		return text.includes('\uFFFD') ? null : text;
	} catch {
		return null;
	}
}

/**
 * rclone's `authorize` prints a base64 config blob (usually
 * `{"token":"{\"access_token\":...}"}`), while older builds printed the token
 * JSON directly. Accept both, plus a full remote config whose `token` field is
 * an object or a JSON string.
 */
function tokenFromValue(value: unknown): Record<string, unknown> | null {
	if (!value || typeof value !== 'object') return null;
	const record = value as Record<string, unknown>;
	if (typeof record.access_token === 'string' && record.access_token) return record;
	if (record.token !== undefined) {
		if (typeof record.token === 'string') {
			try {
				return tokenFromValue(JSON.parse(record.token));
			} catch {
				return null;
			}
		}
		return tokenFromValue(record.token);
	}
	return null;
}

function tokenFromText(text: string): string | null {
	const trimmed = text.trim();
	if (!trimmed) return null;

	// Current rclone: base64-encoded config JSON.
	const decoded = decodeBase64(trimmed);
	if (decoded) {
		try {
			const token = tokenFromValue(JSON.parse(decoded));
			if (token) return JSON.stringify(token);
		} catch {
			/* not JSON after decoding */
		}
	}

	// Older rclone: raw token JSON.
	const jsonMatch = trimmed.match(/\{[\s\S]*"access_token"[\s\S]*\}/);
	if (jsonMatch) {
		try {
			const token = tokenFromValue(JSON.parse(jsonMatch[0]));
			if (token) return JSON.stringify(token);
		} catch {
			/* not valid JSON */
		}
	}
	return null;
}

export function extractToken(output: string): string | null {
	const clean = stripAnsi(output);
	const marker = /--->\s*([\s\S]*?)\s*<---End paste/i.exec(clean);
	if (marker?.[1]) {
		const token = tokenFromText(marker[1]);
		if (token) return token;
	}

	// The process may be killed before printing "<---End paste". Look at the
	// first non-empty line after the arrow as well.
	const arrow = clean.lastIndexOf('--->');
	if (arrow >= 0) {
		const after = clean
			.slice(arrow + 4)
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter(Boolean);
		for (const line of after.slice(0, 3)) {
			const token = tokenFromText(line);
			if (token) return token;
		}
	}

	// Last resort: scan whitespace-separated chunks for a base64 JSON blob.
	for (const chunk of clean.split(/\s+/)) {
		if (chunk.length < 24) continue;
		const token = tokenFromText(chunk);
		if (token) return token;
	}
	return null;
}

export function parseLsjson(output: string): CloudEntry[] {
	let rows: any[] = [];
	try {
		const parsed = JSON.parse(output || '[]');
		if (Array.isArray(parsed)) rows = parsed;
	} catch {
		return [];
	}
	return rows
		.filter((row) => row && typeof row.Path === 'string')
		.map((row) => {
			const name = String(row.Name ?? row.Path.split('/').pop() ?? '');
			const ext = row.IsDir ? '' : name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
			return {
				name,
				path: String(row.Path ?? '').replace(/\\/g, '/'),
				size: Number(row.Size ?? 0),
				modified: row.ModTime ? Date.parse(row.ModTime) || 0 : 0,
				isDir: Boolean(row.IsDir),
				ext
			};
		});
}

export function parseConfigBlock(block: string): { type: string; values: Record<string, string> } {
	const values: Record<string, string> = {};
	let type = '';
	for (const rawLine of block.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('[') || line.startsWith('#') || line.startsWith(';')) continue;
		const eq = line.indexOf('=');
		if (eq < 0) continue;
		const key = line.slice(0, eq).trim();
		const value = line.slice(eq + 1).trim();
		if (key === 'type') type = value;
		else values[key] = value;
	}
	return { type, values };
}

export function joinRemote(root: string, rel: string): string {
	const base = root.replace(/\/+$/, '');
	const clean = rel.replace(/\\/g, '/').replace(/^\/+/, '');
	if (!clean) return base;
	if (base.endsWith(':')) return `${base}${clean}`;
	return `${base}/${clean}`;
}
