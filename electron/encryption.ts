import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Ctx } from './context';
import type { Rclone } from './rclone';
import { joinRemote } from './rclone';
import {
	ENCRYPTED_FOLDER_SUFFIX,
	type EncryptedFolder,
	type Source,
	type VaultInfo
} from '../shared/types';
import { normalizeRel, shortId } from './util';

/**
 * Optional per-source encryption.
 *
 * CloudDock creates a real rclone `crypt` remote that points at a single
 * folder inside the source (the vault). Everything inside that folder gets
 * standard rclone filename/directory encryption, so the provider only ever
 * sees ciphertext. The password is written to the local rclone.conf by rclone
 * itself (obscured); CloudDock keeps only a salted verifier so it can tell a
 * wrong password from a correct one without storing the secret twice.
 */

export type EncryptionFormat = 'marker' | 'standard';

function verifyValue(sourceId: string, password: string): string {
	return crypto.createHash('sha256').update(`${sourceId}\u0000${password}`, 'utf8').digest('hex');
}

/** Remove the provider-side folder marker from the last path segment. */
export function stripFolderMarker(rel: string): string {
	const clean = normalizeRel(rel);
	if (!clean) return clean;
	const index = clean.lastIndexOf('/');
	const head = index >= 0 ? clean.slice(0, index + 1) : '';
	const leaf = clean.slice(index + 1);
	return leaf.endsWith(ENCRYPTED_FOLDER_SUFFIX)
		? `${head}${leaf.slice(0, -ENCRYPTED_FOLDER_SUFFIX.length)}`
		: clean;
}

/** Add the provider-side folder marker to the last path segment. */
export function markFolderPath(rel: string): string {
	const clean = stripFolderMarker(rel);
	if (!clean) return clean;
	const index = clean.lastIndexOf('/');
	const head = index >= 0 ? clean.slice(0, index + 1) : '';
	const leaf = clean.slice(index + 1);
	return `${head}${leaf}${ENCRYPTED_FOLDER_SUFFIX}`;
}

export function encryptionFormat(source: Source): EncryptionFormat {
	return source.encryption?.format === 'marker' ? 'marker' : 'standard';
}

export function folderFormat(source: Source, folder: EncryptedFolder): EncryptionFormat {
	return folder.format === 'marker' || folder.format === 'standard'
		? folder.format
		: encryptionFormat(source);
}

export function vaultName(ctx: Ctx, source: Source): string {
	return stripFolderMarker(
		source.encryption?.vaultPath ||
			ctx.store.data.settings.encryptionVaultName ||
			'CloudDockVault'
	);
}

export function physicalVaultPath(ctx: Ctx, source: Source): string {
	const logical = vaultName(ctx, source);
	return encryptionFormat(source) === 'marker' ? markFolderPath(logical) : logical;
}

export function physicalFolderPath(source: Source, folder: EncryptedFolder): string {
	return folderFormat(source, folder) === 'marker'
		? markFolderPath(folder.path)
		: normalizeRel(folder.path);
}

export interface EncryptedRoot {
	logical: string;
	physical: string;
	format: EncryptionFormat;
	isVault: boolean;
	createdAt: number;
}

/** Vault and encrypted-folder roots, with their logical and provider paths. */
export function encryptedRoots(ctx: Ctx, source: Source): EncryptedRoot[] {
	if (!source.encryption?.enabled) return [];
	const roots: EncryptedRoot[] = [
		{
			logical: vaultName(ctx, source),
			physical: physicalVaultPath(ctx, source),
			format: encryptionFormat(source),
			isVault: true,
			createdAt: source.encryption.createdAt ?? source.createdAt
		}
	];
	for (const folder of source.encryption.folders ?? []) {
		roots.push({
			logical: normalizeRel(folder.path),
			physical: physicalFolderPath(source, folder),
			format: folderFormat(source, folder),
			isVault: false,
			createdAt: folder.createdAt
		});
	}
	return roots;
}

export class EncryptionService {
	private unlocked = new Set<string>();
	private counted = new Map<string, { at: number; files: number; bytes: number }>();
	private creating = new Map<string, Promise<VaultInfo>>();
	private creatingFolder = new Map<string, Promise<EncryptedFolder>>();

	constructor(private ctx: Ctx, private rclone: Rclone) {}

	/** This session's unlock state is never written to disk. */
	isUnlocked(source: Source): boolean {
		return Boolean(source.encryption?.enabled && this.unlocked.has(source.id));
	}

	private static cleanPath(rel: string): string {
		return rel.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
	}

	/** The encrypted folder that contains `rel`, if any. */
	folderFor(source: Source, rel: string): EncryptedFolder | undefined {
		if (!source.encryption?.enabled) return undefined;
		const clean = EncryptionService.cleanPath(rel).toLowerCase();
		let best: EncryptedFolder | undefined;
		for (const folder of source.encryption.folders ?? []) {
			const base = EncryptionService.cleanPath(folder.path).toLowerCase();
			if (!base) continue;
			if (clean === base || clean.startsWith(`${base}/`)) {
				if (!best || base.length > EncryptionService.cleanPath(best.path).length) best = folder;
			}
		}
		return best;
	}

	isVaultPath(source: Source, rel: string): boolean {
		if (!source.encryption?.enabled) return false;
		const clean = EncryptionService.cleanPath(rel).toLowerCase();
		const vault = vaultName(this.ctx, source).toLowerCase();
		return clean === vault || clean.startsWith(`${vault}/`);
	}

	isEncryptedFolderPath(source: Source, rel: string): boolean {
		return Boolean(this.folderFor(source, rel));
	}

	/** Logical and provider paths for the vault and encrypted folders. */
	roots(source: Source): EncryptedRoot[] {
		return encryptedRoots(this.ctx, source);
	}

	/** True for the vault root or an encrypted-folder root (not a child). */
	isEncryptedRoot(source: Source, rel: string): boolean {
		const clean = EncryptionService.cleanPath(rel).toLowerCase();
		return this.roots(source).some((root) => root.logical.toLowerCase() === clean);
	}

	/** True for vault paths and folders encrypted in place. */
	isEncryptedPath(source: Source, rel: string): boolean {
		return this.isVaultPath(source, rel) || this.isEncryptedFolderPath(source, rel);
	}

	/** Path inside the crypt remote, with the vault/folder prefix removed. */
	innerPath(source: Source, rel: string): string {
		const clean = EncryptionService.cleanPath(rel);
		if (this.isVaultPath(source, clean)) {
			const vault = vaultName(this.ctx, source);
			if (clean.toLowerCase() === vault.toLowerCase()) return '';
			if (clean.toLowerCase().startsWith(`${vault.toLowerCase()}/`)) {
				return clean.slice(vault.length + 1);
			}
			return clean;
		}
		const folder = this.folderFor(source, clean);
		if (folder) {
			const base = EncryptionService.cleanPath(folder.path);
			if (clean.toLowerCase() === base.toLowerCase()) return '';
			if (clean.toLowerCase().startsWith(`${base.toLowerCase()}/`)) {
				return clean.slice(base.length + 1);
			}
		}
		return clean;
	}

	/** rclone remote:path used for a vault or encrypted-folder path. */
	cryptRoot(source: Source, rel = ''): string {
		const encryption = source.encryption;
		if (!encryption?.enabled || !encryption.cryptRemote) {
			throw new Error('This location has no encryption vault.');
		}
		if (!this.unlocked.has(source.id)) {
			throw new Error('The encryption vault is locked. Unlock it to read or write encrypted files.');
		}
		const folder = this.isVaultPath(source, rel) ? undefined : this.folderFor(source, rel);
		const remote = folder ? folder.cryptRemote : encryption.cryptRemote;
		const inner = this.innerPath(source, rel);
		return inner ? `${remote}:${inner}` : `${remote}:`;
	}

	/** rclone remote:path for ordinary (plain) source paths. */
	plainPath(source: Source, rel = ''): string {
		return source.kind === 'local'
			? path.join(source.root, rel.split('/').join(path.sep))
			: joinRemote(source.root, rel);
	}

	async info(source: Source): Promise<VaultInfo> {
		const encryption = source.encryption;
		const pathValue = vaultName(this.ctx, source);
		const info: VaultInfo = {
			sourceId: source.id,
			enabled: Boolean(encryption?.enabled),
			locked: Boolean(encryption?.enabled) && !this.unlocked.has(source.id),
			remote: encryption?.cryptRemote,
			path: pathValue,
			files: 0,
			bytes: 0
		};
		if (!encryption?.enabled || info.locked) {
			const cached = this.counted.get(source.id);
			if (cached) {
				info.files = cached.files;
				info.bytes = cached.bytes;
			}
			return info;
		}
		const cached = this.counted.get(source.id);
		if (cached && Date.now() - cached.at < 20_000) {
			info.files = cached.files;
			info.bytes = cached.bytes;
			return info;
		}
		try {
			const rows = await this.rclone.list(`${encryption.cryptRemote}:`);
			info.files = rows.filter((row) => !row.isDir).length;
			info.bytes = rows.reduce((sum, row) => sum + (row.isDir ? 0 : row.size), 0);
			this.counted.set(source.id, { at: Date.now(), files: info.files, bytes: info.bytes });
		} catch {
			/* count is cosmetic */
		}
		return info;
	}

	async create(source: Source, password: string, vaultPath?: string): Promise<VaultInfo> {
		// Double-clicking Create must never leave two crypt remotes behind.
		const pending = this.creating.get(source.id);
		if (pending) return pending;
		const task = this.createVault(source, password, vaultPath);
		this.creating.set(source.id, task);
		try {
			return await task;
		} finally {
			if (this.creating.get(source.id) === task) this.creating.delete(source.id);
		}
	}

	private async createVault(source: Source, password: string, vaultPath?: string): Promise<VaultInfo> {
		if (source.encryption?.enabled) throw new Error('This location already has an encryption vault.');
		const secret = String(password ?? '');
		if (secret.length < 8) throw new Error('Use at least 8 characters for the vault password.');
		const folder = stripFolderMarker(
			(vaultPath || this.ctx.store.data.settings.encryptionVaultName || 'CloudDockVault')
				.replace(/\\/g, '/')
				.replace(/^\/+|\/+$/g, '')
		);
		if (!folder || folder.includes('..')) throw new Error('Choose a simple vault folder name.');
		// New vaults are recognizable on the provider: the folder is marked
		// with `_clouddockenc` and files keep a `.clouddockenc` suffix.
		const format: EncryptionFormat = 'marker';
		const physical = markFolderPath(folder);
		const remote = shortId('cdcrypt_');
		const salt = crypto.randomBytes(18).toString('base64url');
		await this.rclone.ensure();
		if (source.kind === 'local') {
			await fsp.mkdir(path.join(source.root, physical.split('/').join(path.sep)), { recursive: true });
			await this.rclone.createCryptRemote(
				remote,
				path.join(source.root, physical.split('/').join(path.sep)),
				secret,
				salt,
				format
			);
		} else {
			await this.rclone.mkdir(joinRemote(source.root, physical)).catch(() => undefined);
			await this.rclone.createCryptRemote(remote, joinRemote(source.root, physical), secret, salt, format);
		}
		source.encryption = {
			enabled: true,
			cryptRemote: remote,
			vaultPath: folder,
			format,
			folders: [],
			verify: verifyValue(source.id, secret),
			createdAt: Date.now(),
			lastUnlockedAt: Date.now(),
			unlocked: false
		};
		if (!source.indexRules) source.indexRules = { skipHidden: true };
		this.unlocked.add(source.id);
		this.counted.delete(source.id);
		this.ctx.store.save();
		return this.info(source);
	}

	async unlock(source: Source, password: string): Promise<VaultInfo> {
		const encryption = source.encryption;
		if (!encryption?.enabled || !encryption.cryptRemote) {
			throw new Error('This location has no encryption vault.');
		}
		if (encryption.verify && verifyValue(source.id, String(password ?? '')) !== encryption.verify) {
			throw new Error('That vault password is not correct.');
		}
		const config = await this.rclone.configShow(encryption.cryptRemote).catch(() => '');
		if (!config.includes('type = crypt')) {
			throw new Error(
				'The crypt configuration for this vault is missing from rclone.conf. Restore a backup that contains the rclone folder.'
			);
		}
		this.unlocked.add(source.id);
		encryption.lastUnlockedAt = Date.now();
		this.ctx.store.save();
		return this.info(source);
	}

	lock(source: Source): void {
		this.unlocked.delete(source.id);
		this.counted.delete(source.id);
	}

	/**
	 * Make sure a folder is encrypted in place, reusing an existing folder
	 * crypt when one is already configured. The folder crypt copies the
	 * vault's obscured password, so both stay readable with one password.
	 */
	async ensureFolder(source: Source, rel: string): Promise<EncryptedFolder> {
		const key = `${source.id}\u0000${EncryptionService.cleanPath(rel).toLowerCase()}`;
		const pending = this.creatingFolder.get(key);
		if (pending) return pending;
		const task = this.ensureFolderInner(source, rel);
		this.creatingFolder.set(key, task);
		try {
			return await task;
		} finally {
			if (this.creatingFolder.get(key) === task) this.creatingFolder.delete(key);
		}
	}

	private async ensureFolderInner(source: Source, rel: string): Promise<EncryptedFolder> {
		const encryption = source.encryption;
		if (!encryption?.enabled || !encryption.cryptRemote) {
			throw new Error('Create an encryption vault for this location first.');
		}
		if (!this.unlocked.has(source.id)) {
			throw new Error('The encryption vault is locked. Unlock it before encrypting this folder.');
		}
		const clean = stripFolderMarker(EncryptionService.cleanPath(rel));
		if (!clean) throw new Error('Open a folder before choosing “Encrypt in this folder”.');
		if (clean.split('/').some((part) => part === '..' || part === '.')) {
			throw new Error('Choose a folder inside this location.');
		}
		if (this.isVaultPath(source, clean)) {
			throw new Error('This folder is already inside the encryption vault.');
		}
		const existing = this.folderFor(source, clean);
		if (existing) return existing;

		// New folders use the visible marker. A folder that already contains
		// plain files keeps rclone's standard encryption so its existing data
		// stays readable.
		let format: EncryptionFormat = encryptionFormat(source);
		let physical = clean;
		if (format === 'marker') {
			physical = markFolderPath(clean);
			if (source.kind === 'local') {
				const plain = path.join(source.root, clean.split('/').join(path.sep));
				const marked = path.join(source.root, physical.split('/').join(path.sep));
				if (!fs.existsSync(marked)) {
					const stat = await fsp.stat(plain).catch(() => null);
					if (stat?.isDirectory()) {
						const contents = await fsp.readdir(plain).catch(() => []);
						if (contents.length > 0) {
							format = 'standard';
							physical = clean;
						} else {
							await fsp.rmdir(plain).catch(() => undefined);
							await fsp.mkdir(marked, { recursive: true });
						}
					} else {
						await fsp.mkdir(marked, { recursive: true });
					}
				}
			} else {
				const markedSpec = joinRemote(source.root, physical);
				const markedStat = await this.rclone.stat(markedSpec).catch(() => null);
				if (!markedStat) {
					const plainSpec = joinRemote(source.root, clean);
					const plainRows = await this.rclone.list(plainSpec).catch(() => []);
					if (plainRows.length > 0) {
						format = 'standard';
						physical = clean;
					} else {
						await this.rclone.deletePath(plainSpec, true).catch(() => undefined);
						await this.rclone.mkdir(markedSpec).catch(() => undefined);
					}
				}
			}
		}

		const remote = shortId('cdcrypt_');
		const target =
			source.kind === 'local'
				? path.join(source.root, physical.split('/').join(path.sep))
				: joinRemote(source.root, physical);
		await this.rclone.cloneCryptRemote(encryption.cryptRemote, remote, target, format);
		const folder: EncryptedFolder = {
			path: clean,
			cryptRemote: remote,
			createdAt: Date.now(),
			format
		};
		encryption.folders = [...(encryption.folders ?? []), folder];
		this.ctx.store.save();
		return folder;
	}

	/** Stop encrypting a folder in place. Ciphertext is left untouched. */
	async removeFolder(source: Source, rel: string): Promise<void> {
		const folder = this.folderFor(source, rel);
		if (!folder) return;
		const base = EncryptionService.cleanPath(folder.path);
		if (EncryptionService.cleanPath(rel).toLowerCase() !== base.toLowerCase()) {
			throw new Error('Choose the encrypted folder itself, not a subfolder.');
		}
		if (folder.cryptRemote) await this.rclone.deleteRemote(folder.cryptRemote);
		source.encryption!.folders = (source.encryption!.folders ?? []).filter(
			(item) => item.cryptRemote !== folder.cryptRemote
		);
		this.ctx.store.save();
	}

	async changePassword(source: Source, oldPassword: string, newPassword: string): Promise<void> {
		const encryption = source.encryption;
		if (!encryption?.enabled || !encryption.cryptRemote) throw new Error('No encryption vault on this location.');
		if (encryption.verify && verifyValue(source.id, oldPassword) !== encryption.verify) {
			throw new Error('The current vault password is not correct.');
		}
		if (String(newPassword).length < 8) throw new Error('Use at least 8 characters for the new password.');
		await this.rclone.configPassword(encryption.cryptRemote, 'password', String(newPassword));
		encryption.verify = verifyValue(source.id, String(newPassword));
		encryption.lastUnlockedAt = Date.now();
		this.unlocked.add(source.id);
		this.ctx.store.save();
	}

	/** Best effort: remove the encrypted vault and folder crypts from the provider. */
	async destroy(source: Source): Promise<void> {
		if (!source.encryption?.enabled) return;
		const folder = physicalVaultPath(this.ctx, source);
		try {
			if (source.kind === 'local') {
				const full = path.join(source.root, folder.split('/').join(path.sep));
				if (fs.existsSync(full)) await fsp.rm(full, { recursive: true, force: true });
			} else {
				await this.rclone.deletePath(joinRemote(source.root, folder), true);
			}
		} catch {
			/* the user may have already removed it */
		}
		for (const encrypted of source.encryption.folders ?? []) {
			try {
				const physical = physicalFolderPath(source, encrypted);
				if (source.kind === 'local') {
					const full = path.join(source.root, physical.split('/').join(path.sep));
					if (fs.existsSync(full)) await fsp.rm(full, { recursive: true, force: true });
				} else {
					await this.rclone.deletePath(joinRemote(source.root, physical), true);
				}
			} catch {
				/* keep going so every crypt remote is removed */
			}
			if (encrypted.cryptRemote) await this.rclone.deleteRemote(encrypted.cryptRemote);
		}
		if (source.encryption.cryptRemote) await this.rclone.deleteRemote(source.encryption.cryptRemote);
		source.encryption = undefined;
		this.unlocked.delete(source.id);
		this.counted.delete(source.id);
		this.ctx.store.save();
	}
}
