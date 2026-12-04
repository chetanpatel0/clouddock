import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { shell } from 'electron';
import type { Ctx } from './context';
import { emitMountActivity, emitMounts, emitToast } from './context';
import type { Rclone } from './rclone';
import type {
	Mount,
	MountActivity,
	MountActivityFile,
	MountAllResult,
	MountInput,
	Source,
	UnmountAllResult
} from '../shared/types';
import { providerName } from '../shared/providers';
import { ensureDir, fileExists, runCommand, runPowerShell, shortId, sleep } from './util';

/** Explorer-visible name: real provider and source, never a generic brand. */
function defaultMountLabel(source: Source | undefined, target: string): string {
	if (source) {
		const provider = source.kind === 'cloud' ? providerName(source.provider) : 'Local folder';
		return `${provider} · ${source.name}`;
	}
	return path.basename(target.replace(/[\\/]+$/, '')) || 'Network drive';
}

function cleanMountLabel(value: string): string {
	const cleaned = value
		// Windows volume labels cannot contain path separators or shell
		// wildcards, and control characters make Explorer fall back to the
		// drive letter. Replace the pretty separator with a plain hyphen so
		// the label is safe on every Windows build.
		.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ')
		.replace(/[·•]/g, '-')
		.replace(/\s+/g, ' ')
		.replace(/^[\s.]+|[\s.]+$/g, '')
		.trim();
	// Slice by code point so a surrogate pair is never cut in half.
	return Array.from(cleaned).slice(0, 32).join('').replace(/[\s.]+$/g, '');
}

function letterExists(letter: string): boolean {
	try {
		return fs.statSync(`${letter}\\`).isDirectory();
	} catch {
		return false;
	}
}

/**
 * Explorer caches the volume label of a drive letter. WinFsp creates the
 * volume, but an already-open This PC window does not always re-read the new
 * label, which is why a drive can appear without its provider name until the
 * user presses F5. Broadcast the two shell notifications Explorer listens to;
 * failures are harmless and never block the mount.
 */
function notifyExplorerDrive(letter: string): void {
	if (process.platform !== 'win32') return;
	const root = `${letter.replace(/:.*$/, '')}:\\`.replace(/'/g, "''");
	const script = [
		`Add-Type -Namespace CloudDockShell -Name Native -MemberDefinition '[DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern void SHChangeNotify(int eventId, uint flags, string item1, System.IntPtr item2);'`,
		// SHCNE_DRIVEADD tells This PC a new letter exists; SHCNE_UPDATEDIR
		// makes it re-read the root item so the volume label is not left blank.
		`[CloudDockShell.Native]::SHChangeNotify(0x00000100, 0x0005, '${root}', [System.IntPtr]::Zero)`,
		`[CloudDockShell.Native]::SHChangeNotify(0x00001000, 0x0005, '${root}', [System.IntPtr]::Zero)`
	].join('; ');
	void runPowerShell(script, 6000).catch(() => undefined);
}

export async function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.on('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address() as AddressInfo;
			const port = address.port;
			server.close(() => resolve(port));
		});
	});
}

function pidAlive(pid?: number): boolean {
	if (!pid) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

interface RcTransfer {
	name?: string;
	size?: number;
	bytes?: number;
	percentage?: number;
	speed?: number;
	eta?: number;
}

interface RcStats {
	bytes?: number;
	speed?: number;
	eta?: number;
	errors?: number;
	transferring?: RcTransfer[];
}

interface RcQueueItem {
	name?: string;
	size?: number;
	uploading?: boolean;
	expiry?: number;
	tries?: number;
}

interface RcQueue {
	queue?: RcQueueItem[];
}

interface RcVfsStats {
	diskCache?: {
		bytesUsed?: number;
		files?: number;
		uploadsInProgress?: number;
		uploadsQueued?: number;
		outOfSpace?: boolean;
	};
}

interface ActivityBurst {
	startedAt: number;
	baselineBytes: number;
	lastBytes: number;
	lastAt: number;
	lastCacheBytes: number;
	lastCacheAt: number;
	writeSpeed: number;
}

/**
 * Activity is sampled a little slower than before and idle mounts are polled
 * in two staggered groups. With ten drives this cuts the number of local RC
 * requests from ~50 per second to ~10 per second while an active copy still
 * updates every 1.5 s.
 */
const ACTIVITY_INTERVAL_MS = 1500;
const ACTIVITY_TIMEOUT_MS = 1000;
const ACTIVITY_TAIL_MS = 6500;
const ACTIVITY_IDLE_GROUPS = 2;

function cleanName(value: string): string {
	const parts = value.replace(/\\/g, '/').split('/').filter(Boolean);
	return parts[parts.length - 1] || value;
}

export class MountService {
	private pendingLetters = new Set<string>();
	private pendingSources = new Set<string>();
	private activityTimer: NodeJS.Timeout | null = null;
	private activityBusy = false;
	private activityTick = 0;
	private activity = new Map<string, MountActivity>();
	private bursts = new Map<string, ActivityBurst>();

	constructor(private ctx: Ctx, private rclone: Rclone) {}

	get mounts(): Mount[] {
		return this.ctx.store.data.mounts;
	}

	async reconcile(): Promise<void> {
		const keep: Mount[] = [];
		let changed = false;
		for (const mount of this.ctx.store.data.mounts) {
			if (!letterExists(mount.letter)) {
				if (mount.pid) await this.rclone.killTree(mount.pid);
				changed = true;
				this.ctx.log(`Removed stale mount ${mount.letter} (${mount.sourceName})`);
				continue;
			}
			if (mount.type === 'rclone' && mount.pid && !pidAlive(mount.pid)) {
				mount.status = 'error';
				mount.error = 'The mount process is no longer running. Unmount and mount again.';
				changed = true;
			}
			keep.push(mount);
		}
		if (changed) {
			this.ctx.store.data.mounts = keep;
			this.ctx.store.save();
			emitMounts(this.ctx, this.mounts);
		}
		this.ensureActivityMonitor();
	}

	private usedLetters(): Set<string> {
		const used = new Set<string>();
		for (let code = 65; code <= 90; code += 1) {
			const letter = `${String.fromCharCode(code)}:`;
			if (letterExists(letter)) used.add(letter);
		}
		for (const mount of this.mounts) used.add(mount.letter.toUpperCase());
		for (const letter of this.pendingLetters) used.add(letter);
		return used;
	}

	freeLetter(preferred?: string): string {
		if (preferred) {
			const normalized = preferred.toUpperCase().replace('\\', '').slice(0, 2);
			if (!/^[A-Z]:$/.test(normalized)) throw new Error('Use a drive letter such as X:.');
			if (this.usedLetters().has(normalized)) throw new Error(`Drive ${normalized} is already in use.`);
			return normalized;
		}
		const used = this.usedLetters();
		for (let code = 90; code >= 68; code -= 1) {
			const letter = `${String.fromCharCode(code)}:`;
			if (!used.has(letter)) return letter;
		}
		throw new Error('No free drive letters are available.');
	}

	async mount(input: MountInput): Promise<Mount> {
		const source = input.sourceId
			? this.ctx.store.data.sources.find((item) => item.id === input.sourceId)
			: undefined;
		if (input.sourceId && !source) throw new Error('Source not found.');
		const type = input.type ?? (source?.kind === 'cloud' ? 'rclone' : 'subst');
		if (input.sourceId) {
			if (this.pendingSources.has(input.sourceId)) {
				throw new Error('This location is already being mounted.');
			}
			const existing = this.mounts.find(
				(mount) => mount.sourceId === input.sourceId && mount.status !== 'error'
			);
			if (existing) {
				throw new Error(
					`This location is already mounted on ${existing.letter}. Unmount it before mounting it again.`
				);
			}
			// A failed mount is not active. Drop its stale record so the source
			// can be mounted again without leaving a phantom row behind.
			const stale = this.mounts.filter(
				(mount) => mount.sourceId === input.sourceId && mount.status === 'error'
			);
			if (stale.length > 0) {
				this.ctx.store.data.mounts = this.ctx.store.data.mounts.filter(
					(mount) => !stale.includes(mount)
				);
				for (const mount of stale) this.clearActivity(mount.id);
				this.ctx.store.save();
				emitMounts(this.ctx, this.mounts);
			}
			this.pendingSources.add(input.sourceId);
		}
		let letter = '';
		try {
			letter = this.freeLetter(input.letter);
			this.pendingLetters.add(letter);

			let target = input.target ?? '';
			let sourceName = source?.name ?? 'Manual mount';
			if (type === 'rclone') {
				if (!source || source.kind !== 'cloud') throw new Error('Cloud mounts need a cloud source.');
				target = source.root;
			} else if (type === 'subst') {
				target = target || source?.root || '';
				if (!target) throw new Error('Choose a local folder to mount.');
				const stat = await fsp.stat(target).catch(() => null);
				if (!stat?.isDirectory()) throw new Error('The folder to mount does not exist.');
				if (source) sourceName = source.name;
			} else if (type === 'netuse') {
				if (!target) throw new Error('Enter a network share such as \\\\server\\share.');
			}

			const mount: Mount = {
				id: shortId('mnt_'),
				sourceId: source?.id,
				sourceName,
				label: cleanMountLabel(input.label?.trim() || defaultMountLabel(source, target)),
				type,
				letter,
				target,
				createdAt: Date.now(),
				status: 'mounting',
				rcPort: type === 'rclone' ? await freePort() : undefined
			};
			this.ctx.store.data.mounts.push(mount);
			this.ctx.store.save();
			emitMounts(this.ctx, this.mounts);

			try {
				if (type === 'subst') {
					await this.mountSubst(mount);
				} else if (type === 'netuse') {
					await this.mountNetUse(mount, input.username, input.password);
				} else {
					await this.mountRclone(mount, source!);
				}
				mount.status = 'mounted';
				this.ctx.store.save();
				emitMounts(this.ctx, this.mounts);
				this.ensureActivityMonitor();
				emitToast(this.ctx, 'success', `${mount.letter} mounted · ${mount.sourceName}`);
				return mount;
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				mount.status = 'error';
				mount.error = message;
				this.ctx.store.data.mounts = this.ctx.store.data.mounts.filter(
					(item) => item.id !== mount.id
				);
				this.ctx.store.save();
				emitMounts(this.ctx, this.mounts);
				if (mount.pid) await this.rclone.killTree(mount.pid);
				throw new Error(message);
			}
		} finally {
			if (letter) this.pendingLetters.delete(letter);
			if (input.sourceId) this.pendingSources.delete(input.sourceId);
		}
	}

	/**
	 * Mount every visible cloud source that is not mounted yet.
	 * Hidden locations and local folders are skipped, and a selected list can
	 * restrict the operation to the checkboxes in the Locations window.
	 */
	async mountAll(sourceIds?: string[]): Promise<MountAllResult> {
		const selected =
			Array.isArray(sourceIds) && sourceIds.length > 0 ? new Set(sourceIds) : null;
		const result: MountAllResult = { mounted: [], failed: [], skipped: 0 };
		const clouds = this.ctx.store.data.sources.filter((source) => source.kind === 'cloud');
		const already = new Set(
			this.mounts
				.filter((mount) => mount.status !== 'error')
				.map((mount) => mount.sourceId)
				.filter((id): id is string => Boolean(id))
		);
		for (const source of clouds) {
			if (selected && !selected.has(source.id)) continue;
			if (source.hidden) {
				result.skipped += 1;
				continue;
			}
			if (already.has(source.id)) {
				result.skipped += 1;
				continue;
			}
			try {
				const mount = await this.mount({ sourceId: source.id, type: 'rclone' });
				result.mounted.push(mount);
				already.add(source.id);
			} catch (error) {
				result.failed.push({
					sourceId: source.id,
					name: source.name,
					error: error instanceof Error ? error.message : String(error)
				});
			}
		}
		if (selected) {
			for (const id of selected) {
				if (!clouds.some((source) => source.id === id)) result.skipped += 1;
			}
		}
		if (result.mounted.length > 0) {
			emitToast(
				this.ctx,
				'success',
				`${result.mounted.length} cloud${result.mounted.length === 1 ? '' : 's'} mounted${
					result.failed.length ? `, ${result.failed.length} failed` : ''
				}.`
			);
		} else if (result.failed.length > 0) {
			emitToast(this.ctx, 'error', `Could not mount ${result.failed.length} cloud location(s).`);
		} else {
			emitToast(this.ctx, 'info', 'Every visible cloud location is already mounted.');
		}
		return result;
	}

	/** Ask a running rclone mount to forget its directory cache. */
	async refresh(sourceId: string): Promise<void> {
		const targets = this.mounts.filter(
			(mount) => mount.sourceId === sourceId && mount.type === 'rclone' && mount.rcPort
		);
		await Promise.allSettled(
			targets.map((mount) =>
				fetch(`http://127.0.0.1:${mount.rcPort}/vfs/refresh`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ dir: '', recursive: false }),
					signal: AbortSignal.timeout(6000)
				}).catch(() => undefined)
			)
		);
	}

	/**
	 * Rename a mount. rclone mounts get a fresh Explorer volume label by
	 * remounting on the same letter; other mount types keep the new display
	 * name (Windows owns the volume label for subst/net use).
	 */
	async update(id: string, patch: { label?: string }): Promise<Mount> {
		const mount = this.mounts.find((item) => item.id === id);
		if (!mount) throw new Error('Mount not found.');
		const label = cleanMountLabel(patch.label ?? '');
		if (!label) throw new Error('Enter a name for the drive.');
		if (mount.type === 'rclone' && mount.status === 'mounted' && mount.sourceId) {
			const sourceId = mount.sourceId;
			const letter = mount.letter;
			await this.unmount(id);
			return this.mount({ sourceId, type: 'rclone', letter, label });
		}
		mount.label = label;
		this.ctx.store.save();
		emitMounts(this.ctx, this.mounts);
		return mount;
	}

	private async mountSubst(mount: Mount): Promise<void> {
		const result = await runCommand('subst', [mount.letter, mount.target], { timeoutMs: 20_000 });
		if (result.code !== 0) {
			throw new Error(result.stderr.trim() || 'subst could not create the drive.');
		}
		await sleep(150);
		if (!letterExists(mount.letter)) throw new Error('The drive letter did not appear.');
	}

	private async mountNetUse(mount: Mount, username?: string, password?: string): Promise<void> {
		const args = ['use', mount.letter, mount.target, '/persistent:no'];
		if (password) args.push(password);
		if (username) args.push(`/user:${username}`);
		const result = await runCommand('net', args, { timeoutMs: 60_000 });
		if (result.code !== 0) {
			throw new Error(result.stderr.trim() || result.stdout.trim() || 'Windows could not map the network drive.');
		}
		for (let i = 0; i < 20; i += 1) {
			if (letterExists(mount.letter)) return;
			await sleep(300);
		}
		throw new Error('The network drive was mapped but the letter did not appear.');
	}

	private async mountRclone(mount: Mount, source: Source): Promise<void> {
		const winfsp = await this.rclone.isWinFspInstalled();
		if (!winfsp.installed) {
			throw new Error(
				'WinFsp is required to mount cloud drives. Open Mounts → Install WinFsp, finish the installer, then retry.'
			);
		}
		// Capture the provider's real capacity before mounting so Explorer shows
		// the cloud size instead of the size of the local cache disk.
		const quota = await this.rclone.about(source.root).catch(() => null);
		if (quota) {
			mount.quotaTotal = quota.total;
			mount.quotaUsed = quota.used;
			mount.quotaFree = quota.free;
			mount.quotaAt = Date.now();
			this.ctx.store.save();
		}
		const child = await this.rclone.startMount(
			source.root,
			mount.letter,
			cleanMountLabel(mount.label || defaultMountLabel(source, mount.target)),
			mount.rcPort!,
			mount.quotaTotal
		);
		mount.pid = child.pid;
		this.ctx.store.save();
		try {
			await this.rclone.waitForMount(mount.letter, child, 30_000);
			// Make an already-open Explorer window pick up the provider label.
			notifyExplorerDrive(mount.letter);
		} catch (error) {
			throw new Error(
				`${error instanceof Error ? error.message : String(error)}. Make sure WinFsp is installed and the remote is reachable.`
			);
		}
	}

	async unmount(id: string): Promise<void> {
		const mount = this.mounts.find((item) => item.id === id);
		if (!mount) return;
		this.ctx.log(`Unmounting ${mount.letter} (${mount.type})`);
		if (mount.type === 'subst') {
			const result = await runCommand('subst', [mount.letter, '/D'], { timeoutMs: 20_000 });
			if (result.code !== 0 && letterExists(mount.letter)) {
				throw new Error(result.stderr.trim() || `Could not remove ${mount.letter}.`);
			}
		} else if (mount.type === 'netuse') {
			const result = await runCommand('net', ['use', mount.letter, '/delete', '/y'], { timeoutMs: 30_000 });
			if (result.code !== 0 && letterExists(mount.letter)) {
				throw new Error(result.stderr.trim() || `Could not disconnect ${mount.letter}.`);
			}
		} else {
			if (mount.rcPort) await this.rclone.unmountRc(mount.rcPort, mount.letter);
			for (let i = 0; i < 12; i += 1) {
				if (!letterExists(mount.letter)) break;
				await sleep(400);
			}
			if (mount.pid) await this.rclone.killTree(mount.pid);
			for (let i = 0; i < 8; i += 1) {
				if (!letterExists(mount.letter)) break;
				await sleep(400);
			}
		}
		this.ctx.store.data.mounts = this.ctx.store.data.mounts.filter((item) => item.id !== id);
		this.ctx.store.save();
		this.clearActivity(mount.id);
		emitMounts(this.ctx, this.mounts);
		emitToast(this.ctx, 'success', `${mount.letter} unmounted`);
	}

	/**
	 * Detach every drive immediately. The records and activity disappear in
	 * the same tick so the Locations page and tray update instantly; the
	 * actual process cleanup runs in the background with hard timeouts.
	 */
	async unmountAll(): Promise<UnmountAllResult> {
		const targets = [...this.mounts];
		if (targets.length === 0) return { unmounted: 0 };
		this.ctx.log(
			`Force-unmounting ${targets.length} drive(s): ${targets.map((mount) => mount.letter).join(', ')}`
		);
		this.ctx.store.data.mounts = [];
		this.ctx.store.save();
		for (const mount of targets) this.clearActivity(mount.id);
		emitMounts(this.ctx, this.mounts);
		void Promise.allSettled(targets.map((mount) => this.forceDetach(mount))).then(() => {
			this.ensureActivityMonitor();
		});
		emitToast(
			this.ctx,
			'success',
			`${targets.length} drive${targets.length === 1 ? '' : 's'} unmounted`
		);
		return { unmounted: targets.length };
	}

	/**
	 * Detach every mount that belongs to one source and return immediately.
	 * Process termination runs in the background with hard timeouts so a
	 * provider that stops responding can never block removing a location.
	 */
	async removeSource(sourceId: string): Promise<void> {
		const targets = this.mounts.filter((mount) => mount.sourceId === sourceId);
		if (targets.length === 0) return;
		this.ctx.log(
			`Force-removing ${targets.length} mount(s) for source ${sourceId}: ${targets
				.map((mount) => mount.letter)
				.join(', ')}`
		);
		this.ctx.store.data.mounts = this.ctx.store.data.mounts.filter(
			(mount) => mount.sourceId !== sourceId
		);
		this.ctx.store.save();
		for (const mount of targets) this.clearActivity(mount.id);
		emitMounts(this.ctx, this.mounts);
		// Kill only this source's processes, never another provider's mounts.
		void Promise.allSettled(targets.map((mount) => this.forceDetach(mount))).then(() => {
			this.ensureActivityMonitor();
		});
	}

	private async forceDetach(mount: Mount): Promise<void> {
		try {
			if (mount.type === 'subst') {
				await runCommand('subst', [mount.letter, '/D'], { timeoutMs: 6000 });
			} else if (mount.type === 'netuse') {
				await runCommand('net', ['use', mount.letter, '/delete', '/y'], { timeoutMs: 8000 });
			} else {
				if (mount.rcPort) await this.rclone.unmountRc(mount.rcPort, mount.letter);
				if (mount.pid) await this.rclone.killTree(mount.pid);
			}
		} catch (error) {
			this.ctx.log(`Could not detach ${mount.letter} while removing its source`, error);
		}
	}

	/** Current live activity for the dock. */
	activitySnapshot(): MountActivity[] {
		return [...this.activity.values()].sort((a, b) => a.letter.localeCompare(b.letter));
	}

	private clearActivity(mountId: string): void {
		if (!this.activity.delete(mountId)) return;
		this.bursts.delete(mountId);
		emitMountActivity(this.ctx, this.activitySnapshot());
	}

	/** Poll each rclone mount's own RC endpoint; no extra process is started. */
	private ensureActivityMonitor(): void {
		const hasRclone = this.mounts.some((mount) => mount.type === 'rclone' && mount.status === 'mounted');
		if (!hasRclone) {
			if (this.activityTimer) {
				clearInterval(this.activityTimer);
				this.activityTimer = null;
			}
			if (this.activity.size > 0) {
				this.activity.clear();
				this.bursts.clear();
				emitMountActivity(this.ctx, []);
			}
			return;
		}
		if (this.activityTimer) return;
		this.activityTimer = setInterval(() => void this.pollActivity(), ACTIVITY_INTERVAL_MS);
		void this.pollActivity();
	}

	private async rcPost<T>(port: number, endpoint: string): Promise<T | null> {
		try {
			const response = await fetch(`http://127.0.0.1:${port}/${endpoint}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: '{}',
				signal: AbortSignal.timeout(ACTIVITY_TIMEOUT_MS)
			});
			if (!response.ok) return null;
			return (await response.json()) as T;
		} catch {
			return null;
		}
	}

	private async pollActivity(): Promise<void> {
		if (this.activityBusy) return;
		this.activityBusy = true;
		try {
			const mounts = this.mounts.filter(
				(mount) => mount.type === 'rclone' && mount.status === 'mounted' && mount.rcPort
			);
			if (mounts.length === 0) {
				this.ensureActivityMonitor();
				return;
			}
			const now = Date.now();
			this.activityTick += 1;
			// Active mounts (and their short finishing tail) are sampled every
			// tick. Idle mounts are split into two groups so each drive is
			// checked every ~3 s without hammering every RC endpoint at once.
			const groupCount = mounts.length <= 2 ? 1 : ACTIVITY_IDLE_GROUPS;
			const due = mounts.filter(
				(mount, index) =>
					this.activity.has(mount.id) || index % groupCount === this.activityTick % groupCount
			);
			// Poll every due mount in parallel and ask for the local VFS cache
			// state too. `core/stats` only reports remote transfers, so a file
			// Explorer is still writing into the cache would otherwise look idle.
			const samples = await Promise.all(
				due.map(async (mount) => {
					const port = mount.rcPort!;
					const [stats, queue, vfs] = await Promise.all([
						this.rcPost<RcStats>(port, 'core/stats'),
						this.rcPost<RcQueue>(port, 'vfs/queue'),
						this.rcPost<RcVfsStats>(port, 'vfs/stats')
					]);
					return { mount, stats, queue, vfs };
				})
			);

			let changed = false;
			for (const { mount, stats, queue, vfs } of samples) {
				if (!stats && !queue && !vfs) continue;
				const totalBytes = Math.max(0, Number(stats?.bytes) || 0);
				const cacheBytes = Math.max(0, Number(vfs?.diskCache?.bytesUsed) || 0);

				const files: MountActivityFile[] = (stats?.transferring ?? [])
					.filter((item) => item && typeof item.name === 'string')
					.map((item) => {
						const size = Math.max(0, Number(item.size) || 0);
						const bytes = Math.max(0, Math.min(size || Number.MAX_SAFE_INTEGER, Number(item.bytes) || 0));
						const percent =
							typeof item.percentage === 'number' && Number.isFinite(item.percentage)
								? Math.max(0, Math.min(100, item.percentage))
								: size > 0
									? Math.max(0, Math.min(100, (bytes / size) * 100))
									: 0;
						return {
							name: cleanName(String(item.name)),
							size,
							bytes,
							percent,
							speed: Math.max(0, Number(item.speed) || 0),
							eta: Math.max(0, Number(item.eta) || 0),
							state: 'uploading' as const
						};
					});

				const queueItems = (queue?.queue ?? []).filter(
					(item) => item && typeof item.name === 'string'
				);
				const queued = queueItems.filter((item) => !item.uploading);
				const uploadingQueued = queueItems.filter((item) => item.uploading);
				const queuedBytes = queued.reduce((sum, item) => sum + Math.max(0, Number(item.size) || 0), 0);
				const uploadingFiles = Math.max(
					files.length,
					uploadingQueued.length,
					Math.max(0, Number(vfs?.diskCache?.uploadsInProgress) || 0)
				);
				// Files rclone has queued but is not sending yet are real work.
				// Show them after the active transfers so the list explains why
				// the dock is still open after Explorer's copy dialog closes.
				const known = new Set(
					(stats?.transferring ?? [])
						.filter((item) => item && typeof item.name === 'string')
						.map((item) => String(item.name).replace(/\\/g, '/').toLowerCase())
				);
				for (const item of queueItems.slice(0, 40)) {
					const key = String(item.name).replace(/\\/g, '/').toLowerCase();
					if (known.has(key)) continue;
					known.add(key);
					files.push({
						name: cleanName(String(item.name)),
						size: Math.max(0, Number(item.size) || 0),
						bytes: 0,
						percent: 0,
						speed: 0,
						eta: 0,
						state: item.uploading ? 'uploading' : 'queued'
					});
				}

				let burst = this.bursts.get(mount.id);
				if (!burst) {
					burst = {
						startedAt: now,
						baselineBytes: totalBytes,
						lastBytes: totalBytes,
						lastAt: now,
						lastCacheBytes: cacheBytes,
						lastCacheAt: now,
						writeSpeed: 0
					};
					this.bursts.set(mount.id, burst);
				}

				const bytesDelta = Math.max(0, totalBytes - burst.lastBytes);
				if (bytesDelta > 0) burst.lastBytes = totalBytes;
				const cacheDelta = Math.max(0, cacheBytes - burst.lastCacheBytes);
				const cacheElapsed = Math.max(1, now - burst.lastCacheAt);
				if (cacheDelta > 0) {
					const instant = (cacheDelta * 1000) / cacheElapsed;
					burst.writeSpeed = burst.writeSpeed > 0 ? burst.writeSpeed * 0.55 + instant * 0.45 : instant;
					burst.lastCacheAt = now;
				} else if (now - burst.lastCacheAt > 2500) {
					burst.writeSpeed = 0;
				}
				burst.lastCacheBytes = cacheBytes;

				const cacheGrowing = cacheDelta > 0 && now - burst.lastCacheAt < 3000;
				const recentlyMoved = (bytesDelta > 0 || cacheGrowing) && now - burst.lastAt < 3500;
				const active =
					uploadingFiles > 0 ||
					files.length > 0 ||
					queueItems.length > 0 ||
					cacheGrowing ||
					recentlyMoved;
				if (active) burst.lastAt = now;

				let phase: MountActivity['phase'] = 'finishing';
				if (uploadingFiles > 0) phase = 'uploading';
				else if (queueItems.length > 0) phase = 'queued';
				else if (cacheGrowing) phase = 'writing';

				const fileSize = files.reduce((sum, file) => sum + file.size, 0);
				const fileDone = files.reduce((sum, file) => sum + file.bytes, 0);
				const percent =
					files.length === 0
						? active
							? 0
							: 100
						: fileSize > 0
							? Math.max(0, Math.min(100, (fileDone / fileSize) * 100))
							: Math.max(0, Math.min(...files.map((file) => file.percent)));
				const uploadSpeed = Math.max(
					0,
					Number(stats?.speed) || files.reduce((sum, file) => sum + (file.state === 'uploading' ? file.speed : 0), 0)
				);
				const speed = phase === 'uploading' ? uploadSpeed : phase === 'writing' ? burst.writeSpeed : 0;
				const remaining = Math.max(0, fileSize - fileDone);
				const eta =
					phase === 'uploading'
						? files.length === 1 && files[0].eta > 0
							? files[0].eta
							: uploadSpeed > 0 && remaining > 0
								? Math.round(remaining / uploadSpeed)
								: Math.max(0, Number(stats?.eta) || 0)
						: 0;
				const moved = Math.max(0, totalBytes - burst.baselineBytes);
				const previous = this.activity.get(mount.id);
				const entry: MountActivity = {
					mountId: mount.id,
					sourceId: mount.sourceId,
					sourceName: mount.sourceName,
					label: mount.label,
					letter: mount.letter,
					target: mount.target,
					active,
					files,
					bytes: active ? moved : previous?.bytes ?? moved,
					speed: active ? speed : 0,
					eta: active ? eta : 0,
					percent,
					errors: Math.max(0, Number(stats?.errors) || 0),
					startedAt: burst.startedAt,
					updatedAt: now,
					phase,
					queuedFiles: queued.length,
					queuedBytes,
					uploadingFiles,
					cacheBytes
				};
				if (!active && now - burst.lastAt > ACTIVITY_TAIL_MS) {
					if (this.activity.delete(mount.id)) changed = true;
					this.bursts.delete(mount.id);
					continue;
				}
				if (JSON.stringify(previous) !== JSON.stringify(entry)) {
					this.activity.set(mount.id, entry);
					changed = true;
				}
			}
			if (changed) emitMountActivity(this.ctx, this.activitySnapshot());
			if (this.activity.size === 0) this.ensureActivityMonitor();
		} finally {
			this.activityBusy = false;
		}
	}

	async open(letter: string): Promise<void> {
		await shell.openPath(`${letter.toUpperCase()}\\`);
	}

	async eject(letter: string): Promise<void> {
		const mount = this.mounts.find((item) => item.letter.toUpperCase() === letter.toUpperCase());
		if (mount) await this.unmount(mount.id);
	}

	async shutdown(): Promise<void> {
		if (this.activityTimer) {
			clearInterval(this.activityTimer);
			this.activityTimer = null;
		}
		this.activity.clear();
		this.bursts.clear();
		const mounts = [...this.mounts];
		await Promise.allSettled(
			mounts.map(async (mount) => {
				try {
					if (mount.type === 'subst') {
						await runCommand('subst', [mount.letter, '/D'], { timeoutMs: 8000 });
					} else if (mount.type === 'netuse') {
						await runCommand('net', ['use', mount.letter, '/delete', '/y'], { timeoutMs: 10000 });
					} else {
						if (mount.rcPort) await this.rclone.unmountRc(mount.rcPort, mount.letter);
						if (mount.pid) await this.rclone.killTree(mount.pid);
					}
				} catch {
					/* best effort on exit */
				}
			})
		);
		this.ctx.store.data.mounts = [];
		this.ctx.store.save();
	}

	private winfspMsiPath(): string {
		return path.join(this.ctx.dirs.bin, 'winfsp.msi');
	}

	private winfspVersionPath(): string {
		return path.join(this.ctx.dirs.bin, 'winfsp.version');
	}

	async winfspStatus(): Promise<{ installed: boolean; path?: string; bundled: boolean; version?: string }> {
		const installed = await this.rclone.isWinFspInstalled();
		let version = '';
		try {
			version = (await fsp.readFile(this.winfspVersionPath(), 'utf8')).trim();
		} catch {
			/* not cached */
		}
		return {
			installed: installed.installed,
			path: installed.path,
			bundled: fileExists(this.winfspMsiPath()),
			version: version || undefined
		};
	}

	/**
	 * Download the official WinFsp MSI into CloudDockData/bin once, then run it
	 * silently. The user never has to visit a download page or install a
	 * standalone package — Windows asks for elevation only if it is needed.
	 */
	async installWinFsp(): Promise<void> {
		const current = await this.rclone.isWinFspInstalled();
		if (current.installed) {
			emitToast(this.ctx, 'success', 'WinFsp is already installed.');
			return;
		}
		const msi = this.winfspMsiPath();
		if (!fileExists(msi)) {
			emitToast(this.ctx, 'info', 'Downloading WinFsp into CloudDockData…');
			await this.downloadWinFsp(msi);
		}
		emitToast(this.ctx, 'info', 'Installing WinFsp. Approve the Windows prompt if it appears…');
		const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';
		const msiexec = path.join(systemRoot, 'System32', 'msiexec.exe');
		const quiet = await runCommand(msiexec, ['/i', msi, '/qn', '/norestart'], {
			timeoutMs: 8 * 60_000
		}).catch((error) => ({ code: -1, stdout: '', stderr: String(error) }));
		let code = quiet.code;
		if (code !== 0 && code !== 3010) {
			// Elevate through PowerShell. This is the only path that shows UAC.
			// Build the argument string separately so PowerShell never has to
			// parse nested single/double quotes (the old version produced
			// "The string is missing the terminator").
			const escapedMsi = msi.replace(/'/g, "''");
			const escapedExe = msiexec.replace(/'/g, "''");
			const script = [
				`$msi = '${escapedMsi}'`,
				`$exe = '${escapedExe}'`,
				`$arguments = '/i "' + $msi + '" /qn /norestart'`,
				`$p = Start-Process -FilePath $exe -ArgumentList $arguments -Verb RunAs -PassThru -Wait`,
				`exit $p.ExitCode`
			].join('; ');
			const elevated = await runCommand(
				path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
				['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
				{ timeoutMs: 10 * 60_000 }
			).catch((error) => ({ code: -1, stdout: '', stderr: String(error) }));
			code = elevated.code;
			if (code !== 0 && code !== 3010) {
				throw new Error(
					`WinFsp installation did not finish (code ${code}). ${
						elevated.stderr.trim() || quiet.stderr.trim() || 'Approve the UAC prompt and try again.'
					}`
				);
			}
		}
		const installed = await this.rclone.isWinFspInstalled();
		if (!installed.installed) {
			throw new Error(
				'WinFsp was installed but the driver is not visible yet. Restart Windows once, then mount the drive again.'
			);
		}
		emitToast(this.ctx, 'success', 'WinFsp installed. Cloud drives can be mounted now.');
	}

	private async downloadWinFsp(target: string): Promise<void> {
		ensureDir(path.dirname(target));
		let url = '';
		let version = '';
		try {
			const response = await fetch('https://api.github.com/repos/winfsp/winfsp/releases/latest', {
				headers: { 'User-Agent': 'CloudDock', Accept: 'application/vnd.github+json' }
			});
			if (response.ok) {
				const release = (await response.json()) as {
					tag_name?: string;
					assets?: { name: string; browser_download_url: string }[];
				};
				const asset = release.assets?.find((item) => item.name.toLowerCase().endsWith('.msi'));
				if (asset) {
					url = asset.browser_download_url;
					version = String(release.tag_name ?? '').replace(/^v/i, '');
				}
			}
		} catch {
			/* fall back to the official page */
		}
		if (!url) {
			try {
				const page = await fetch('https://winfsp.dev/rel/', { redirect: 'follow' });
				const html = await page.text();
				const match = /href="([^"]+\.msi)"/i.exec(html);
				if (match) url = new URL(match[1], 'https://winfsp.dev/rel/').toString();
			} catch {
				/* handled below */
			}
		}
		if (!url) throw new Error('Could not find the official WinFsp installer. Check your connection and try again.');
		const download = await fetch(url, { redirect: 'follow' });
		if (!download.ok) throw new Error(`WinFsp download failed (HTTP ${download.status}).`);
		const buffer = Buffer.from(await download.arrayBuffer());
		await fsp.writeFile(target, buffer);
		await fsp.writeFile(this.winfspVersionPath(), version || 'latest', 'utf8');
	}
}
