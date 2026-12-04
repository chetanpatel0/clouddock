import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Ctx } from './context';
import type { IndexService } from './indexer';
import type {
	DuplicateGroup,
	DuplicateProgress,
	DuplicateScanResult,
	Source
} from '../shared/types';
import { kindForExtension } from '../shared/providers';
import { readJson, writeJsonAtomic } from './util';

interface Candidate {
	name: string;
	rel: string;
	fullPath: string;
	size: number;
	mtime: number;
	sourceId: string;
	sourceName: string;
	sample?: string;
	full?: string;
}

const SAMPLE_BYTES = 64 * 1024;
const HASH_FILE_VERSION = 1;

export class DuplicateService {
	private hashCache: Record<string, string> = {};
	private cancelled = false;
	private running = false;

	constructor(private ctx: Ctx, private indexer: IndexService) {
		const file = path.join(this.ctx.userData, 'hashes.json');
		const loaded = readJson<{ version: number; hashes: Record<string, string> }>(file, {
			version: HASH_FILE_VERSION,
			hashes: {}
		});
		this.hashCache = loaded.hashes ?? {};
	}

	private get hashFile(): string {
		return path.join(this.ctx.userData, 'hashes.json');
	}

	private saveHashes(): void {
		const keys = Object.keys(this.hashCache);
		if (keys.length > 250_000) {
			for (const key of keys.slice(0, keys.length - 250_000)) delete this.hashCache[key];
		}
		writeJsonAtomic(this.hashFile, { version: HASH_FILE_VERSION, hashes: this.hashCache });
	}

	private key(kind: 'q' | 'f', fullPath: string, size: number, mtime: number): string {
		return `${kind}:${fullPath}|${size}|${mtime}`;
	}

	async cancel(): Promise<void> {
		if (this.running) this.cancelled = true;
	}

	private emit(progress: DuplicateProgress): void {
		this.ctx.send('duplicates:progress', progress);
	}

	async scan(sourceId?: string): Promise<DuplicateScanResult> {
		if (this.running) throw new Error('A duplicate scan is already running.');
		this.running = true;
		this.cancelled = false;
		const started = Date.now();
		const sources: Source[] = this.ctx.store.data.sources.filter(
			(source) => source.kind === 'local' && this.indexer.hasIndex(source.id) && (!sourceId || source.id === sourceId)
		);
		if (sources.length === 0) {
			this.running = false;
			throw new Error('Index a local source first — duplicate detection works on the index.');
		}

		const all: Candidate[] = [];
		for (const source of sources) {
			const records = this.indexer.load(source.id);
			for (const record of records) {
				if (record.d || record.s <= 0) continue;
				all.push({
					name: record.n,
					rel: record.p,
					fullPath: path.join(source.root, record.p.split('/').join(path.sep)),
					size: record.s,
					mtime: record.m,
					sourceId: source.id,
					sourceName: source.name
				});
			}
		}

		this.emit({ phase: 'grouping', scanned: 0, total: all.length, groups: 0, current: 'Grouping by size…' });
		const bySize = new Map<number, Candidate[]>();
		for (const file of all) {
			const list = bySize.get(file.size) ?? [];
			list.push(file);
			bySize.set(file.size, list);
		}
		const candidateGroups = [...bySize.values()].filter((list) => list.length > 1);
		const candidates = candidateGroups.flat();
		const candidateCount = candidates.length;

		let processed = 0;
		const report = (phase: DuplicateProgress['phase'], current: string, groups = 0) => {
			this.emit({
				phase,
				scanned: processed,
				total: candidateCount,
				groups,
				current
			});
		};

		report('sampling', 'Reading file fingerprints…');
		await this.mapLimit(candidates, 6, async (file) => {
			if (this.cancelled) return;
			const key = this.key('q', file.fullPath, file.size, file.mtime);
			if (this.hashCache[key]) {
				file.sample = this.hashCache[key];
			} else {
				try {
					file.sample = await sampleHash(file.fullPath, file.size);
					this.hashCache[key] = file.sample;
				} catch {
					file.sample = undefined;
				}
			}
			processed += 1;
			if (processed % 40 === 0) report('sampling', file.name);
		});

		const bySample = new Map<string, Candidate[]>();
		for (const file of candidates) {
			if (!file.sample) continue;
			const key = `${file.size}:${file.sample}`;
			const list = bySample.get(key) ?? [];
			list.push(file);
			bySample.set(key, list);
		}
		const verify = [...bySample.values()].filter((list) => list.length > 1).flat();
		processed = 0;
		report('verifying', 'Confirming identical content…', verify.length);
		await this.mapLimit(verify, 4, async (file) => {
			if (this.cancelled) return;
			const key = this.key('f', file.fullPath, file.size, file.mtime);
			if (this.hashCache[key]) {
				file.full = this.hashCache[key];
			} else {
				try {
					file.full = await fullHash(file.fullPath);
					this.hashCache[key] = file.full;
				} catch {
					file.full = undefined;
				}
			}
			processed += 1;
			if (processed % 20 === 0) report('verifying', file.name, verify.length);
		});

		const byHash = new Map<string, Candidate[]>();
		for (const file of verify) {
			if (!file.full) continue;
			const list = byHash.get(file.full) ?? [];
			list.push(file);
			byHash.set(file.full, list);
		}

		const groups: DuplicateGroup[] = [];
		let reclaimable = 0;
		for (const [hash, files] of byHash) {
			if (files.length < 2) continue;
			files.sort((a, b) => b.mtime - a.mtime);
			reclaimable += files[0].size * (files.length - 1);
			groups.push({
				id: hash.slice(0, 12),
				size: files[0].size,
				hash,
				files: files.map((file) => ({
					name: file.name,
					path: file.rel,
					sourceId: file.sourceId,
					sourceName: file.sourceName,
					size: file.size,
					modified: file.mtime
				}))
			});
		}
		groups.sort((a, b) => b.size * (b.files.length - 1) - a.size * (a.files.length - 1));
		this.saveHashes();
		this.running = false;
		const result: DuplicateScanResult = {
			groups,
			scanned: all.length,
			candidates: candidateCount,
			reclaimable,
			cancelled: this.cancelled,
			durationMs: Date.now() - started
		};
		this.emit({ phase: 'done', scanned: all.length, total: all.length, groups: groups.length, current: 'Done' });
		this.ctx.log(
			`Duplicate scan: ${groups.length} groups, ${Math.round(reclaimable / 1024 / 1024)} MB reclaimable`
		);
		return result;
	}

	private async mapLimit<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
		let cursor = 0;
		const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
			while (cursor < items.length && !this.cancelled) {
				const index = cursor;
				cursor += 1;
				await worker(items[index]);
			}
		});
		await Promise.all(runners);
	}
}

async function sampleHash(file: string, size: number): Promise<string> {
	const handle = await fsp.open(file, 'r');
	try {
		const length = Math.min(SAMPLE_BYTES, size);
		const head = Buffer.alloc(length);
		await handle.read(head, 0, length, 0);
		const tail = Buffer.alloc(length);
		if (size > length) {
			await handle.read(tail, 0, length, size - length);
		} else {
			tail.fill(0);
		}
		const digest = crypto.createHash('sha256');
		digest.update(head);
		digest.update(tail);
		digest.update(String(size));
		return digest.digest('hex');
	} finally {
		await handle.close();
	}
}

async function fullHash(file: string): Promise<string> {
	const digest = crypto.createHash('sha256');
	const stream = fs.createReadStream(file, { highWaterMark: 1024 * 1024 });
	for await (const chunk of stream) {
		digest.update(chunk as Buffer);
	}
	return digest.digest('hex');
}

export function duplicateKindLabel(file: string): string {
	return kindForExtension(file.split('.').pop() ?? '');
}
