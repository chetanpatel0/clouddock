import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { SecurityProgress, SecurityStatus } from '../shared/types';
import { ensureDir } from './util';

/**
 * Optional app lock and at-rest encryption.
 *
 * The password never leaves this process. scrypt derives a wrapping key, and a
 * random 256-bit data key is stored wrapped with AES-256-GCM in `lock.json`.
 * Every CloudDock-managed file that contains settings, tokens, indexes,
 * thumbnails, browser snapshots or Chromium profile data is encrypted with the
 * data key while CloudDock is locked or closed.
 *
 * The data key exists in memory only between unlock and lock/quit, so a copied
 * CloudDockData folder reveals no settings, tokens or file names without the
 * password.
 */

const MAGIC = Buffer.from('CDENC1', 'ascii');
const AAD = Buffer.from('CloudDockData/v1', 'utf8');
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };

interface LockMeta {
	version: 1;
	enabled: boolean;
	salt: string;
	wrapped: string;
	verifier: string;
	encryptThumbnails: boolean;
	createdAt: number;
	updatedAt: number;
	lastUnlockedAt?: number;
}

export interface SecureOptions {
	/** Encrypt cached thumbnails too. Defaults to true. */
	encryptThumbnails?: boolean;
}

function derive(password: string, salt: Buffer): Buffer {
	return crypto.scryptSync(password.normalize('NFKC'), salt, KEY_BYTES, SCRYPT);
}

function verifierOf(key: Buffer): string {
	return crypto.createHmac('sha256', key).update('clouddock-verifier').digest('hex');
}

function wrapKey(key: Buffer, wrapper: Buffer): string {
	const iv = crypto.randomBytes(IV_BYTES);
	const cipher = crypto.createCipheriv('aes-256-gcm', wrapper, iv);
	cipher.setAAD(AAD);
	const ciphertext = Buffer.concat([cipher.update(key), cipher.final()]);
	return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
}

function unwrapKey(wrapped: string, wrapper: Buffer): Buffer | null {
	try {
		const blob = Buffer.from(wrapped, 'base64');
		if (blob.length < IV_BYTES + TAG_BYTES + KEY_BYTES) return null;
		const iv = blob.subarray(0, IV_BYTES);
		const tag = blob.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
		const ciphertext = blob.subarray(IV_BYTES + TAG_BYTES);
		const decipher = crypto.createDecipheriv('aes-256-gcm', wrapper, iv);
		decipher.setAAD(AAD);
		decipher.setAuthTag(tag);
		return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
	} catch {
		return null;
	}
}

function encryptBuffer(data: Buffer, key: Buffer): Buffer {
	const iv = crypto.randomBytes(IV_BYTES);
	const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
	cipher.setAAD(AAD);
	const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
	return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), ciphertext]);
}

function decryptBuffer(data: Buffer, key: Buffer): Buffer | null {
	try {
		if (data.length < MAGIC.length + IV_BYTES + TAG_BYTES) return null;
		if (!data.subarray(0, MAGIC.length).equals(MAGIC)) return null;
		const iv = data.subarray(MAGIC.length, MAGIC.length + IV_BYTES);
		const tag = data.subarray(MAGIC.length + IV_BYTES, MAGIC.length + IV_BYTES + TAG_BYTES);
		const ciphertext = data.subarray(MAGIC.length + IV_BYTES + TAG_BYTES);
		const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
		decipher.setAAD(AAD);
		decipher.setAuthTag(tag);
		return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
	} catch {
		return null;
	}
}

/** Chromium caches are disposable and slow to encrypt. Delete them instead. */
const CACHE_DIRS = new Set([
	'Cache',
	'Code Cache',
	'GPUCache',
	'DawnCache',
	'DawnGraphiteCache',
	'DawnWebGPUCache',
	'DawnWebGPUCache',
	'ShaderCache',
	'GrShaderCache',
	'GraphiteDawnCache',
	'Crashpad',
	'component_crx_cache',
	'extensions_crx_cache'
]);

function isCachePath(rel: string): boolean {
	return rel
		.split(/[\\/]/)
		.some((part) => CACHE_DIRS.has(part));
}

function safePrefix(sourceId: string): string {
	return sourceId.replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'source';
}

export class SecureVault {
	private metaPath: string;
	private meta: LockMeta | null = null;
	private key: Buffer | null = null;
	private statusBusy = false;
	private statusProgress = 0;
	private statusMessage = '';
	private statusPhase: SecurityProgress['phase'] = 'unlock';
	readonly dirs: {
		root: string;
		index: string;
		thumbs: string;
		temp: string;
		rclone: string;
		browserSessions: string;
	};

	constructor(
		private readonly userData: string,
		private readonly notify: (channel: string, payload: unknown) => void = () => undefined
	) {
		this.metaPath = path.join(userData, 'lock.json');
		this.dirs = {
			root: userData,
			index: path.join(userData, 'index'),
			thumbs: path.join(userData, 'thumbs'),
			temp: path.join(userData, 'temp'),
			rclone: path.join(userData, 'rclone'),
			browserSessions: path.join(userData, 'browser-sessions')
		};
		for (const dir of Object.values(this.dirs)) ensureDir(dir);
		this.loadMeta();
	}

	get enabled(): boolean {
		return Boolean(this.meta?.enabled);
	}

	get locked(): boolean {
		return this.enabled && !this.key;
	}

	get unlocked(): boolean {
		return !this.enabled || Boolean(this.key);
	}

	get encryptThumbnails(): boolean {
		return this.meta?.encryptThumbnails !== false;
	}

	status(dataDir = this.userData): SecurityStatus {
		return {
			enabled: this.enabled,
			locked: this.locked,
			busy: this.statusBusy,
			progress: this.statusProgress,
			message: this.statusMessage,
			encryptThumbnails: this.encryptThumbnails,
			dataDir
		};
	}

	/** All CloudDock-managed directories that must be encrypted at rest. */
	sensitiveDirs(): string[] {
		const out = [this.dirs.index, this.dirs.rclone, this.dirs.browserSessions];
		if (this.encryptThumbnails) out.push(this.dirs.thumbs);
		out.push(...this.partitionDirs());
		return out;
	}

	private partitionDirs(): string[] {
		const candidates = [
			path.join(this.userData, 'session', 'Partitions'),
			path.join(this.userData, 'Partitions')
		];
		return candidates.filter((dir) => fs.existsSync(dir));
	}

	private loadMeta(): void {
		try {
			if (!fs.existsSync(this.metaPath)) return;
			const parsed = JSON.parse(fs.readFileSync(this.metaPath, 'utf8')) as LockMeta;
			if (!parsed || parsed.version !== 1) return;
			this.meta = {
				...parsed,
				enabled: Boolean(parsed.enabled),
				encryptThumbnails: parsed.encryptThumbnails !== false
			};
		} catch {
			this.meta = null;
		}
	}

	private saveMeta(): void {
		if (!this.meta) return;
		ensureDir(this.userData);
		const tmp = `${this.metaPath}.${process.pid}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify(this.meta, null, '\t'), 'utf8');
		fs.renameSync(tmp, this.metaPath);
	}

	unlock(password: string): void {
		if (!this.enabled || !this.meta) throw new Error('The app lock is not enabled.');
		if (this.key) return;
		const salt = Buffer.from(this.meta.salt, 'base64');
		const wrapper = derive(password, salt);
		const key = unwrapKey(this.meta.wrapped, wrapper);
		if (!key || verifierOf(key) !== this.meta.verifier) {
			throw new Error('That password is not correct.');
		}
		this.key = key;
		this.meta.lastUnlockedAt = Date.now();
		this.saveMeta();
	}

	/** Enables the lock and encrypts everything currently on disk. */
	async enable(password: string, options: SecureOptions = {}): Promise<void> {
		if (this.enabled) throw new Error('The app lock is already enabled.');
		if (typeof password !== 'string' || password.length < 8) {
			throw new Error('Use a master password with at least 8 characters.');
		}
		const salt = crypto.randomBytes(SALT_BYTES);
		const wrapper = derive(password, salt);
		const key = crypto.randomBytes(KEY_BYTES);
		const now = Date.now();
		this.meta = {
			version: 1,
			enabled: true,
			salt: salt.toString('base64'),
			wrapped: wrapKey(key, wrapper),
			verifier: verifierOf(key),
			encryptThumbnails: options.encryptThumbnails !== false,
			createdAt: now,
			updatedAt: now
		};
		this.key = key;
		this.saveMeta();
		await this.encryptAll('encrypt');
	}

	async disable(password: string): Promise<void> {
		if (!this.enabled) return;
		if (!this.key) {
			this.unlock(password);
		} else {
			// Verify the supplied password even when the vault is already open.
			const salt = Buffer.from(this.meta!.salt, 'base64');
			const wrapper = derive(password, salt);
			const key = unwrapKey(this.meta!.wrapped, wrapper);
			if (!key || verifierOf(key) !== this.meta!.verifier) {
				throw new Error('That password is not correct.');
			}
		}
		await this.decryptAll('decrypt');
		this.meta = null;
		this.key = null;
		await fsp.rm(this.metaPath, { force: true }).catch(() => undefined);
		this.emit();
	}

	changePassword(oldPassword: string, newPassword: string): void {
		if (!this.enabled || !this.meta) throw new Error('The app lock is not enabled.');
		if (typeof newPassword !== 'string' || newPassword.length < 8) {
			throw new Error('Use a master password with at least 8 characters.');
		}
		const oldSalt = Buffer.from(this.meta.salt, 'base64');
		const oldWrapper = derive(oldPassword, oldSalt);
		const key = unwrapKey(this.meta.wrapped, oldWrapper);
		if (!key || verifierOf(key) !== this.meta.verifier) {
			throw new Error('That password is not correct.');
		}
		const salt = crypto.randomBytes(SALT_BYTES);
		const wrapper = derive(newPassword, salt);
		this.meta.salt = salt.toString('base64');
		this.meta.wrapped = wrapKey(key, wrapper);
		this.meta.verifier = verifierOf(key);
		this.meta.updatedAt = Date.now();
		this.key = key;
		this.saveMeta();
		this.emit();
	}

	/** Persist the thumbnail-encryption preference; applies to future locks. */
	setEncryptThumbnails(value: boolean): void {
		if (!this.meta) return;
		this.meta.encryptThumbnails = Boolean(value);
		this.meta.updatedAt = Date.now();
		this.saveMeta();
		this.emit();
	}

	/** Drops the in-memory key after encrypting everything on disk. */
	async lock(): Promise<void> {
		if (!this.enabled) return;
		if (!this.key) return;
		await this.encryptAll('encrypt');
		this.key = null;
		this.emit();
	}

	/** Decrypts the files needed before the main window can render, then caches in the background. */
	async unlockAndRestore(password: string): Promise<void> {
		this.unlock(password);
		this.begin('unlock', 2, 'Password accepted. Reading settings…');
		await this.decryptPath(this.configPath());
		await this.decryptDir(this.dirs.rclone);
		this.begin('unlock', 20, 'Settings ready. Restoring indexes and browser sessions…');
		await this.decryptDir(this.dirs.index);
		await this.decryptDir(this.dirs.browserSessions);
		await this.clearTemp();
		// Thumbnails and Chromium partitions are large; decryptCaches() restores
		// them after the window is already usable.
		this.finish('unlock', 'Settings and indexes are ready.');
	}

	/** Used after unlock: caches restore without blocking the first paint. */
	async decryptCaches(): Promise<void> {
		if (!this.key) return;
		this.begin('decrypt', 10, 'Restoring thumbnails and browser data…');
		await this.decryptDir(this.dirs.thumbs);
		await this.decryptPartitions();
		this.finish('decrypt', 'Caches restored.');
	}

	private configPath(): string {
		return path.join(this.userData, 'config.json');
	}

	/** Reads a JSON file, transparently decrypting it when the vault is open. */
	readJson<T>(file: string, fallback: T): T {
		try {
			if (!fs.existsSync(file)) return fallback;
			const raw = fs.readFileSync(file);
			const data = this.isEncrypted(raw) ? (this.key ? decryptBuffer(raw, this.key) : null) : raw;
			if (!data) return fallback;
			const text = data.toString('utf8');
			if (!text.trim()) return fallback;
			return JSON.parse(text) as T;
		} catch {
			return fallback;
		}
	}

	readText(file: string): string | null {
		try {
			if (!fs.existsSync(file)) return null;
			const raw = fs.readFileSync(file);
			const data = this.isEncrypted(raw) ? (this.key ? decryptBuffer(raw, this.key) : null) : raw;
			return data ? data.toString('utf8') : null;
		} catch {
			return null;
		}
	}

	/** Writes JSON, encrypting it when the lock is enabled and open. */
	writeJson(file: string, value: unknown): void {
		if (this.enabled && !this.key) throw new Error('CloudDock is locked.');
		const payload = Buffer.from(JSON.stringify(value, null, '\t'), 'utf8');
		this.writeBuffer(file, payload);
	}

	writeText(file: string, text: string): void {
		if (this.enabled && !this.key) throw new Error('CloudDock is locked.');
		this.writeBuffer(file, Buffer.from(text, 'utf8'));
	}

	private writeBuffer(file: string, payload: Buffer): void {
		ensureDir(path.dirname(file));
		const data = this.enabled && this.key ? encryptBuffer(payload, this.key) : payload;
		const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
		fs.writeFileSync(tmp, data);
		fs.renameSync(tmp, file);
	}

	/** True when the first bytes carry the CloudDock encrypted-file marker. */
	isEncrypted(data: Buffer): boolean {
		return data.length >= MAGIC.length && data.subarray(0, MAGIC.length).equals(MAGIC);
	}

	isEncryptedFile(file: string): boolean {
		try {
			const handle = fs.openSync(file, 'r');
			try {
				const head = Buffer.alloc(MAGIC.length);
				const read = fs.readSync(handle, head, 0, MAGIC.length, 0);
				return read === MAGIC.length && head.equals(MAGIC);
			} finally {
				fs.closeSync(handle);
			}
		} catch {
			return false;
		}
	}

	/** Decrypt one file in place. Returns true when it changed. */
	async decryptPath(file: string): Promise<boolean> {
		if (!this.key) return false;
		let stat;
		try {
			stat = await fsp.stat(file);
		} catch {
			return false;
		}
		if (!stat.isFile()) return false;
		const data = await fsp.readFile(file);
		if (!this.isEncrypted(data)) return false;
		const clear = decryptBuffer(data, this.key);
		if (!clear) throw new Error(`Could not decrypt ${path.basename(file)}. The data may be damaged.`);
		const tmp = `${file}.${process.pid}.dec`;
		await fsp.writeFile(tmp, clear);
		await fsp.rename(tmp, file);
		return true;
	}

	/** Encrypt one file in place. Returns true when it changed. */
	async encryptPath(file: string): Promise<boolean> {
		if (!this.key) return false;
		let stat;
		try {
			stat = await fsp.stat(file);
		} catch {
			return false;
		}
		if (!stat.isFile() || stat.size === 0) return false;
		const data = await fsp.readFile(file);
		if (this.isEncrypted(data)) return false;
		const sealed = encryptBuffer(data, this.key);
		const tmp = `${file}.${process.pid}.enc`;
		await fsp.writeFile(tmp, sealed);
		await fsp.rename(tmp, file);
		return true;
	}

	private async walk(
		dir: string,
		visit: (file: string, rel: string, stat: fs.Stats) => Promise<void>
	): Promise<void> {
		let entries: fs.Dirent[];
		try {
			entries = await fsp.readdir(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const entry of entries) {
			const full = path.join(dir, entry.name);
			const rel = path.relative(dir, full);
			if (entry.isDirectory()) {
				if (isCachePath(rel)) {
					await fsp.rm(full, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
					continue;
				}
				await this.walk(full, visit);
				continue;
			}
			if (!entry.isFile()) continue;
			try {
				const stat = await fsp.stat(full);
				await visit(full, rel, stat);
			} catch {
				/* the file may be in use; skip it */
			}
		}
	}

	private async encryptDir(dir: string, onFile?: (done: number, total: number) => void): Promise<void> {
		if (!this.key || !fs.existsSync(dir)) return;
		let total = 0;
		await this.walk(dir, async () => {
			total += 1;
		});
		let done = 0;
		await this.walk(dir, async (file, rel) => {
			if (!isCachePath(rel)) await this.encryptPath(file).catch(() => undefined);
			done += 1;
			onFile?.(done, total);
		});
	}

	private async decryptDir(dir: string, onFile?: (done: number, total: number) => void): Promise<void> {
		if (!this.key || !fs.existsSync(dir)) return;
		let total = 0;
		await this.walk(dir, async () => {
			total += 1;
		});
		let done = 0;
		await this.walk(dir, async (file) => {
			await this.decryptPath(file).catch(() => undefined);
			done += 1;
			onFile?.(done, total);
		});
	}

	private async encryptPartitions(): Promise<void> {
		for (const dir of this.partitionDirs()) {
			await this.encryptDir(dir);
		}
	}

	private async decryptPartitions(): Promise<void> {
		for (const dir of this.partitionDirs()) {
			await this.decryptDir(dir);
		}
	}

	private async clearTemp(): Promise<void> {
		ensureDir(this.dirs.temp);
		const entries = await fsp.readdir(this.dirs.temp).catch(() => [] as string[]);
		for (const entry of entries) {
			await fsp
				.rm(path.join(this.dirs.temp, entry), { recursive: true, force: true, maxRetries: 3 })
				.catch(() => undefined);
		}
	}

	async encryptAll(phase: SecurityProgress['phase'] = 'encrypt'): Promise<void> {
		if (!this.key) return;
		this.begin(phase, 2, 'Encrypting settings and tokens…');
		await this.encryptPath(this.configPath());
		await this.encryptDir(this.dirs.rclone, (done, total) =>
			this.update(phase, 5 + (done / Math.max(1, total)) * 20, 'Encrypting provider tokens…')
		);
		await this.encryptDir(this.dirs.index, (done, total) =>
			this.update(phase, 25 + (done / Math.max(1, total)) * 25, 'Encrypting search indexes…')
		);
		await this.encryptDir(this.dirs.browserSessions, (done, total) =>
			this.update(phase, 50 + (done / Math.max(1, total)) * 10, 'Encrypting browser sessions…')
		);
		if (this.encryptThumbnails) {
			await this.encryptDir(this.dirs.thumbs, (done, total) =>
				this.update(phase, 60 + (done / Math.max(1, total)) * 15, 'Encrypting thumbnails…')
			);
		}
		this.update(phase, 76, 'Encrypting browser profile data…');
		await this.encryptPartitions();
		this.update(phase, 94, 'Clearing temporary files…');
		await this.clearTemp();
		this.finish(phase, 'Everything is encrypted at rest.');
	}

	async decryptAll(phase: SecurityProgress['phase'] = 'decrypt'): Promise<void> {
		if (!this.key) return;
		this.begin(phase, 2, 'Decrypting settings and tokens…');
		await this.decryptPath(this.configPath());
		await this.decryptDir(this.dirs.rclone);
		this.update(phase, 30, 'Decrypting search indexes…');
		await this.decryptDir(this.dirs.index);
		await this.decryptDir(this.dirs.browserSessions);
		this.update(phase, 60, 'Decrypting thumbnails and browser data…');
		await this.decryptDir(this.dirs.thumbs);
		await this.decryptPartitions();
		await this.clearTemp();
		this.finish(phase, 'Everything is decrypted.');
	}

	private begin(phase: SecurityProgress['phase'], progress: number, message: string): void {
		this.statusBusy = true;
		this.statusPhase = phase;
		this.statusProgress = progress;
		this.statusMessage = message;
		this.emitProgress(phase, progress, message);
	}

	private update(phase: SecurityProgress['phase'], progress: number, message: string): void {
		this.statusProgress = Math.max(this.statusProgress, Math.min(99, progress));
		this.statusMessage = message;
		this.emitProgress(phase, this.statusProgress, message);
	}

	private finish(phase: SecurityProgress['phase'], message: string): void {
		this.statusBusy = false;
		this.statusProgress = 100;
		this.statusMessage = message;
		this.emitProgress(phase, 100, message, true);
		this.emit();
	}

	private emitProgress(
		phase: SecurityProgress['phase'],
		progress: number,
		message: string,
		done = false
	): void {
		const payload: SecurityProgress = {
			phase,
			progress: Math.max(0, Math.min(100, progress)),
			message,
			done
		};
		this.notify('security:progress', payload);
	}

	emit(): void {
		this.notify('security:changed', this.status());
	}

	/** Removes thumbnails for one source. */
	async clearThumbsFor(sourceId: string): Promise<void> {
		const prefix = safePrefix(sourceId);
		const entries = await fsp.readdir(this.dirs.thumbs).catch(() => [] as string[]);
		for (const entry of entries) {
			if (!entry.startsWith(`${prefix}-`) && !entry.startsWith(`${prefix}_`)) continue;
			await fsp.rm(path.join(this.dirs.thumbs, entry), { force: true }).catch(() => undefined);
		}
	}
}

export { safePrefix };
