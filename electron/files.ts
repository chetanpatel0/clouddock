import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { dialog, shell } from 'electron';
import type { Ctx } from './context';
import type { IndexService } from './indexer';
import type { ThumbService } from './thumbs';
import { mediaUrl } from './thumbs';
import type { TransferService } from './transfers';
import type { Rclone } from './rclone';
import { joinRemote } from './rclone';
import type { EncryptedRoot, EncryptionService } from './encryption';
import type {
	DeleteResult,
	FileEntry,
	FileRef,
	FileTransferRequest,
	IndexRecord,
	PreviewResult,
	Source,
	TextFileResult,
	TransferJob,
	UploadOptions,
	WriteTextResult
} from '../shared/types';
import { IMAGE_EXTENSIONS, TEXT_EXTENSIONS, VIDEO_EXTENSIONS } from '../shared/providers';
import { errMessage, normalizeRel, sanitizeName } from './util';

interface CacheEntry {
	at: number;
	entries: FileEntry[];
}

const PREVIEW_LIMITS: Record<string, number> = {
	image: 60 * 1024 * 1024,
	video: 300 * 1024 * 1024,
	audio: 120 * 1024 * 1024,
	pdf: 120 * 1024 * 1024,
	text: 2 * 1024 * 1024
};

const EDIT_LIMIT = 8 * 1024 * 1024;

function extOf(name: string): string {
	return name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
}

function isTextName(name: string): boolean {
	const ext = extOf(name);
	return TEXT_EXTENSIONS.includes(ext) || !ext;
}

export class FileService {
	private cloudCache = new Map<string, CacheEntry>();

	constructor(
		private ctx: Ctx,
		private rclone: Rclone,
		private indexer: IndexService,
		private thumbs: ThumbService,
		private transfers: TransferService,
		private encryption: EncryptionService,
		private onChanged?: (sourceId: string, path?: string) => void
	) {}

	source(id: string): Source {
		const source = this.ctx.store.data.sources.find((item) => item.id === id);
		if (!source) throw new Error('Source not found.');
		return source;
	}

	invalidate(sourceId: string): void {
		for (const key of [...this.cloudCache.keys()]) {
			if (key.startsWith(`${sourceId}:`)) this.cloudCache.delete(key);
		}
	}

	private isRemote(source: Source, rel: string): boolean {
		return source.kind === 'cloud' || this.encryption.isEncryptedPath(source, rel);
	}

	/** rclone spec (or local absolute path) for one source-relative path. */
	private spec(source: Source, rel: string): string {
		if (this.encryption.isEncryptedPath(source, rel)) return this.encryption.cryptRoot(source, rel);
		if (source.kind === 'cloud') return joinRemote(source.root, rel);
		return this.indexer.localPath(source, rel);
	}

	private async isDirectory(source: Source, rel: string): Promise<boolean> {
		if (source.kind === 'local' && !this.encryption.isEncryptedPath(source, rel)) {
			try {
				return (await fsp.stat(this.indexer.localPath(source, rel))).isDirectory();
			} catch {
				return false;
			}
		}
		return Boolean((await this.rclone.stat(this.spec(source, rel)))?.isDir);
	}

	async list(sourceId: string, rel: string): Promise<FileEntry[]> {
		const source = this.source(sourceId);
		const clean = normalizeRel(rel);
		const inVault = this.encryption.isVaultPath(source, clean);
		const encryptedFolder = inVault ? undefined : this.encryption.folderFor(source, clean);

		if (inVault || encryptedFolder) {
			const rows = await this.rclone.list(this.encryption.cryptRoot(source, clean));
			const base = clean;
			const entries: FileEntry[] = rows.map((row) => {
				const inner = `${base}/${normalizeRel(row.path)}`;
				return {
					name: row.name,
					path: inner,
					isDir: row.isDir,
					size: row.isDir ? 0 : row.size,
					modified: row.modified,
					ext: row.ext,
					sourceId: source.id,
					sourceName: source.name,
					isCloud: source.kind === 'cloud',
					isVault: inVault,
					encrypted: true
				};
			});
			entries.sort((a, b) => {
				if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
				return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
			});
			return entries;
		}

		// Encrypted roots are hidden on the provider and shown under their
		// logical names here. Standard vaults were always hidden; marker
		// folders also carry a `_clouddockenc` suffix on disk.
		const parent = clean.toLowerCase();
		const roots = this.encryption.roots(source).filter((root) => {
			const index = root.logical.lastIndexOf('/');
			const rootParent = index >= 0 ? root.logical.slice(0, index) : '';
			return rootParent.toLowerCase() === parent;
		});
		const rootByPhysical = new Map(
			roots.map((root) => [root.physical.toLowerCase(), root] as const)
		);
		const hidden = new Set(
			roots
				.filter((root) => root.isVault || root.format === 'marker')
				.map((root) => root.physical.toLowerCase())
		);
		const addRootEntries = (entries: FileEntry[]) => {
			for (const root of roots) {
				if (!root.isVault && root.format !== 'marker') continue;
				if (entries.some((entry) => entry.path.toLowerCase() === root.logical.toLowerCase())) {
					continue;
				}
				entries.push(this.rootEntry(source, root));
			}
		};

		if (source.kind === 'local') {
			const full = this.indexer.localPath(source, clean);
			const dirents = await fsp.readdir(full, { withFileTypes: true });
			const visible = dirents.filter((entry) => {
				if (entry.isSymbolicLink()) return false;
				const relPath = clean ? `${clean}/${entry.name}` : entry.name;
				return !(entry.isDirectory() && hidden.has(relPath.toLowerCase()));
			});
			const entries: FileEntry[] = [];
			const chunk = 40;
			for (let i = 0; i < visible.length; i += chunk) {
				const batch = visible.slice(i, i + chunk);
				const results = await Promise.all(
					batch.map(async (entry): Promise<FileEntry | null> => {
						const relPath = clean ? `${clean}/${entry.name}` : entry.name;
						try {
							const stat = await fsp.stat(path.join(full, entry.name));
							const name = entry.name;
							const root = stat.isDirectory()
								? rootByPhysical.get(relPath.toLowerCase())
								: undefined;
							const encrypted = Boolean(root && !root.isVault);
							return {
								name,
								path: relPath,
								isDir: stat.isDirectory(),
								size: stat.isDirectory() ? 0 : stat.size,
								modified: stat.mtimeMs,
								ext: stat.isDirectory() ? '' : extOf(name),
								sourceId: source.id,
								sourceName: source.name,
								isCloud: false,
								encrypted: encrypted || undefined
							};
						} catch {
							return null;
						}
					})
				);
				for (const result of results) if (result) entries.push(result);
			}
			addRootEntries(entries);
			entries.sort((a, b) => {
				if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
				return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
			});
			return entries;
		}

		const cacheKey = `${source.id}:${clean}`;
		const cached = this.cloudCache.get(cacheKey);
		if (cached && Date.now() - cached.at < 2_000) return cached.entries;
		const rows = await this.rclone.list(joinRemote(source.root, clean));
		const entries: FileEntry[] = rows
			.filter((row) => {
				if (!row.isDir) return true;
				const relPath = clean ? `${clean}/${normalizeRel(row.path)}` : normalizeRel(row.path);
				return !hidden.has(relPath.toLowerCase());
			})
			.map((row) => {
				const relPath = clean ? `${clean}/${normalizeRel(row.path)}` : normalizeRel(row.path);
				const root = row.isDir ? rootByPhysical.get(relPath.toLowerCase()) : undefined;
				const encrypted = Boolean(root && !root.isVault);
				return {
					name: row.name,
					path: relPath,
					isDir: row.isDir,
					size: row.isDir ? 0 : row.size,
					modified: row.modified,
					ext: row.ext,
					sourceId: source.id,
					sourceName: source.name,
					isCloud: true,
					encrypted: encrypted || undefined
				};
			});
		addRootEntries(entries);
		entries.sort((a, b) => {
			if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
			return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
		});
		this.cloudCache.set(cacheKey, { at: Date.now(), entries });
		return entries;
	}

	private rootEntry(source: Source, root: EncryptedRoot): FileEntry {
		return {
			name: root.logical.split('/').pop() ?? root.logical,
			path: root.logical,
			isDir: true,
			size: 0,
			modified: root.createdAt,
			ext: '',
			sourceId: source.id,
			sourceName: source.name,
			isCloud: source.kind === 'cloud',
			isVault: root.isVault,
			encrypted: true
		};
	}

	async thumb(sourceId: string, rel: string): Promise<string | null> {
		const source = this.source(sourceId);
		const clean = normalizeRel(rel);
		if (this.encryption.isEncryptedPath(source, clean)) {
			const ext = extOf(clean);
			if (!IMAGE_EXTENSIONS.includes(ext) && !VIDEO_EXTENSIONS.includes(ext)) return null;
			const temp = await this.cachedRemoteFile(source, clean, 'thumbs');
			return this.thumbs.getFromFile(temp, `${source.id}:${clean}`);
		}
		if (source.kind === 'cloud') return null;
		return this.thumbs.get(source, clean);
	}

	async preview(sourceId: string, rel: string): Promise<PreviewResult> {
		const source = this.source(sourceId);
		const clean = normalizeRel(rel);
		const name = clean.split('/').pop() ?? clean;
		const ext = extOf(name);
		const kind = this.kindFor(ext);

		if (!this.isRemote(source, clean)) {
			const full = this.indexer.localPath(source, clean);
			const stat = await fsp.stat(full);
			const result = await this.previewFromFile(full, name, ext, kind, stat.size);
			if (result.kind === 'text') result.editable = isTextName(name) && stat.size <= EDIT_LIMIT;
			return result;
		}

		const remote = this.spec(source, clean);
		const stat = await this.rclone.stat(remote);
		if (!stat) throw new Error('File not found.');
		const size = stat.size;
		const limit = PREVIEW_LIMITS[kind] ?? 0;
		if (!limit || size > limit) {
			return {
				kind: 'none',
				name,
				size,
				ext,
				note:
					kind === 'none'
						? 'No inline preview for this file type.'
						: `This file is ${formatSize(size)}. Preview limit is ${formatSize(limit)} — download or open it externally.`
			};
		}
		const temp = await this.downloadToTemp(source, clean, 'preview');
		if (kind === 'text') {
			const buffer = await fsp.readFile(temp);
			const result = textPreview(buffer, name, ext, size, 256 * 1024);
			result.tempPath = temp;
			result.editable = isTextName(name) && size <= EDIT_LIMIT;
			return result;
		}
		return {
			kind: kind === 'none' ? 'none' : (kind as PreviewResult['kind']),
			url: kind === 'none' ? undefined : mediaUrl(temp),
			name,
			size,
			ext,
			note: kind === 'none' ? 'No inline preview for this file type.' : undefined
		};
	}

	private kindFor(ext: string): 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'none' {
		if (IMAGE_EXTENSIONS.includes(ext)) return 'image';
		if (VIDEO_EXTENSIONS.includes(ext)) return 'video';
		if (['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma', 'opus', 'aiff'].includes(ext)) return 'audio';
		if (ext === 'pdf') return 'pdf';
		if (TEXT_EXTENSIONS.includes(ext) || !ext) return 'text';
		return 'none';
	}

	private async previewFromFile(
		full: string,
		name: string,
		ext: string,
		kind: string,
		size: number
	): Promise<PreviewResult> {
		if (kind === 'text') {
			const length = Math.min(size, 256 * 1024);
			const handle = await fsp.open(full, 'r');
			try {
				const buffer = Buffer.alloc(length);
				await handle.read(buffer, 0, length, 0);
				return textPreview(buffer, name, ext, size, 256 * 1024);
			} finally {
				await handle.close();
			}
		}
		if (kind === 'none') {
			return { kind: 'none', name, size, ext, note: 'No inline preview for this file type.' };
		}
		return { kind: kind as PreviewResult['kind'], url: mediaUrl(full), name, size, ext };
	}

	async open(sourceId: string, rel: string): Promise<void> {
		const source = this.source(sourceId);
		const clean = normalizeRel(rel);
		if (!this.isRemote(source, clean)) {
			const error = await shell.openPath(this.indexer.localPath(source, clean));
			if (error) throw new Error(error);
			return;
		}
		const temp = await this.downloadToTemp(source, clean, 'open');
		const error = await shell.openPath(temp);
		if (error) throw new Error(error);
	}

	async reveal(sourceId: string, rel: string): Promise<void> {
		const source = this.source(sourceId);
		const clean = normalizeRel(rel);
		if (!this.isRemote(source, clean)) {
			shell.showItemInFolder(this.indexer.localPath(source, clean));
			return;
		}
		const temp = await this.downloadToTemp(source, clean, 'open');
		shell.showItemInFolder(temp);
	}

	async openLocation(sourceId: string, rel: string): Promise<void> {
		const source = this.source(sourceId);
		const clean = normalizeRel(rel);
		if (source.kind === 'local' && !this.encryption.isEncryptedPath(source, clean)) {
			const full = this.indexer.localPath(source, clean);
			const stat = await fsp.stat(full).catch(() => null);
			if (stat?.isDirectory()) {
				const error = await shell.openPath(full);
				if (error) throw new Error(error);
			} else {
				shell.showItemInFolder(full);
			}
			return;
		}
		await this.open(sourceId, clean);
	}

	/** Download to a stable cache file inside CloudDockData/temp. */
	private async downloadToTemp(source: Source, rel: string, area: string): Promise<string> {
		const name = rel.split('/').pop() ?? 'file';
		const dir = path.join(
			this.ctx.dirs.temp,
			area,
			crypto.createHash('sha1').update(`${source.id}:${rel}`).digest('hex').slice(0, 18)
		);
		await fsp.mkdir(dir, { recursive: true });
		const target = path.join(dir, sanitizeName(name));
		if (!fs.existsSync(target)) {
			const result = await this.rclone.run(['copyto', this.spec(source, rel), target], {
				timeoutMs: 30 * 60_000
			});
			if (result.code !== 0) throw new Error('Could not download this file.');
		}
		return target;
	}

	private async cachedRemoteFile(source: Source, rel: string, area: string): Promise<string> {
		return this.downloadToTemp(source, rel, area);
	}

	async rename(sourceId: string, rel: string, newName: string): Promise<string> {
		const source = this.source(sourceId);
		const clean = normalizeRel(rel);
		const trimmed = newName.trim();
		if (!trimmed || /[<>:"/\\|?*\x00-\x1f]/.test(trimmed) || trimmed === '.' || trimmed === '..') {
			throw new Error('That name contains characters Windows does not allow.');
		}
		if (this.encryption.isEncryptedRoot(source, clean)) {
			throw new Error(
				'Encrypted folders cannot be renamed from CloudDock. Rename the provider folder only if you also update the vault, or move its files through Files.'
			);
		}
		const parent = clean.includes('/') ? clean.slice(0, clean.lastIndexOf('/')) : '';
		const newRel = parent ? `${parent}/${trimmed}` : trimmed;
		if (this.encryption.isEncryptedPath(source, clean)) {
			await this.rclone.moveTo(this.spec(source, clean), this.spec(source, newRel));
			return newRel;
		}
		if (source.kind === 'local') {
			const from = this.indexer.localPath(source, clean);
			const to = this.indexer.localPath(source, newRel);
			await fsp.rename(from, to);
		} else {
			await this.rclone.moveTo(joinRemote(source.root, clean), joinRemote(source.root, newRel));
			this.invalidate(source.id);
		}
		await this.patchIndex(source, (records) => {
			const oldPrefix = `${clean}`;
			let changed = false;
			for (const record of records) {
				if (record.p === oldPrefix) {
					record.p = newRel;
					record.n = trimmed;
					changed = true;
				} else if (record.p.startsWith(`${oldPrefix}/`)) {
					record.p = `${newRel}${record.p.slice(oldPrefix.length)}`;
					changed = true;
				}
			}
			return changed;
		});
		this.indexer.noteChange(source.id);
		this.onChanged?.(source.id, parent);
		return newRel;
	}

	async mkdir(sourceId: string, rel: string, name: string): Promise<void> {
		const source = this.source(sourceId);
		const trimmed = name.trim();
		if (!trimmed || /[<>:"/\\|?*\x00-\x1f]/.test(trimmed) || trimmed === '.' || trimmed === '..') {
			throw new Error('That folder name contains characters Windows does not allow.');
		}
		const parent = normalizeRel(rel);
		const newRel = parent ? `${parent}/${trimmed}` : trimmed;
		if (this.encryption.isEncryptedPath(source, newRel)) {
			await this.rclone.mkdir(this.spec(source, newRel));
			return;
		}
		if (source.kind === 'local') {
			await fsp.mkdir(this.indexer.localPath(source, newRel));
		} else {
			await this.rclone.mkdir(joinRemote(source.root, newRel));
			this.invalidate(source.id);
		}
		this.indexer.noteChange(source.id);
		this.onChanged?.(source.id, parent);
	}

	async remove(items: FileRef[]): Promise<DeleteResult> {
		if (!Array.isArray(items) || items.length === 0) return { deleted: 0, errors: [] };
		const result: DeleteResult = { deleted: 0, errors: [] };
		for (const item of items.slice(0, 500)) {
			try {
				const source = this.source(item.sourceId);
				const rel = normalizeRel(item.path);
				const parent = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
				if (this.encryption.isEncryptedPath(source, rel)) {
					await this.rclone.deletePath(this.spec(source, rel), Boolean(item.isDir));
					this.onChanged?.(source.id, parent);
					result.deleted += 1;
					continue;
				}
				if (source.kind === 'local') {
					const full = this.indexer.localPath(source, rel);
					await shell.trashItem(full);
				} else {
					await this.rclone.deletePath(joinRemote(source.root, rel), Boolean(item.isDir));
					this.invalidate(source.id);
				}
				await this.patchIndex(source, (records) => {
					const before = records.length;
					for (let i = records.length - 1; i >= 0; i -= 1) {
						if (records[i].p === rel || records[i].p.startsWith(`${rel}/`)) records.splice(i, 1);
					}
					return records.length !== before;
				});
				this.indexer.noteChange(source.id);
				this.onChanged?.(source.id, parent);
				result.deleted += 1;
			} catch (error) {
				result.errors.push(`${item.path}: ${errMessage(error)}`);
			}
		}
		return result;
	}

	async download(sourceId: string, rel: string): Promise<TransferJob | null> {
		const source = this.source(sourceId);
		const clean = normalizeRel(rel);
		const name = clean.split('/').pop() || source.name;
		const dir = await this.isDirectory(source, clean);
		if (dir) {
			const chosen = this.ctx.win
				? await dialog.showOpenDialog(this.ctx.win, {
						title: 'Save folder to…',
						properties: ['openDirectory', 'createDirectory']
					})
				: await dialog.showOpenDialog({ title: 'Save folder to…', properties: ['openDirectory'] });
			if (chosen.canceled || !chosen.filePaths[0]) return null;
			if (source.kind === 'local' && !this.encryption.isEncryptedPath(source, clean)) {
				const full = this.indexer.localPath(source, clean);
				const target = await this.uniqueTarget(chosen.filePaths[0], name);
				return this.transfers.localCopy(source, full, target);
			}
			return this.transfers.cloudDownloadFolder(source, clean, chosen.filePaths[0]);
		}
		const options = {
			title: 'Save a copy',
			defaultPath: path.join(process.env.USERPROFILE ?? this.ctx.userData, name)
		};
		const chosen = this.ctx.win
			? await dialog.showSaveDialog(this.ctx.win, options)
			: await dialog.showSaveDialog(options);
		if (chosen.canceled || !chosen.filePath) return null;
		if (source.kind === 'local' && !this.encryption.isEncryptedPath(source, clean)) {
			const full = this.indexer.localPath(source, clean);
			return this.transfers.localCopy(source, full, chosen.filePath);
		}
		return this.transfers.cloudDownload(source, clean, chosen.filePath);
	}

	async upload(sourceId: string, rel: string, options: UploadOptions = {}): Promise<TransferJob[]> {
		const source = this.source(sourceId);
		const dialogOptions: Electron.OpenDialogOptions = options.folder
			? { title: 'Upload a folder', properties: ['openDirectory'] }
			: { title: 'Upload files', properties: ['openFile', 'multiSelections'] };
		const chosen = this.ctx.win
			? await dialog.showOpenDialog(this.ctx.win, dialogOptions)
			: await dialog.showOpenDialog(dialogOptions);
		if (chosen.canceled || chosen.filePaths.length === 0) return [];
		return this.uploadPaths(source, normalizeRel(rel), chosen.filePaths, options);
	}

	async uploadFiles(
		sourceId: string,
		rel: string,
		localPaths: string[],
		options: UploadOptions = {}
	): Promise<TransferJob[]> {
		const source = this.source(sourceId);
		return this.uploadPaths(source, normalizeRel(rel), localPaths, options);
	}

	async importPaths(
		sourceId: string,
		rel: string,
		localPaths: string[],
		options: UploadOptions = {}
	): Promise<TransferJob[]> {
		return this.uploadFiles(sourceId, rel, localPaths, options);
	}

	private async uploadPaths(
		source: Source,
		rel: string,
		localPaths: string[],
		options: UploadOptions
	): Promise<TransferJob[]> {
		const jobs: TransferJob[] = [];
		const inVault = this.encryption.isVaultPath(source, rel);
		const inEncryptedFolder = this.encryption.isEncryptedFolderPath(source, rel);
		// “Encrypt in this folder” keeps files where the user is. Anything else
		// stays plain unless the user explicitly chose the vault. The global
		// default is only a UI default; it must never reroute an upload.
		const encryptHere = inEncryptedFolder || (!inVault && Boolean(options.encryptHere));
		const vaultUpload = inVault || (!encryptHere && options.encrypt === true);
		const encrypted = inVault || inEncryptedFolder || encryptHere || vaultUpload;
		if (encryptHere && !inEncryptedFolder) {
			await this.encryption.ensureFolder(source, rel);
		}
		const targetDir = source.kind === 'local' && !encrypted ? this.indexer.localPath(source, rel) : null;
		if (targetDir) await fsp.mkdir(targetDir, { recursive: true });
		for (const localPath of localPaths.slice(0, 100)) {
			const stat = await fsp.stat(localPath).catch(() => null);
			if (!stat) continue;
			if (targetDir) {
				const target = await this.uniqueTarget(targetDir, path.basename(localPath));
				jobs.push(await this.transfers.localCopy(source, localPath, target));
			} else {
				jobs.push(
					await this.transfers.cloudUpload(source, localPath, rel, {
						encrypt: vaultUpload,
						encryptHere
					})
				);
			}
		}
		this.invalidate(source.id);
		this.indexer.noteChange(source.id, 1500);
		this.onChanged?.(source.id, rel);
		emitUploadToast(this.ctx, jobs.length, encrypted);
		return jobs;
	}

	async transfer(input: FileTransferRequest): Promise<TransferJob[]> {
		if (!input || !Array.isArray(input.items) || input.items.length === 0) return [];
		const target = this.source(input.targetSourceId);
		const targetFolder = normalizeRel(input.targetPath ?? '');
		// Moving or copying a vault/folder root would relocate ciphertext
		// without its crypt config and leave the original vault broken. Rename
		// is already blocked; block drag/paste transfers the same way.
		for (const item of input.items.slice(0, 500)) {
			const from = this.source(item.sourceId);
			if (this.encryption.isEncryptedRoot(from, normalizeRel(item.path))) {
				throw new Error(
					'Encrypted vaults and folders cannot be copied or moved from CloudDock. Move their contents through Files instead.'
				);
			}
		}
		const jobs: TransferJob[] = [];
		const existingByFolder = new Map<string, Set<string>>();
		for (const item of input.items.slice(0, 500)) {
			const from = this.source(item.sourceId);
			const isDir = item.isDir ?? (await this.isDirectory(from, item.path));
			const name = normalizeRel(item.path).split('/').pop() ?? '';
			if (input.conflict === 'skip' && name) {
				let existing = existingByFolder.get(targetFolder);
				if (!existing) {
					existing = new Set(
						(await this.list(target.id, targetFolder).catch(() => [] as FileEntry[])).map(
							(entry) => entry.name.toLowerCase()
						)
					);
					existingByFolder.set(targetFolder, existing);
				}
				if (existing.has(name.toLowerCase())) continue;
				existing.add(name.toLowerCase());
			}
			jobs.push(
				await this.transfers.transferItem(
					from,
					normalizeRel(item.path),
					target,
					targetFolder,
					input.mode === 'move' ? 'move' : 'copy',
					{
						encrypt: input.encrypt,
						encryptHere: input.encryptHere,
						isDir,
						conflict: input.conflict === 'overwrite' ? 'overwrite' : 'rename'
					}
				)
			);
		}
		this.invalidate(target.id);
		this.indexer.noteChange(target.id, 1500);
		this.onChanged?.(target.id, targetFolder);
		for (const item of input.items) this.indexer.noteChange(item.sourceId, 1500);
		return jobs;
	}

	async readText(sourceId: string, rel: string): Promise<TextFileResult> {
		const source = this.source(sourceId);
		const clean = normalizeRel(rel);
		const name = clean.split('/').pop() ?? clean;
		const ext = extOf(name);
		if (!isTextName(name)) throw new Error('This file type cannot be edited as text.');
		let full: string;
		let tempPath: string | undefined;
		if (source.kind === 'local' && !this.encryption.isEncryptedPath(source, clean)) {
			full = this.indexer.localPath(source, clean);
		} else {
			full = await this.downloadToTemp(source, clean, 'editor');
			tempPath = full;
		}
		const stat = await fsp.stat(full);
		if (stat.size > EDIT_LIMIT) {
			throw new Error(
				`This file is ${formatSize(stat.size)}. The built-in editor is limited to ${formatSize(EDIT_LIMIT)}.`
			);
		}
		const buffer = await fsp.readFile(full);
		if (buffer.subarray(0, 4096).includes(0)) throw new Error('This looks like a binary file.');
		return {
			content: buffer.toString('utf8'),
			truncated: false,
			size: stat.size,
			name,
			ext,
			editable: true,
			tempPath
		};
	}

	async writeText(sourceId: string, rel: string, content: string): Promise<WriteTextResult> {
		const source = this.source(sourceId);
		const clean = normalizeRel(rel);
		const name = clean.split('/').pop() ?? clean;
		if (!isTextName(name)) throw new Error('This file type cannot be edited as text.');
		const bytes = Buffer.byteLength(content, 'utf8');
		if (bytes > EDIT_LIMIT) throw new Error('The edited file is too large to save from the built-in editor.');
		if (source.kind === 'local' && !this.encryption.isEncryptedPath(source, clean)) {
			const full = this.indexer.localPath(source, clean);
			const temp = `${full}.${process.pid}.${Date.now()}.clouddock-tmp`;
			await fsp.writeFile(temp, content, 'utf8');
			await fsp.rename(temp, full);
			const stat = await fsp.stat(full);
			await this.patchIndex(source, (records) => {
				const record = records.find((item) => item.p === clean);
				if (!record) return false;
				record.s = stat.size;
				record.m = stat.mtimeMs;
				return true;
			});
			this.indexer.noteChange(source.id);
			this.onChanged?.(source.id, clean.includes('/') ? clean.slice(0, clean.lastIndexOf('/')) : '');
			return { ok: true, bytes, updatedAt: stat.mtimeMs };
		}
		const temp = await this.downloadToTemp(source, clean, 'editor');
		await fsp.writeFile(temp, content, 'utf8');
		const result = await this.rclone.run(['copyto', temp, this.spec(source, clean)], {
			timeoutMs: 30 * 60_000
		});
		if (result.code !== 0) throw new Error('Could not upload the edited file.');
		this.invalidate(source.id);
		this.indexer.noteChange(source.id);
		this.onChanged?.(source.id, clean.includes('/') ? clean.slice(0, clean.lastIndexOf('/')) : '');
		return { ok: true, bytes, updatedAt: Date.now() };
	}

	async startDrag(items: FileRef[]): Promise<void> {
		if (!this.ctx.win || this.ctx.win.isDestroyed()) throw new Error('No window is available for dragging.');
		if (!Array.isArray(items) || items.length === 0) return;
		const root = path.join(this.ctx.dirs.temp, 'drag');
		await fsp.mkdir(root, { recursive: true });
		const paths: string[] = [];
		for (const item of items.slice(0, 30)) {
			const source = this.source(item.sourceId);
			const rel = normalizeRel(item.path);
			if (source.kind === 'local' && !this.encryption.isEncryptedPath(source, rel)) {
				const full = this.indexer.localPath(source, rel);
				if (fs.existsSync(full)) paths.push(full);
				continue;
			}
			const isDir = item.isDir ?? (await this.isDirectory(source, rel));
			const dir = path.join(
				root,
				crypto.createHash('sha1').update(`${source.id}:${rel}`).digest('hex').slice(0, 16)
			);
			await fsp.mkdir(dir, { recursive: true });
			if (isDir) {
				const target = path.join(dir, rel.split('/').pop() ?? 'folder');
				await fsp.mkdir(target, { recursive: true });
				const result = await this.rclone.run(['copy', this.spec(source, rel), target], {
					timeoutMs: 60 * 60_000
				});
				if (result.code === 0) paths.push(target);
			} else {
				const target = path.join(dir, sanitizeName(rel.split('/').pop() ?? 'file'));
				if (!fs.existsSync(target)) {
					const result = await this.rclone.run(['copyto', this.spec(source, rel), target], {
						timeoutMs: 60 * 60_000
					});
					if (result.code !== 0) continue;
				}
				paths.push(target);
			}
		}
		if (paths.length === 0) throw new Error('None of the selected items could be prepared for dragging.');
		this.ctx.win.webContents.startDrag({ file: paths[0], files: paths, icon: process.execPath });
	}

	private async uniqueTarget(dir: string, name: string): Promise<string> {
		const ext = path.extname(name);
		const base = name.slice(0, name.length - ext.length);
		let candidate = path.join(dir, name);
		let index = 1;
		while (fs.existsSync(candidate)) {
			candidate = path.join(dir, `${base} (${index})${ext}`);
			index += 1;
		}
		return candidate;
	}

	private async patchIndex(source: Source, mutate: (records: IndexRecord[]) => boolean): Promise<void> {
		if (!this.indexer.hasIndex(source.id)) return;
		const records = this.indexer.load(source.id);
		if (!mutate(records)) return;
		source.lastIndexedAt = Date.now();
		try {
			await this.indexer.persist(source.id);
		} catch (error) {
			this.ctx.log('Could not update index after file operation', error);
		}
	}
}

function emitUploadToast(ctx: Ctx, count: number, encrypted: boolean): void {
	if (count <= 0) return;
	ctx.send('toast', {
		type: 'success',
		message: `${count} item${count === 1 ? '' : 's'} queued${encrypted ? ' · encrypted' : ''}`
	});
}

function textPreview(
	buffer: Buffer,
	name: string,
	ext: string,
	size: number,
	limit: number
): PreviewResult {
	const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
	if (sample.includes(0)) {
		return { kind: 'none', name, size, ext, note: 'This looks like a binary file.' };
	}
	return {
		kind: 'text',
		text: buffer.toString('utf8'),
		truncated: size > limit,
		name,
		size,
		ext
	};
}

function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
	if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
	return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
