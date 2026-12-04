import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { once } from 'node:events';
import type { Ctx } from './context';
import { emitIndex } from './context';
import type { Rclone } from './rclone';
import type {
	AppStats,
	IndexProgress,
	IndexRecord,
	Source,
	SourceStats
} from '../shared/types';
import { kindForExtension } from '../shared/providers';
import { encryptedRoots } from './encryption';
import { excludeMatcher, isWithin, normalizeRel } from './util';

interface IndexMeta {
	fileCount: number;
	totalSize: number;
	dirs: number;
	scanned: number;
	durationMs: number;
	truncated: boolean;
	errors: number;
	lastIndexedAt: number;
}

function emptyProgress(sourceId: string): IndexProgress {
	return {
		sourceId,
		status: 'scanning',
		scanned: 0,
		files: 0,
		bytes: 0,
		current: ''
	};
}

export class IndexService {
	private cache = new Map<string, IndexRecord[]>();
	private metaCache = new Map<string, IndexMeta>();
	private cancelling = new Set<string>();
	private running = new Set<string>();
	private timers = new Map<string, NodeJS.Timeout>();
	private watchers = new Map<string, fs.FSWatcher>();
	private debounce = new Map<string, NodeJS.Timeout>();
	private watcherNote = new Map<string, number>();

	constructor(private ctx: Ctx, private rclone: Rclone) {}

	/** Start timers and watchers for every configured source. */
	startScheduler(): void {
		for (const source of this.ctx.store.data.sources) this.configure(source);
		if (this.ctx.store.data.settings.autoIndexOnStartup) {
			for (const source of this.ctx.store.data.sources) {
				if (source.indexEnabled !== false && !this.hasFreshIndex(source)) {
					void this.start(source).catch((error) => this.ctx.log('Startup index failed', error));
				}
			}
		}
	}

	private hasFreshIndex(source: Source): boolean {
		if (!this.hasIndex(source.id) || !source.lastIndexedAt) return false;
		const hours = 24;
		return Date.now() - source.lastIndexedAt < hours * 60 * 60_000;
	}

	/** (Re)configure the interval and filesystem watcher for one source. */
	configure(source: Source): void {
		this.stop(source.id);
		if (source.indexEnabled === false) return;
		const globalMinutes = Number(this.ctx.store.data.settings.autoIndexInterval) || 0;
		// -1 (or unset) follows the global interval; 0 means manual only.
		const override = source.indexInterval;
		const minutes =
			override === undefined || override === null || override < 0 ? globalMinutes : Number(override);
		if (Number.isFinite(minutes) && minutes > 0) {
			const period = Math.max(60_000, Math.min(minutes, 10_080) * 60_000);
			const timer = setInterval(() => {
				const current = this.ctx.store.data.sources.find((item) => item.id === source.id);
				if (!current || current.indexEnabled === false) return;
				if (this.running.has(source.id)) return;
				void this.start(current).catch((error) => this.ctx.log('Scheduled index failed', error));
			}, period);
			timer.unref?.();
			this.timers.set(source.id, timer);
		}

		const watch = source.watchChanges ?? this.ctx.store.data.settings.autoIndexOnChange;
		if (!watch || source.kind !== 'local') return;
		try {
			const watcher = fs.watch(source.root, { recursive: true }, (_event, fileName) => {
				if (fileName && /(^|[\\/])(\$Recycle\.Bin|System Volume Information|node_modules|\.git)([\\/]|$)/i.test(String(fileName))) {
					return;
				}
				this.noteChange(source.id);
			});
			watcher.on('error', (error) => this.ctx.log(`Watcher stopped for ${source.name}`, error));
			this.watchers.set(source.id, watcher);
		} catch (error) {
			this.ctx.log(`Could not watch ${source.name}`, error);
		}
	}

	/** A file operation or watcher event asks for a debounced re-index. */
	noteChange(sourceId: string, delayMs = 4000): void {
		const source = this.ctx.store.data.sources.find((item) => item.id === sourceId);
		if (!source || source.indexEnabled === false) return;
		if (!(source.watchChanges ?? this.ctx.store.data.settings.autoIndexOnChange)) return;
		const last = this.watcherNote.get(sourceId) ?? 0;
		const now = Date.now();
		if (now - last < 1500) return;
		this.watcherNote.set(sourceId, now);
		const existing = this.debounce.get(sourceId);
		if (existing) clearTimeout(existing);
		const timer = setTimeout(() => {
			this.debounce.delete(sourceId);
			if (this.running.has(sourceId)) return;
			void this.start(source).catch((error) => this.ctx.log('Change-triggered index failed', error));
		}, Math.max(500, delayMs));
		timer.unref?.();
		this.debounce.set(sourceId, timer);
	}

	stop(sourceId: string): void {
		const timer = this.timers.get(sourceId);
		if (timer) clearInterval(timer);
		this.timers.delete(sourceId);
		const watcher = this.watchers.get(sourceId);
		if (watcher) {
			try {
				watcher.close();
			} catch {
				/* already closed */
			}
		}
		this.watchers.delete(sourceId);
		const pending = this.debounce.get(sourceId);
		if (pending) clearTimeout(pending);
		this.debounce.delete(sourceId);
	}

	shutdown(): void {
		for (const id of [...this.timers.keys(), ...this.watchers.keys(), ...this.debounce.keys()]) this.stop(id);
	}

	nextRun(source: Source): number | null {
		const timer = this.timers.get(source.id);
		if (!timer) return null;
		return Date.now() + Math.max(60_000, Number((timer as NodeJS.Timeout & { _idleTimeout?: number })._idleTimeout) || 0);
	}

	indexPath(sourceId: string): string {
		return path.join(this.ctx.dirs.index, `${sourceId}.ndjson`);
	}

	metaPath(sourceId: string): string {
		return path.join(this.ctx.dirs.index, `${sourceId}.meta.json`);
	}

	hasIndex(sourceId: string): boolean {
		return fs.existsSync(this.indexPath(sourceId));
	}

	load(sourceId: string): IndexRecord[] {
		const cached = this.cache.get(sourceId);
		if (cached) return cached;
		const file = this.indexPath(sourceId);
		if (!fs.existsSync(file)) {
			this.cache.set(sourceId, []);
			return [];
		}
		const records: IndexRecord[] = [];
		try {
			const raw = fs.readFileSync(file, 'utf8');
			for (const line of raw.split(/\r?\n/)) {
				if (!line) continue;
				try {
					const record = JSON.parse(line) as IndexRecord;
					if (record && typeof record.p === 'string') records.push(record);
				} catch {
					/* skip a corrupt line */
				}
			}
		} catch (error) {
			this.ctx.log(`Could not read index for ${sourceId}`, error);
		}
		this.cache.set(sourceId, records);
		return records;
	}

	meta(sourceId: string): IndexMeta | null {
		const cached = this.metaCache.get(sourceId);
		if (cached) return cached;
		try {
			const raw = fs.readFileSync(this.metaPath(sourceId), 'utf8');
			const parsed = JSON.parse(raw) as IndexMeta;
			this.metaCache.set(sourceId, parsed);
			return parsed;
		} catch {
			return null;
		}
	}

	invalidate(sourceId: string): void {
		this.cache.delete(sourceId);
		this.metaCache.delete(sourceId);
	}

	async persist(sourceId: string): Promise<void> {
		const records = this.cache.get(sourceId);
		if (!records) return;
		await this.writeIndex(sourceId, records);
		const source = this.ctx.store.data.sources.find((item) => item.id === sourceId);
		if (source) {
			source.fileCount = records.length;
			source.totalSize = records.reduce((sum, record) => sum + record.s, 0);
			const meta = this.meta(sourceId);
			if (meta) {
				meta.fileCount = records.length;
				meta.totalSize = source.totalSize;
				this.writeMeta(sourceId, meta);
			}
			this.ctx.store.save();
		}
	}

	remove(sourceId: string): void {
		this.invalidate(sourceId);
		try {
			fs.rmSync(this.indexPath(sourceId), { force: true });
			fs.rmSync(this.metaPath(sourceId), { force: true });
		} catch (error) {
			this.ctx.log('Could not remove index files', error);
		}
	}

	isRunning(sourceId: string): boolean {
		return this.running.has(sourceId);
	}

	cancel(sourceId: string): void {
		if (this.running.has(sourceId)) this.cancelling.add(sourceId);
	}

	async start(source: Source): Promise<IndexProgress> {
		if (this.running.has(source.id)) {
			throw new Error('This source is already being indexed.');
		}
		this.running.add(source.id);
		this.cancelling.delete(source.id);
		source.indexStatus = 'scanning';
		source.error = undefined;
		this.ctx.store.save();
		const started = Date.now();
		const progress = emptyProgress(source.id);
		emitIndex(this.ctx, progress);

		try {
			let records: IndexRecord[];
			let dirs = 0;
			let scanned = 0;
			let errors = 0;
			let truncated = false;
			if (source.kind === 'local') {
				const result = await this.scanLocal(source, progress);
				records = result.records;
				dirs = result.dirs;
				scanned = result.scanned;
				errors = result.errors;
				truncated = result.truncated;
			} else {
				const result = await this.scanCloud(source, progress);
				records = result.records;
				scanned = result.scanned;
				truncated = result.truncated;
			}
			if (this.cancelling.has(source.id)) {
				await this.writeIndex(source.id, records);
				const cancelled: IndexProgress = {
					...progress,
					status: 'cancelled',
					scanned,
					files: records.length,
					bytes: records.reduce((sum, r) => sum + r.s, 0),
					current: 'Cancelled'
				};
				source.indexStatus = 'cancelled';
				source.fileCount = records.length;
				source.totalSize = cancelled.bytes;
				source.lastIndexedAt = Date.now();
				this.ctx.store.save();
				this.writeMeta(source.id, {
					fileCount: records.length,
					totalSize: cancelled.bytes,
					dirs,
					scanned,
					durationMs: Date.now() - started,
					truncated,
					errors,
					lastIndexedAt: Date.now()
				});
				emitIndex(this.ctx, cancelled);
				return cancelled;
			}

			await this.writeIndex(source.id, records);
			const totalSize = records.reduce((sum, record) => sum + record.s, 0);
			const meta: IndexMeta = {
				fileCount: records.length,
				totalSize,
				dirs,
				scanned,
				durationMs: Date.now() - started,
				truncated,
				errors,
				lastIndexedAt: Date.now()
			};
			this.writeMeta(source.id, meta);
			source.indexStatus = 'ready';
			source.health = errors > 0 ? 'warning' : 'ok';
			source.lastCheckedAt = Date.now();
			source.fileCount = records.length;
			source.totalSize = totalSize;
			source.lastIndexedAt = meta.lastIndexedAt;
			this.ctx.store.save();
			const done: IndexProgress = {
				sourceId: source.id,
				status: 'done',
				scanned,
				files: records.length,
				bytes: totalSize,
				current: truncated ? 'Entry limit reached' : 'Index complete'
			};
			this.ctx.log(
				`Indexed ${source.name}: ${records.length} files in ${Math.round(meta.durationMs / 1000)}s${
					truncated ? ' (truncated)' : ''
				}`
			);
			emitIndex(this.ctx, done);
			return done;
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			source.indexStatus = 'error';
			source.health = 'error';
			source.lastCheckedAt = Date.now();
			source.error = message;
			this.ctx.store.save();
			const failed: IndexProgress = {
				...progress,
				status: 'error',
				current: 'Scan failed',
				error: message
			};
			this.ctx.log(`Index failed for ${source.name}`, error);
			emitIndex(this.ctx, failed);
			return failed;
		} finally {
			this.running.delete(source.id);
			this.cancelling.delete(source.id);
			if (this.ctx.store.data.sources.some((item) => item.id === source.id)) {
				this.configure(source);
			}
		}
	}

	private async scanLocal(
		source: Source,
		progress: IndexProgress
	): Promise<{
		records: IndexRecord[];
		dirs: number;
		scanned: number;
		errors: number;
		truncated: boolean;
	}> {
		const root = path.resolve(source.root);
		const stat = await fsp.stat(root);
		if (!stat.isDirectory()) throw new Error('The source path is not a folder.');
		const rules = source.indexRules ?? {};
		const patterns = [
			...this.ctx.store.data.settings.excludes,
			...(rules.excludePatterns ?? [])
		];
		if (source.encryption?.enabled) {
			// Index only plaintext. Provider-side marker folders and encrypted
			// folder roots are excluded, whether they use marker or standard names.
			for (const root of encryptedRoots(this.ctx, source)) patterns.push(root.physical);
		}
		const matchesExclude = excludeMatcher(patterns);
		const skipHidden = rules.skipHidden !== false;
		const maxBytes = Math.max(0, Number(rules.maxFileSizeMB) || 0) * 1024 * 1024;
		const includes = new Set(
			(rules.includeExtensions ?? [])
				.map((value) => value.trim().replace(/^\./, '').toLowerCase())
				.filter(Boolean)
		);
		const max = this.ctx.store.data.settings.maxIndexEntries;
		const records: IndexRecord[] = [];
		const stack: string[] = [''];
		let dirs = 0;
		let scanned = 0;
		let errors = 0;
		let truncated = false;
		let lastEmit = 0;
		let bytes = 0;

		while (stack.length > 0) {
			if (this.cancelling.has(source.id)) break;
			if (records.length >= max) {
				truncated = true;
				break;
			}
			const relDir = stack.pop()!;
			const fullDir = relDir ? path.join(root, relDir) : root;
			let dir;
			try {
				dir = await fsp.opendir(fullDir);
			} catch {
				errors += 1;
				continue;
			}
			const pending: { name: string; rel: string; isDir: boolean }[] = [];
			try {
				for await (const entry of dir) {
					if (this.cancelling.has(source.id)) break;
					if (entry.isSymbolicLink()) continue;
					const name = entry.name;
					const rel = relDir ? `${relDir}/${name}` : name;
					if (matchesExclude(rel, name)) continue;
					if (skipHidden && (name.startsWith('.') || name === 'Thumbs.db' || name === 'desktop.ini' || name.startsWith('~$'))) {
						continue;
					}
					scanned += 1;
					if (entry.isDirectory()) {
						dirs += 1;
						stack.push(rel);
					} else if (entry.isFile()) {
						pending.push({ name, rel, isDir: false });
					}
					if (records.length + pending.length >= max) {
						truncated = true;
						break;
					}
				}
			} catch {
				errors += 1;
			}

			for (let i = 0; i < pending.length; i += 60) {
				if (this.cancelling.has(source.id)) break;
				const batch = pending.slice(i, i + 60);
				const results = await Promise.all(
					batch.map(async (item) => {
						try {
							const ext = item.name.includes('.') ? item.name.split('.').pop()!.toLowerCase() : '';
							if (includes.size > 0 && !includes.has(ext)) return null;
							const info = await fsp.stat(path.join(root, item.rel));
							if (maxBytes > 0 && info.size > maxBytes) return null;
							const record: IndexRecord = {
								p: item.rel,
								n: item.name,
								d: 0,
								s: info.size,
								m: info.mtimeMs,
								e: ext
							};
							return record;
						} catch {
							errors += 1;
							return null;
						}
					})
				);
				for (const record of results) {
					if (record) {
						records.push(record);
						bytes += record.s;
					}
				}
				const now = Date.now();
				if (now - lastEmit > 140) {
					lastEmit = now;
					progress.scanned = scanned;
					progress.files = records.length;
					progress.bytes = bytes;
					progress.current = relDir || source.name;
					emitIndex(this.ctx, { ...progress });
				}
			}
			if (truncated) break;
		}

		progress.scanned = scanned;
		progress.files = records.length;
		progress.bytes = bytes;
		progress.current = 'Writing index…';
		emitIndex(this.ctx, { ...progress });
		return { records, dirs, scanned, errors, truncated };
	}

	private async scanCloud(
		source: Source,
		progress: IndexProgress
	): Promise<{ records: IndexRecord[]; scanned: number; truncated: boolean }> {
		progress.current = 'Listing cloud folder…';
		emitIndex(this.ctx, { ...progress });
		const max = this.ctx.store.data.settings.maxIndexEntries;
		const entries = await this.rclone.listRecursive(source.root, max);
		const rules = source.indexRules ?? {};
		const skipHidden = rules.skipHidden !== false;
		const maxBytes = Math.max(0, Number(rules.maxFileSizeMB) || 0) * 1024 * 1024;
		const includes = new Set(
			(rules.includeExtensions ?? [])
				.map((value) => value.trim().replace(/^\./, '').toLowerCase())
				.filter(Boolean)
		);
		const folderPatterns = (rules.excludeFolders ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean);
		const excludedRoots = source.encryption?.enabled
			? encryptedRoots(this.ctx, source).map((root) => root.physical.toLowerCase())
			: [];
		const records: IndexRecord[] = entries
			.map((entry) => ({
				p: normalizeRel(entry.path),
				n: entry.name,
				d: 0 as const,
				s: entry.size,
				m: entry.modified,
				e: entry.ext
			}))
			.filter((record) => {
				if (skipHidden && record.n.startsWith('.')) return false;
				if (includes.size > 0 && !includes.has(record.e)) return false;
				if (maxBytes > 0 && record.s > maxBytes) return false;
				const lower = record.p.toLowerCase();
				if (
					excludedRoots.some(
						(root) => lower === root || lower.startsWith(`${root}/`)
					)
				) {
					return false;
				}
				if (folderPatterns.some((pattern) => lower.includes(pattern))) return false;
				return true;
			});
		const truncated = entries.length >= max;
		progress.scanned = records.length;
		progress.files = records.length;
		progress.bytes = records.reduce((sum, r) => sum + r.s, 0);
		progress.current = 'Writing index…';
		emitIndex(this.ctx, { ...progress });
		return { records, scanned: records.length, truncated };
	}

	private async writeIndex(sourceId: string, records: IndexRecord[]): Promise<void> {
		const file = this.indexPath(sourceId);
		const tmp = `${file}.tmp`;
		const stream = fs.createWriteStream(tmp, { encoding: 'utf8' });
		try {
			for (const record of records) {
				if (!stream.write(`${JSON.stringify(record)}\n`)) {
					await once(stream, 'drain');
				}
			}
			stream.end();
			await once(stream, 'finish');
			await fsp.rename(tmp, file);
			this.cache.set(sourceId, records);
		} catch (error) {
			stream.destroy();
			await fsp.rm(tmp, { force: true });
			throw error;
		}
	}

	private writeMeta(sourceId: string, meta: IndexMeta): void {
		try {
			fs.writeFileSync(this.metaPath(sourceId), JSON.stringify(meta, null, '\t'), 'utf8');
			this.metaCache.set(sourceId, meta);
		} catch (error) {
			this.ctx.log('Could not write index metadata', error);
		}
	}

	statsFor(source: Source): SourceStats {
		const records = this.load(source.id);
		const stats: SourceStats = {
			sourceId: source.id,
			name: source.name,
			files: 0,
			dirs: this.meta(source.id)?.dirs ?? 0,
			size: 0,
			images: 0,
			videos: 0,
			audio: 0,
			documents: 0,
			archives: 0,
			code: 0,
			other: 0,
			lastIndexedAt: source.lastIndexedAt
		};
		for (const record of records) {
			stats.files += 1;
			stats.size += record.s;
			const kind = kindForExtension(record.e);
			if (kind === 'image') stats.images += 1;
			else if (kind === 'video') stats.videos += 1;
			else if (kind === 'audio') stats.audio += 1;
			else if (kind === 'document') stats.documents += 1;
			else if (kind === 'archive') stats.archives += 1;
			else if (kind === 'code') stats.code += 1;
			else stats.other += 1;
		}
		return stats;
	}

	allStats(): AppStats {
		const total: AppStats = {
			files: 0,
			dirs: 0,
			size: 0,
			images: 0,
			videos: 0,
			audio: 0,
			documents: 0,
			archives: 0,
			code: 0,
			other: 0,
			sources: this.ctx.store.data.sources.length,
			cloudSources: 0,
			indexedSources: 0,
			mounts: this.ctx.store.data.mounts.length
		};
		for (const source of this.ctx.store.data.sources) {
			if (source.kind === 'cloud') total.cloudSources += 1;
			if (source.indexStatus === 'ready' || source.indexStatus === 'cancelled') total.indexedSources += 1;
			if (!this.hasIndex(source.id)) continue;
			const stats = this.statsFor(source);
			total.files += stats.files;
			total.dirs += stats.dirs;
			total.size += stats.size;
			total.images += stats.images;
			total.videos += stats.videos;
			total.audio += stats.audio;
			total.documents += stats.documents;
			total.archives += stats.archives;
			total.code += stats.code;
			total.other += stats.other;
		}
		return total;
	}

	localPath(source: Source, rel: string): string {
		if (source.kind !== 'local') throw new Error('This source is not on a local disk.');
		const full = path.resolve(source.root, normalizeRel(rel));
		if (!isWithin(source.root, full)) throw new Error('Path is outside this source.');
		return full;
	}
}
