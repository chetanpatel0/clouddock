import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Ctx } from './context';
import { emitNotification, emitToast, emitTransfer } from './context';
import type { Rclone, TransferStats } from './rclone';
import { joinRemote } from './rclone';
import type { EncryptionService } from './encryption';
import { vaultName } from './encryption';
import type { Source, TransferJob, TransferSummary } from '../shared/types';
import { shortId } from './util';

type UploadTransferOptions = {
	encrypt?: boolean;
	encryptHere?: boolean;
};

type TransferItemOptions = UploadTransferOptions & {
	isDir?: boolean;
	conflict?: 'rename' | 'overwrite';
};

type NotifyKind = 'start' | 'progress' | 'done' | 'error';

interface ActiveTransfer {
	job: TransferJob;
	cancel?: () => void;
	resume?: () => void | Promise<void>;
}

interface FolderStats {
	files: number;
	bytes: number;
}

const ARCHIVE_METADATA = [
	'title',
	'source',
	'description',
	'subject',
	'collection',
	'creator',
	'date',
	'language',
	'licenseurl',
	'mediatype'
];

function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
	if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
	return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function formatSpeed(bytes: number): string {
	return `${formatBytes(bytes)}/s`;
}

function formatDuration(seconds: number): string {
	if (seconds < 60) return `${seconds}s`;
	if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
	return `${Math.round(seconds / 3600)}h`;
}

/** Join a destination root (local folder or `remote:`) with a relative name. */
function joinPath(base: string, name: string): string {
	const clean = name.replace(/^\/+/, '');
	return base.endsWith(':') ? `${base}${clean}` : `${base.replace(/\/+$/, '')}/${clean}`;
}

/** Internet Archive stores upload metadata as rclone upload headers. */
function archiveArgs(source: Source): string[] {
	const metadata = source.metadata ?? {};
	if (source.provider !== 'internetarchive' || Object.keys(metadata).length === 0) return [];
	const args: string[] = [];
	for (const key of ARCHIVE_METADATA) {
		const value = (metadata[key] ?? '').trim();
		if (value) args.push('--header-upload', `x-archive-meta-${key}: ${value}`);
	}
	return args;
}

/**
 * Provider defaults favour cautious memory use (Google Drive uploads in 8 MiB
 * chunks, OneDrive in 10 MiB, S3 in 5 MiB). Larger chunks cut request overhead
 * on fast connections and are what makes single-file transfers feel slow.
 * These flags are global rclone backend switches; a provider that is not in
 * the copy never sees them.
 */
function providerSpeedArgs(...sources: (Source | undefined)[]): string[] {
	const args: string[] = [];
	const seen = new Set<string>();
	for (const source of sources) {
		if (!source || source.kind !== 'cloud' || seen.has(source.provider)) continue;
		seen.add(source.provider);
		switch (source.provider) {
			case 'drive':
				args.push('--drive-chunk-size', '32M');
				break;
			case 'onedrive':
				args.push('--onedrive-chunk-size', '20M');
				break;
			case 's3':
				args.push('--s3-chunk-size', '16M');
				break;
		}
	}
	return args;
}

/** Count files and bytes in a local folder without following symlinks. */
async function folderStats(dir: string): Promise<FolderStats> {
	let files = 0;
	let bytes = 0;
	const walk = async (current: string): Promise<void> => {
		let entries;
		try {
			entries = await fsp.readdir(current, { withFileTypes: true });
		} catch {
			return;
		}
		for (const entry of entries) {
			const full = path.join(current, entry.name);
			if (entry.isSymbolicLink()) continue;
			if (entry.isDirectory()) {
				await walk(full);
				continue;
			}
			if (!entry.isFile()) continue;
			files += 1;
			try {
				bytes += (await fsp.stat(full)).size;
			} catch {
				/* skip unreadable files */
			}
		}
	};
	await walk(dir);
	return { files, bytes };
}

/**
 * Runs uploads, downloads, copies and moves. Every job is tracked in memory
 * while it runs and in the persisted store afterwards, so the transfer dock
 * survives navigation and restarts. rclone handles the actual byte movement;
 * local copies stream directly so progress stays live.
 */
export class TransferService {
	private active = new Map<string, ActiveTransfer>();
	private progressMarks = new Map<string, number>();

	constructor(
		private ctx: Ctx,
		private rclone: Rclone,
		private encryption: EncryptionService,
		private onChanged?: (sourceId: string) => void
	) {}

	list(): TransferJob[] {
		const running = [...this.active.values()].map((entry) => entry.job);
		const runningIds = new Set(running.map((job) => job.id));
		const stored = this.ctx.store.data.transfers.filter((job) => !runningIds.has(job.id));
		return [...running, ...stored].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
	}

	summary(): TransferSummary {
		const jobs = this.list();
		const active = jobs.filter((job) => job.status === 'running');
		const queued = jobs.filter((job) => job.status === 'queued' || job.status === 'paused');
		const midnight = new Date();
		midnight.setHours(0, 0, 0, 0);
		const doneToday = jobs.filter(
			(job) => job.status === 'done' && (job.finishedAt ?? 0) >= midnight.getTime()
		);
		const bytesTotal = active.reduce((sum, job) => sum + job.bytesTotal, 0);
		const bytesDone = active.reduce((sum, job) => sum + job.bytesDone, 0);
		const speed = active.reduce((sum, job) => sum + job.speed, 0);
		const remaining = active.reduce(
			(sum, job) => sum + Math.max(0, job.bytesTotal - job.bytesDone),
			0
		);
		return {
			active: active.length,
			queued: queued.length,
			doneToday: doneToday.length,
			bytesDone,
			bytesTotal,
			percent: bytesTotal > 0 ? Math.min(100, Math.round((bytesDone / bytesTotal) * 100)) : 0,
			speed,
			eta: speed > 0 ? Math.round(remaining / speed) : 0,
			encrypted: jobs.filter((job) => job.encrypted && job.status === 'running').length
		};
	}

	private create(
		direction: TransferJob['direction'],
		fileName: string,
		sourceName: string,
		bytesTotal: number,
		meta: NonNullable<TransferJob['meta']> = {},
		extra: Partial<TransferJob> = {}
	): TransferJob {
		const job: TransferJob = {
			id: shortId('tr_'),
			direction,
			fileName,
			sourceName,
			bytesTotal,
			bytesDone: 0,
			percent: 0,
			speed: 0,
			eta: 0,
			status: 'running',
			createdAt: Date.now(),
			filesDone: 0,
			filesTotal: meta.folder ? meta.items ?? 0 : 1,
			resumable: true,
			meta,
			...extra
		};
		this.active.set(job.id, { job });
		this.emit(job);
		this.notify(job, 'start');
		return job;
	}

	private emit(job: TransferJob): void {
		emitTransfer(this.ctx, { ...job });
	}

	private launch(job: TransferJob, run: (job: TransferJob) => Promise<void>): void {
		const entry = this.active.get(job.id);
		if (!entry) return;
		entry.resume = async () => {
			if (job.status === 'paused') await this.execute(job, run);
		};
		void this.execute(job, run);
	}

	private async execute(
		job: TransferJob,
		run: (job: TransferJob) => Promise<void>
	): Promise<void> {
		job.status = 'running';
		job.error = undefined;
		job.speed = 0;
		job.eta = 0;
		this.emit(job);
		try {
			await run(job);
			if (this.stopped(job)) return;
			this.finish(job, 'done');
		} catch (error) {
			if (this.stopped(job)) return;
			this.finish(job, 'error', error instanceof Error ? error.message : String(error));
		}
	}

	private stopped(job: TransferJob): boolean {
		return job.status === 'paused' || job.status === 'cancelled';
	}

	private finish(job: TransferJob, status: 'done' | 'error' | 'cancelled', error?: string): void {
		job.status = status;
		job.error = error;
		job.finishedAt = Date.now();
		job.speed = 0;
		job.eta = 0;
		if (status === 'done') job.percent = 100;
		this.active.delete(job.id);
		this.progressMarks.delete(job.id);
		const stored = this.ctx.store.data.transfers.filter((item) => item.id !== job.id);
		stored.unshift({ ...job });
		this.ctx.store.data.transfers = stored.slice(0, 80);
		this.ctx.store.save();
		this.emit(job);
		if (status === 'done') {
			const changed = new Set<string>();
			if (job.meta?.sourceId) changed.add(job.meta.sourceId);
			if (job.meta?.targetSourceId) changed.add(job.meta.targetSourceId);
			for (const sourceId of changed) this.onChanged?.(sourceId);
			emitToast(
				this.ctx,
				'success',
				`${job.direction === 'upload' ? 'Uploaded' : job.direction === 'move' ? 'Moved' : 'Downloaded'} ${job.fileName}`
			);
			this.notify(job, 'done');
		} else if (status === 'error') {
			emitToast(this.ctx, 'error', `${job.fileName}: ${error ?? 'Transfer failed'}`);
			this.notify(job, 'error', error);
		}
	}

	private progress(job: TransferJob, stats: TransferStats, fallbackSpeed = 0): void {
		job.bytesDone = stats.bytesDone;
		job.bytesTotal = stats.bytesTotal || job.bytesTotal;
		job.percent =
			stats.percent > 0
				? Math.min(100, Math.round(stats.percent))
				: job.bytesTotal > 0
					? Math.min(100, Math.round((job.bytesDone / job.bytesTotal) * 100))
					: 0;
		job.speed = stats.speed || fallbackSpeed;
		if (job.speed > 0 && job.bytesTotal > job.bytesDone) {
			job.eta = Math.round((job.bytesTotal - job.bytesDone) / job.speed);
		}
		this.emit(job);
		this.notify(job, 'progress');
	}

	private notify(job: TransferJob, kind: NotifyKind, error?: string): void {
		const settings = this.ctx.store.data.settings;
		if (!settings.notifications) return;
		const folder = Boolean(job.meta?.folder);
		if (kind !== 'error' && settings.notifyFoldersOnly && !folder) return;
		if (kind === 'start' && !settings.notifyStart) return;
		if (kind === 'done' && !settings.notifyComplete) return;
		if (kind === 'error' && !settings.notifyErrors) return;
		if (kind === 'progress') {
			if (!settings.notifyProgress) return;
			const step = Math.max(5, Math.min(100, settings.notifyProgressStep || 25));
			const mark = this.progressMarks.get(job.id) ?? 0;
			if (job.percent < mark + step || job.percent >= 100) return;
			this.progressMarks.set(job.id, job.percent);
			emitNotification(
				this.ctx,
				'info',
				`${job.fileName} · ${job.percent}%`,
				`${job.sourceName} · ${job.speed > 0 ? `${formatSpeed(job.speed)} · ` : ''}${
					job.eta > 0 ? `${formatDuration(job.eta)} left` : 'working…'
				}`,
				false
			);
			return;
		}
		if (kind === 'start') {
			emitNotification(
				this.ctx,
				'info',
				`${folder ? 'Folder upload' : job.direction === 'download' ? 'Download' : 'Transfer'} started`,
				`${job.fileName} · ${job.sourceName}`,
				false
			);
			return;
		}
		if (kind === 'done') {
			emitNotification(
				this.ctx,
				'success',
				folder ? 'Folder finished' : 'Transfer complete',
				`${job.fileName} · ${formatBytes(job.bytesTotal)} ${job.encrypted ? '· encrypted' : ''}`,
				false
			);
			return;
		}
		emitNotification(
			this.ctx,
			'error',
			'Transfer failed',
			`${job.fileName}: ${error ?? 'Unknown error'}`,
			false
		);
	}

	/** rclone remote:path for a plain or encrypted source path. */
	private remoteSpec(source: Source, rel: string): string {
		return this.encryption.isEncryptedPath(source, rel)
			? this.encryption.cryptRoot(source, rel)
			: joinRemote(source.root, rel);
	}

	private async uploadBase(
		source: Source,
		rel: string,
		options: UploadTransferOptions
	): Promise<{ base: string; encrypted: boolean }> {
		const inVault = this.encryption.isVaultPath(source, rel);
		const inEncryptedFolder = this.encryption.isEncryptedFolderPath(source, rel);
		const encryptHere = inEncryptedFolder || (!inVault && Boolean(options.encryptHere));
		if (!inVault && !inEncryptedFolder && !options.encrypt && !encryptHere) {
			return { base: joinRemote(source.root, rel), encrypted: false };
		}
		if (!source.encryption?.enabled) {
			throw new Error(
				'Create an encryption vault for this location before uploading encrypted files.'
			);
		}
		if (inVault || inEncryptedFolder) {
			return { base: this.encryption.cryptRoot(source, rel), encrypted: true };
		}
		if (encryptHere) {
			await this.encryption.ensureFolder(source, rel);
			return { base: this.encryption.cryptRoot(source, rel), encrypted: true };
		}
		const vaultPath = rel
			? `${vaultName(this.ctx, source)}/${rel.replace(/^\/+|\/+$/g, '')}`
			: vaultName(this.ctx, source);
		return { base: this.encryption.cryptRoot(source, vaultPath), encrypted: true };
	}

	async cloudUpload(
		source: Source,
		localPath: string,
		rel: string,
		options: UploadTransferOptions = {}
	): Promise<TransferJob> {
		const fileName = path.basename(localPath);
		let size = 0;
		let isDir = false;
		try {
			const stat = await fsp.stat(localPath);
			size = stat.size;
			isDir = stat.isDirectory();
		} catch {
			/* rclone will report the real error */
		}
		if (isDir) return this.cloudUploadFolder(source, localPath, rel, options);
		const { base, encrypted } = await this.uploadBase(source, rel, options);
		const remotePath = rel ? `${rel.replace(/\/+$/, '')}/${fileName}` : fileName;
		const job = this.create(
			'upload',
			fileName,
			source.name,
			size,
			{
				sourceId: source.id,
				localSource: localPath,
				remotePath,
				remoteDir: rel,
				folder: false,
				encryptHere: Boolean(options.encryptHere)
			},
			{ encrypted }
		);
		const target = joinPath(base, fileName);
		this.launch(job, async (current) => {
			const handle = await this.rclone.copyTo(
				localPath,
				target,
				(stats) => this.progress(current, stats),
				current.id,
				{ extraArgs: [...archiveArgs(source), ...providerSpeedArgs(source)] }
			);
			const entry = this.active.get(current.id);
			if (entry) entry.cancel = handle.cancel;
			await handle.promise;
			current.bytesDone = current.bytesTotal || size;
		});
		return job;
	}

	async cloudUploadFolder(
		source: Source,
		localPath: string,
		rel: string,
		options: UploadTransferOptions = {}
	): Promise<TransferJob> {
		const folderName = path.basename(localPath);
		const stats = await folderStats(localPath);
		const { base, encrypted } = await this.uploadBase(source, rel, options);
		const remotePath = rel ? `${rel.replace(/\/+$/, '')}/${folderName}` : folderName;
		const job = this.create(
			'upload',
			folderName,
			source.name,
			stats.bytes,
			{
				sourceId: source.id,
				localSource: localPath,
				remotePath,
				remoteDir: rel,
				folder: true,
				items: stats.files,
				encryptHere: Boolean(options.encryptHere)
			},
			{ encrypted, filesTotal: stats.files }
		);
		const target = joinPath(base, folderName);
		this.launch(job, async (current) => {
			const handle = await this.rclone.copyTree(
				localPath,
				target,
				(progress) => this.progress(current, progress),
				() => {
					current.filesDone = Math.min(current.filesTotal ?? 0, (current.filesDone ?? 0) + 1);
				},
				current.id,
				{ extraArgs: [...archiveArgs(source), ...providerSpeedArgs(source)] }
			);
			const entry = this.active.get(current.id);
			if (entry) entry.cancel = handle.cancel;
			await handle.promise;
			current.filesDone = current.filesTotal;
		});
		return job;
	}

	async cloudDownload(source: Source, rel: string, localPath: string): Promise<TransferJob> {
		const fileName = path.basename(localPath);
		const job = this.create('download', fileName, source.name, 0, {
			sourceId: source.id,
			remotePath: rel,
			localPath,
			folder: false
		});
		await fsp.mkdir(path.dirname(localPath), { recursive: true });
		this.launch(job, async (current) => {
			const handle = await this.rclone.copyTo(
				this.remoteSpec(source, rel),
				localPath,
				(stats) => this.progress(current, stats),
				current.id,
				{ extraArgs: providerSpeedArgs(source) }
			);
			const entry = this.active.get(current.id);
			if (entry) entry.cancel = handle.cancel;
			await handle.promise;
			let size = current.bytesTotal;
			try {
				size = (await fsp.stat(localPath)).size;
			} catch {
				/* keep rclone's count */
			}
			current.bytesDone = size;
			current.bytesTotal = size;
		});
		return job;
	}

	async cloudDownloadFolder(
		source: Source,
		rel: string,
		targetDir: string
	): Promise<TransferJob> {
		const folderName = rel ? rel.split('/').pop() ?? 'folder' : source.name;
		let bytes = 0;
		let files = 0;
		try {
			const rows = await this.rclone.listRecursive(this.remoteSpec(source, rel), 200_000);
			files = rows.length;
			bytes = rows.reduce((sum, row) => sum + row.size, 0);
		} catch {
			/* rclone reports the real error while copying */
		}
		const destination = path.join(targetDir, folderName);
		const job = this.create(
			'download',
			folderName,
			source.name,
			bytes,
			{
				sourceId: source.id,
				remotePath: rel,
				localPath: destination,
				folder: true,
				items: files
			},
			{ filesTotal: files, encrypted: this.encryption.isEncryptedPath(source, rel) }
		);
		await fsp.mkdir(destination, { recursive: true });
		this.launch(job, async (current) => {
			const handle = await this.rclone.copyTree(
				this.remoteSpec(source, rel),
				destination,
				(stats) => this.progress(current, stats),
				() => {
					current.filesDone = Math.min(current.filesTotal ?? 0, (current.filesDone ?? 0) + 1);
				},
				current.id,
				{ extraArgs: providerSpeedArgs(source) }
			);
			const entry = this.active.get(current.id);
			if (entry) entry.cancel = handle.cancel;
			await handle.promise;
			current.filesDone = current.filesTotal;
		});
		return job;
	}

	async localCopy(source: Source, from: string, to: string): Promise<TransferJob> {
		const fileName = path.basename(to);
		let size = 0;
		let isDir = false;
		try {
			const stat = await fsp.stat(from);
			size = stat.size;
			isDir = stat.isDirectory();
		} catch {
			/* the copy will report the real error */
		}
		if (isDir) {
			const stats = await folderStats(from);
			const job = this.create(
				'copy',
				fileName,
				source.name,
				stats.bytes,
				{
					sourceId: source.id,
					localSource: from,
					localPath: to,
					folder: true,
					items: stats.files
				},
				{ filesTotal: stats.files }
			);
			this.launch(job, async (current) => {
				const handle = await this.rclone.copyTree(
					from,
					to,
					(progress) => this.progress(current, progress),
					() => {
						current.filesDone = Math.min(
							current.filesTotal ?? 0,
							(current.filesDone ?? 0) + 1
						);
					},
					current.id
				);
				const entry = this.active.get(current.id);
				if (entry) entry.cancel = handle.cancel;
				await handle.promise;
			});
			return job;
		}
		const job = this.create('copy', fileName, source.name, size, {
			sourceId: source.id,
			localSource: from,
			localPath: to,
			folder: false
		});
		this.launch(job, async (current) => {
			if (path.resolve(from) === path.resolve(to)) {
				current.bytesDone = size;
				return;
			}
			if (path.dirname(path.resolve(from)) === path.dirname(path.resolve(to))) {
				await fsp.copyFile(from, to);
				current.bytesDone = size;
				return;
			}
			const started = Date.now();
			let copied = 0;
			let lastEmit = 0;
			await new Promise<void>((resolve, reject) => {
				const read = fs.createReadStream(from, { highWaterMark: 1024 * 1024 });
				const write = fs.createWriteStream(to);
				const entry = this.active.get(current.id);
				if (entry) {
					entry.cancel = () => {
						read.destroy();
						write.destroy();
					};
				}
				read.on('data', (chunk) => {
					copied += Buffer.byteLength(chunk);
					const now = Date.now();
					if (now - lastEmit > 140) {
						lastEmit = now;
						const seconds = Math.max(1, (now - started) / 1000);
						const speed = Math.round(copied / seconds);
						this.progress(
							current,
							{
								bytesDone: copied,
								bytesTotal: size,
								percent: size > 0 ? Math.round((copied / size) * 100) : 0,
								speed,
								eta: 0
							},
							speed
						);
					}
				});
				read.on('error', reject);
				write.on('error', reject);
				write.on('finish', resolve);
				read.pipe(write);
			});
			current.bytesDone = size;
		});
		return job;
	}

	async transferItem(
		from: Source,
		rel: string,
		target: Source,
		targetDir: string,
		direction: 'copy' | 'move',
		options: TransferItemOptions = {}
	): Promise<TransferJob> {
		const name = rel.split('/').pop() ?? 'item';
		const isDir = options.isDir ?? false;
		let bytes = 0;
		let files = 0;
		if (isDir) {
			try {
				const rows = await this.rclone.listRecursive(this.remoteSpec(from, rel), 500_000);
				files = rows.length;
				bytes = rows.reduce((sum, row) => sum + row.size, 0);
			} catch {
				/* local folders are measured below */
			}
			if (from.kind === 'local' && !this.encryption.isEncryptedPath(from, rel)) {
				const stats = await folderStats(
					path.join(from.root, rel.split('/').join(path.sep))
				);
				files = stats.files;
				bytes = stats.bytes;
			}
		} else {
			try {
				if (from.kind === 'local' && !this.encryption.isEncryptedPath(from, rel)) {
					bytes = (
						await fsp.stat(path.join(from.root, rel.split('/').join(path.sep)))
					).size;
				} else {
					bytes = (await this.rclone.stat(this.remoteSpec(from, rel)))?.size ?? 0;
				}
			} catch {
				/* rclone reports the real error while copying */
			}
		}
		const encrypted = Boolean(
			options.encrypt ||
				options.encryptHere ||
				this.encryption.isEncryptedPath(target, targetDir) ||
				this.encryption.isEncryptedPath(target, `${targetDir}/${name}`)
		);
		const job = this.create(
			direction,
			name,
			`${from.name} → ${target.name}`,
			bytes,
			{
				sourceId: from.id,
				remotePath: rel,
				targetSourceId: target.id,
				remoteDir: targetDir,
				folder: isDir,
				items: files,
				mode: direction,
				encryptHere: Boolean(options.encryptHere)
			},
			{ encrypted, filesTotal: files }
		);
		this.launch(job, async (current) => {
			let base: string;
			if (this.encryption.isEncryptedPath(target, targetDir)) {
				base = this.encryption.cryptRoot(target, targetDir);
			} else if (options.encryptHere) {
				await this.encryption.ensureFolder(target, targetDir);
				base = this.encryption.cryptRoot(target, targetDir);
			} else if (options.encrypt) {
				base = this.encryption.cryptRoot(
					target,
					targetDir ? `${vaultName(this.ctx, target)}/${targetDir}` : vaultName(this.ctx, target)
				);
			} else {
				base = joinRemote(target.root, targetDir);
			}
			let destName = name;
			let destination = joinPath(base, destName);
			if (
				options.conflict !== 'overwrite' &&
				(await this.remoteExists(target, targetDir, destName, base))
			) {
				destName = await this.uniqueName(target, targetDir, destName, base);
				destination = joinPath(base, destName);
				current.fileName = destName;
				this.emit(current);
			}
			const fromSpec = this.remoteSpec(from, rel);
			const fromLocal = from.kind === 'local' && !this.encryption.isEncryptedPath(from, rel);
			const toLocal = target.kind === 'local' && !encrypted;
			const sourcePath = fromLocal
				? path.join(from.root, rel.split('/').join(path.sep))
				: fromSpec;
			const targetPath = toLocal
				? path.join(target.root, targetDir.split('/').join(path.sep))
				: destination;
			const localMove = fromLocal && toLocal;
			if (localMove && !isDir && direction === 'move') {
				await fsp.rename(sourcePath, path.join(targetPath, destName)).catch(async () => {
					await fsp.cp(sourcePath, path.join(targetPath, destName), { recursive: true });
					await fsp.rm(sourcePath, { force: true });
				});
				current.bytesDone = bytes;
			} else if (localMove && isDir && direction === 'move') {
				const full = path.join(targetPath, destName);
				await fsp.rename(sourcePath, full).catch(async () => {
					await fsp.cp(sourcePath, full, { recursive: true });
					await fsp.rm(sourcePath, { recursive: true, force: true });
				});
				current.bytesDone = bytes;
			} else {
				const extraArgs = [...archiveArgs(target), ...providerSpeedArgs(from, target)];
				const handle = isDir
					? await this.rclone.copyTree(
							sourcePath,
							destination,
							(stats) => this.progress(current, stats),
							() => {
								current.filesDone = Math.min(
									current.filesTotal ?? 0,
									(current.filesDone ?? 0) + 1
								);
							},
							current.id,
							{ extraArgs }
						)
					: await this.rclone.copyTo(
							sourcePath,
							destination,
							(stats) => this.progress(current, stats),
							current.id,
							{ extraArgs }
						);
				const entry = this.active.get(current.id);
				if (entry) entry.cancel = handle.cancel;
				await handle.promise;
				if (direction === 'move') {
					if (fromLocal) await fsp.rm(sourcePath, { recursive: isDir, force: true });
					else await this.rclone.deletePath(fromSpec, isDir);
				}
			}
			current.bytesDone = current.bytesTotal || bytes;
		});
		return job;
	}

	private async remoteExists(
		target: Source,
		targetDir: string,
		name: string,
		base: string
	): Promise<boolean> {
		const full = joinPath(base, name);
		if (target.kind === 'local' && !this.encryption.isEncryptedPath(target, targetDir)) {
			return fs.existsSync(full);
		}
		try {
			return Boolean(await this.rclone.stat(full));
		} catch {
			return false;
		}
	}

	private async uniqueName(
		target: Source,
		targetDir: string,
		name: string,
		base: string
	): Promise<string> {
		const ext = path.extname(name);
		const stem = ext ? name.slice(0, -ext.length) : name;
		for (let index = 1; index < 500; index += 1) {
			const candidate = `${stem} (${index})${ext}`;
			if (!(await this.remoteExists(target, targetDir, candidate, base))) return candidate;
		}
		return `${stem}-${Date.now()}${ext}`;
	}

	cancel(id: string): void {
		const entry = this.active.get(id);
		if (!entry) return;
		entry.job.status = 'cancelled';
		entry.cancel?.();
		this.rclone.cancelTransfer(id);
		this.finish(entry.job, 'cancelled');
	}

	/** Stop only the jobs owned by one source; other providers keep running. */
	cancelForSource(sourceId: string): number {
		let cancelled = 0;
		for (const [id, entry] of [...this.active.entries()]) {
			const meta = entry.job.meta;
			if (meta?.sourceId !== sourceId && meta?.targetSourceId !== sourceId) continue;
			entry.job.status = 'cancelled';
			entry.cancel?.();
			this.rclone.cancelTransfer(id);
			this.finish(entry.job, 'cancelled');
			cancelled += 1;
		}
		return cancelled;
	}

	hasActive(): boolean {
		return this.active.size > 0;
	}

	pause(id: string): void {
		const entry = this.active.get(id);
		if (!entry || entry.job.status !== 'running') return;
		entry.job.status = 'paused';
		entry.job.speed = 0;
		entry.job.eta = 0;
		entry.cancel?.();
		this.rclone.cancelTransfer(id);
		this.emit(entry.job);
	}

	resume(id: string): void {
		const entry = this.active.get(id);
		if (!entry || entry.job.status !== 'paused' || !entry.resume) return;
		void entry.resume();
	}

	async retry(id: string): Promise<void> {
		const job = this.ctx.store.data.transfers.find((item) => item.id === id);
		if (!job?.meta) throw new Error('This transfer cannot be retried.');
		const source = this.ctx.store.data.sources.find(
			(item) => item.id === job.meta?.sourceId
		);
		if (!source) throw new Error('The source for this transfer no longer exists.');
		if (job.direction === 'upload' && job.meta.localSource) {
			const stat = await fsp.stat(job.meta.localSource).catch(() => null);
			if (!stat) throw new Error('The original file or folder no longer exists.');
			const options = { encrypt: job.encrypted, encryptHere: job.meta.encryptHere };
			if (stat.isDirectory()) {
				await this.cloudUploadFolder(source, job.meta.localSource, job.meta.remoteDir ?? '', options);
			} else {
				await this.cloudUpload(source, job.meta.localSource, job.meta.remoteDir ?? '', options);
			}
			return;
		}
		if (job.direction === 'download' && job.meta.remotePath && job.meta.localPath) {
			if (job.meta.folder) {
				await this.cloudDownloadFolder(
					source,
					job.meta.remotePath,
					path.dirname(job.meta.localPath)
				);
			} else {
				await this.cloudDownload(source, job.meta.remotePath, job.meta.localPath);
			}
			return;
		}
		if (
			(job.direction === 'copy' || job.direction === 'move') &&
			job.meta.targetSourceId
		) {
			const target = this.ctx.store.data.sources.find(
				(item) => item.id === job.meta?.targetSourceId
			);
			if (!target) throw new Error('The destination location no longer exists.');
			await this.transferItem(
				source,
				job.meta.remotePath ?? '',
				target,
				job.meta.remoteDir ?? '',
				job.direction === 'move' ? 'move' : 'copy',
				{
					encrypt: job.encrypted,
					encryptHere: job.meta.encryptHere,
					isDir: job.meta.folder
				}
			);
			return;
		}
		if (job.direction === 'copy' && job.meta.localSource && job.meta.localPath) {
			await this.localCopy(source, job.meta.localSource, job.meta.localPath);
			return;
		}
		throw new Error('This transfer cannot be retried.');
	}

	clear(): void {
		this.ctx.store.data.transfers = [];
		this.ctx.store.save();
	}

	shutdown(): void {
		for (const entry of this.active.values()) {
			entry.cancel?.();
			this.rclone.cancelTransfer(entry.job.id);
		}
	}
}
