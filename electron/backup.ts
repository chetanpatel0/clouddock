import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import originalFs from 'original-fs';
import { app } from 'electron';
import type { Ctx } from './context';
import {
	APP_NAME,
	BACKUP_FORMAT,
	BACKUP_VERSION,
	DATA_FOLDER,
	type BackupInfo,
	type BackupResult,
	type RestoreResult
} from '../shared/types';
import { ensureDir, errMessage, shortId } from './util';

/**
 * Self-contained backup engine.
 *
 * CloudDock ships without third-party archive libraries, so this module
 * implements the small ZIP subset it needs: stored and deflate entries,
 * CRC-32, UTF-8 names and the central directory. Backups are ordinary ZIP
 * files and can be opened by Explorer or 7-Zip.
 */

const CONFIG_FILE = 'config.json';
const MANIFEST_FILE = 'manifest.json';

// Sessions, caches and crash dumps are machine-specific and can be rebuilt.
const EXCLUDED_TOP = new Set(['session', 'temp', 'logs', 'crashes', 'backups']);
const EXCLUDED_RCLONE = new Set(['cache']);

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const MAX_ZIP_BYTES = 3_900_000_000;

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let i = 0; i < 256; i += 1) {
		let value = i;
		for (let bit = 0; bit < 8; bit += 1) {
			value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
		}
		table[i] = value >>> 0;
	}
	return table;
})();

function crc32(buffer: Buffer): number {
	let crc = 0xffffffff;
	for (let i = 0; i < buffer.length; i += 1) {
		crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
	}
	return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
	const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
	const month = date.getMonth() + 1;
	const day = date.getDate();
	const hours = date.getHours();
	const minutes = date.getMinutes();
	const seconds = Math.floor(date.getSeconds() / 2);
	return {
		time: (hours << 11) | (minutes << 5) | seconds,
		date: ((year - 1980) << 9) | (month << 5) | day
	};
}

export interface ZipInput {
	name: string;
	data?: Buffer;
	sourcePath?: string;
	mtime?: Date;
	compress?: boolean;
}

interface ZipRecord {
	name: Buffer;
	method: number;
	time: number;
	date: number;
	crc: number;
	compressedSize: number;
	uncompressedSize: number;
	offset: number;
}

export interface ZipProgress {
	entries: number;
	bytes: number;
	current: string;
}

/**
 * Writes a ZIP file sequentially. Each file is read, compressed and appended
 * before the next one, so memory stays bounded by the largest single file.
 */
async function writeZip(
	file: string,
	inputs: ZipInput[],
	onProgress?: (progress: ZipProgress) => void
): Promise<{ bytes: number }> {
	const handle = await fsp.open(file, 'w');
	const records: ZipRecord[] = [];
	let offset = 0;
	let doneBytes = 0;

	const write = async (buffer: Buffer): Promise<void> => {
		await handle.write(buffer, 0, buffer.length, offset);
		offset += buffer.length;
	};

	try {
		for (const [index, input] of inputs.entries()) {
			const name = Buffer.from(input.name.replace(/\\/g, '/'), 'utf8');
			const data = input.data ?? (input.sourcePath ? await fsp.readFile(input.sourcePath) : Buffer.alloc(0));
			const stat = !input.data && input.sourcePath
				? await fsp.stat(input.sourcePath).catch(() => null)
				: null;
			const mtime = input.mtime ?? stat?.mtime ?? new Date();
			const dos = dosDateTime(mtime);

			let method = 0;
			let payload = data;
			if (input.compress !== false && data.length > 96) {
				try {
					const compressed = zlib.deflateRawSync(data, { level: 6 });
					if (compressed.length < data.length) {
						method = 8;
						payload = compressed;
					}
				} catch {
					/* keep the stored copy */
				}
			}
			const checksum = crc32(data);
			const record: ZipRecord = {
				name,
				method,
				time: dos.time,
				date: dos.date,
				crc: checksum,
				compressedSize: payload.length,
				uncompressedSize: data.length,
				offset
			};

			const local = Buffer.alloc(30);
			local.writeUInt32LE(SIG_LOCAL, 0);
			local.writeUInt16LE(20, 4);
			local.writeUInt16LE(FLAG_UTF8, 6);
			local.writeUInt16LE(method, 8);
			local.writeUInt16LE(dos.time, 10);
			local.writeUInt16LE(dos.date, 12);
			local.writeUInt32LE(checksum, 14);
			local.writeUInt32LE(payload.length, 18);
			local.writeUInt32LE(data.length, 22);
			local.writeUInt16LE(name.length, 26);
			local.writeUInt16LE(0, 28);
			await write(local);
			await write(name);
			await write(payload);
			records.push(record);

			doneBytes += data.length;
			onProgress?.({ entries: index + 1, bytes: doneBytes, current: input.name });
			if (offset > MAX_ZIP_BYTES) {
				throw new Error(
					'The backup is larger than 3.9 GB, which this format cannot store. Exclude large thumbnails or index fewer files.'
				);
			}
		}

		const centralOffset = offset;
		for (const record of records) {
			const header = Buffer.alloc(46);
			header.writeUInt32LE(SIG_CENTRAL, 0);
			header.writeUInt16LE(20, 4);
			header.writeUInt16LE(20, 6);
			header.writeUInt16LE(FLAG_UTF8, 8);
			header.writeUInt16LE(record.method, 10);
			header.writeUInt16LE(record.time, 12);
			header.writeUInt16LE(record.date, 14);
			header.writeUInt32LE(record.crc, 16);
			header.writeUInt32LE(record.compressedSize, 20);
			header.writeUInt32LE(record.uncompressedSize, 24);
			header.writeUInt16LE(record.name.length, 28);
			header.writeUInt16LE(0, 30);
			header.writeUInt16LE(0, 32);
			header.writeUInt16LE(0, 34);
			header.writeUInt16LE(0, 36);
			header.writeUInt32LE(0, 38);
			header.writeUInt32LE(record.offset, 42);
			await write(header);
			await write(record.name);
		}

		const centralSize = offset - centralOffset;
		const end = Buffer.alloc(22);
		end.writeUInt32LE(SIG_EOCD, 0);
		end.writeUInt16LE(0, 4);
		end.writeUInt16LE(0, 6);
		end.writeUInt16LE(records.length, 8);
		end.writeUInt16LE(records.length, 10);
		end.writeUInt32LE(centralSize, 12);
		end.writeUInt32LE(centralOffset, 16);
		end.writeUInt16LE(0, 20);
		await write(end);
	} finally {
		await handle.close();
	}
	return { bytes: offset };
}

interface ZipEntry {
	name: string;
	method: number;
	compressedSize: number;
	uncompressedSize: number;
	localOffset: number;
}

function readUInt64LE(buffer: Buffer, offset: number): number {
	const low = buffer.readUInt32LE(offset);
	const high = buffer.readUInt32LE(offset + 4);
	if (high > 0x1fffff) throw new Error('This ZIP uses ZIP64 sizes, which CloudDock backups do not create.');
	return high * 0x100000000 + low;
}

async function readZip(file: string): Promise<Map<string, Buffer>> {
	const handle = await fsp.open(file, 'r');
	try {
		const stat = await handle.stat();
		if (stat.size < 22) throw new Error('This file is not a ZIP archive.');

		const tailSize = Math.min(stat.size, 65_557);
		const tail = Buffer.alloc(tailSize);
		await handle.read(tail, 0, tailSize, stat.size - tailSize);

		let eocd = -1;
		for (let i = tail.length - 22; i >= 0; i -= 1) {
			if (tail.readUInt32LE(i) === SIG_EOCD) {
				eocd = i;
				break;
			}
		}
		if (eocd < 0) throw new Error('This file is not a ZIP archive (no end record).');

		const total = tail.readUInt16LE(eocd + 10);
		const centralSize = tail.readUInt32LE(eocd + 12);
		const centralOffset = tail.readUInt32LE(eocd + 16);
		if (centralOffset === 0xffffffff || centralSize === 0xffffffff) {
			throw new Error('This ZIP uses ZIP64, which CloudDock backups do not create.');
		}

		const central = Buffer.alloc(centralSize);
		await handle.read(central, 0, centralSize, centralOffset);

		const entries: ZipEntry[] = [];
		let cursor = 0;
		for (let i = 0; i < total; i += 1) {
			if (cursor + 46 > central.length || central.readUInt32LE(cursor) !== SIG_CENTRAL) {
				throw new Error('The backup archive is damaged (central directory).');
			}
			const method = central.readUInt16LE(cursor + 10);
			const compressedSize = central.readUInt32LE(cursor + 20);
			const uncompressedSize = central.readUInt32LE(cursor + 24);
			const nameLength = central.readUInt16LE(cursor + 28);
			const extraLength = central.readUInt16LE(cursor + 30);
			const commentLength = central.readUInt16LE(cursor + 32);
			const localOffset = central.readUInt32LE(cursor + 42);
			const name = central.toString('utf8', cursor + 46, cursor + 46 + nameLength);
			if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
				throw new Error('This ZIP uses ZIP64, which CloudDock backups do not create.');
			}
			entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
			cursor += 46 + nameLength + extraLength + commentLength;
		}

		const files = new Map<string, Buffer>();
		for (const entry of entries) {
			if (entry.name.endsWith('/')) continue;
			const header = Buffer.alloc(30);
			await handle.read(header, 0, 30, entry.localOffset);
			if (header.readUInt32LE(0) !== SIG_LOCAL) {
				throw new Error(`The backup archive is damaged (${entry.name}).`);
			}
			const nameLength = header.readUInt16LE(26);
			const extraLength = header.readUInt16LE(28);
			const start = entry.localOffset + 30 + nameLength + extraLength;
			const payload = Buffer.alloc(entry.compressedSize);
			if (entry.compressedSize > 0) await handle.read(payload, 0, entry.compressedSize, start);

			let data: Buffer;
			if (entry.method === 0) data = payload;
			else if (entry.method === 8) {
				try {
					data = zlib.inflateRawSync(payload);
				} catch {
					throw new Error(`Could not decompress ${entry.name}. The archive may be damaged.`);
				}
			} else {
				throw new Error(`The archive uses unsupported compression (${entry.method}) for ${entry.name}.`);
			}
			files.set(entry.name.replace(/\\/g, '/'), data);
		}
		return files;
	} finally {
		await handle.close();
	}
}

function safeRelative(name: string): string | null {
	const normalized = name.replace(/\\/g, '/').replace(/^\/+/, '');
	if (!normalized || normalized.includes('\0')) return null;
	const parts = normalized.split('/');
	if (parts.some((part) => part === '..' || part === '.' || part === '')) return null;
	if (/^[a-zA-Z]:/.test(normalized)) return null;
	return parts.join(path.sep);
}

async function walkFiles(
	root: string,
	relative: string,
	onFile: (relativePath: string, absolutePath: string, size: number) => void
): Promise<void> {
	let entries: fs.Dirent[];
	try {
		entries = await fsp.readdir(root, { withFileTypes: true });
	} catch {
		return;
	}
	for (const entry of entries) {
		const rel = relative ? `${relative}/${entry.name}` : entry.name;
		const full = path.join(root, entry.name);
		if (entry.isDirectory()) {
			if (!relative) {
				if (EXCLUDED_TOP.has(entry.name)) continue;
			}
			if (relative === 'rclone' && EXCLUDED_RCLONE.has(entry.name)) continue;
			await walkFiles(full, rel, onFile);
			continue;
		}
		if (!entry.isFile()) continue;
		if (!relative && (entry.name === 'lockfile' || entry.name === 'debug.log')) continue;
		if (entry.name === 'purge.pending') continue;
		try {
			const stat = await fsp.stat(full);
			onFile(rel, full, stat.size);
		} catch {
			/* skip files that vanished mid-scan */
		}
	}
}

function timestamp(): string {
	const now = new Date();
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

export function defaultBackupName(kind: 'data' | 'full'): string {
	return kind === 'data'
		? `${APP_NAME}-backup-${timestamp()}.clouddock`
		: `${APP_NAME}-portable-${app.getVersion()}.zip`;
}

export class BackupService {
	constructor(private ctx: Ctx) {}

	async info(): Promise<BackupInfo> {
		let bytes = 0;
		let files = 0;
		await walkFiles(this.ctx.userData, '', (_rel, _full, size) => {
			bytes += size;
			files += 1;
		});
		return {
			dataDir: this.ctx.userData,
			bytes,
			entries: files,
			files,
			lastBackupAt: this.ctx.store.data.lastBackupAt
		};
	}

	private async dataInputs(prefix = ''): Promise<ZipInput[]> {
		const inputs: ZipInput[] = [];
		await walkFiles(this.ctx.userData, '', (rel, full) => {
			inputs.push({
				name: `${prefix}${rel.replace(/\\/g, '/')}`,
				sourcePath: full,
				compress: !/\.(png|jpe?g|webp|gif|mp4|zip)$/i.test(rel)
			});
		});
		return inputs;
	}

	async createData(destination: string): Promise<BackupResult> {
		ensureDir(path.dirname(destination));
		const inputs = await this.dataInputs();
		const manifest = {
			format: BACKUP_FORMAT,
			version: BACKUP_VERSION,
			app: APP_NAME,
			appVersion: app.getVersion(),
			createdAt: new Date().toISOString(),
			dataFolder: DATA_FOLDER,
			sources: this.ctx.store.data.sources.map((source) => ({
				name: source.name,
				kind: source.kind,
				provider: source.provider
			})),
			files: inputs.length
		};
		const all: ZipInput[] = [
			{
				name: MANIFEST_FILE,
				data: Buffer.from(JSON.stringify(manifest, null, '\t'), 'utf8'),
				compress: true
			},
			...inputs
		];
		const result = await writeZip(destination, all);
		this.ctx.store.update((data) => {
			data.lastBackupAt = Date.now();
		});
		return { path: destination, bytes: result.bytes, entries: all.length, kind: 'data' };
	}

	async createFull(destination: string): Promise<BackupResult> {
		if (!app.isPackaged) {
			throw new Error('Build the CloudDock app first; a full transfer package is created from a packaged build.');
		}
		ensureDir(path.dirname(destination));
		const baseDir = path.dirname(process.execPath);
		const prefix = `${APP_NAME}-portable`;
		const inputs: ZipInput[] = [];

		// Application files, except the profile that is added separately below.
		const queue: { dir: string; rel: string }[] = [{ dir: baseDir, rel: '' }];
		while (queue.length) {
			const current = queue.pop()!;
			let entries: fs.Dirent[];
			try {
				entries = await fsp.readdir(current.dir, { withFileTypes: true });
			} catch {
				continue;
			}
			for (const entry of entries) {
				if (!current.rel && entry.name === DATA_FOLDER) continue;
				if (!current.rel && entry.name === 'backups') continue;
				if (!current.rel && (entry.name === 'debug.log' || entry.name === 'lockfile')) continue;
				const full = path.join(current.dir, entry.name);
				const rel = current.rel ? `${current.rel}/${entry.name}` : entry.name;
				// Electron's patched fs presents *.asar archives as virtual
				// directories. Walk real folders only, and add the archive itself
				// through original-fs so it is copied as one opaque file.
				if (/\.asar$/i.test(entry.name)) {
					try {
						const stat = originalFs.statSync(full);
						inputs.push({
							name: `${prefix}/${rel}`,
							data: originalFs.readFileSync(full),
							mtime: stat.mtime,
							compress: false
						});
					} catch {
						/* skip unreadable archives */
					}
					continue;
				}
				if (entry.isDirectory()) {
					queue.push({ dir: full, rel });
					continue;
				}
				if (!entry.isFile()) continue;
				try {
					const stat = await fsp.stat(full);
					inputs.push({
						name: `${prefix}/${rel}`,
						sourcePath: full,
						mtime: stat.mtime,
						compress: !/\.(dll|exe|asar|png|ico|jpe?g|webp|zip)$/i.test(entry.name)
					});
				} catch {
					/* skip */
				}
			}
		}

		const dataFiles = await this.dataInputs(`${prefix}/${DATA_FOLDER}/`);
		inputs.push(...dataFiles);

		const manifest = {
			format: BACKUP_FORMAT,
			version: BACKUP_VERSION,
			kind: 'full',
			app: APP_NAME,
			appVersion: app.getVersion(),
			createdAt: new Date().toISOString(),
			executable: `${prefix}/${path.basename(process.execPath)}`,
			dataFolder: `${prefix}/${DATA_FOLDER}`,
			files: inputs.length
		};
		inputs.unshift({
			name: `${prefix}/CLOUDDOCK-BACKUP.json`,
			data: Buffer.from(JSON.stringify(manifest, null, '\t'), 'utf8')
		});

		const result = await writeZip(destination, inputs);
		this.ctx.store.update((data) => {
			data.lastBackupAt = Date.now();
		});
		return { path: destination, bytes: result.bytes, entries: inputs.length, kind: 'full' };
	}

	async restore(source: string): Promise<RestoreResult> {
		const files = await readZip(source);
		const manifestRaw = files.get(MANIFEST_FILE);
		if (!manifestRaw) {
			throw new Error(
				'This is not a CloudDock backup. Choose a .clouddock file created by Settings → Backup.'
			);
		}
		let manifest: { format?: string; version?: number };
		try {
			manifest = JSON.parse(manifestRaw.toString('utf8'));
		} catch {
			throw new Error('The backup manifest is damaged.');
		}
		if (manifest.format !== BACKUP_FORMAT) {
			throw new Error('This file was not created by CloudDock.');
		}
		if (Number(manifest.version) > BACKUP_VERSION) {
			throw new Error('This backup was made by a newer CloudDock version. Update the app first.');
		}

		const staging = path.join(this.ctx.userData, `restore-${shortId('')}`);
		ensureDir(staging);
		const extracted: string[] = [];
		try {
			for (const [name, data] of files) {
				if (name === MANIFEST_FILE) continue;
				if (!name.startsWith('index/') && !name.startsWith('thumbs/') && !name.startsWith('rclone/') && name !== CONFIG_FILE) {
					continue;
				}
				const relative = safeRelative(name);
				if (!relative) throw new Error(`The backup contains an unsafe path: ${name}`);
				const target = path.join(staging, relative);
				ensureDir(path.dirname(target));
				await fsp.writeFile(target, data);
				extracted.push(name);
			}
			if (!extracted.includes(CONFIG_FILE)) {
				throw new Error('The backup does not contain CloudDock settings.');
			}

			// Replace only the profile pieces the backup owns. Chromium's session
			// folder stays as-is so the restart is clean.
			for (const folder of ['index', 'thumbs']) {
				await fsp.rm(path.join(this.ctx.userData, folder), { recursive: true, force: true });
			}
			await fsp.rm(path.join(this.ctx.userData, 'rclone', 'rclone.conf'), { force: true });
			for (const name of extracted) {
				const relative = safeRelative(name);
				if (!relative) continue;
				const from = path.join(staging, relative);
				const to = path.join(this.ctx.userData, relative);
				ensureDir(path.dirname(to));
				await fsp.copyFile(from, to);
			}
			return { ok: true, from: source, restarting: true };
		} catch (error) {
			throw new Error(errMessage(error));
		} finally {
			await fsp.rm(staging, { recursive: true, force: true }).catch(() => undefined);
		}
	}
}
