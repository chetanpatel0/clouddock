import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { nativeImage } from 'electron';
import type { Ctx } from './context';
import type { Source } from '../shared/types';
import { IMAGE_EXTENSIONS, VIDEO_EXTENSIONS } from '../shared/providers';
import { ensureDir } from './util';
import { safePrefix } from './secure';

export function mediaUrl(filePath: string): string {
	const encoded = Buffer.from(filePath, 'utf8').toString('base64url');
	return `clouddock-media://local/${encoded}`;
}

export class ThumbService {
	constructor(private ctx: Ctx) {}

	async get(source: Source, rel: string): Promise<string | null> {
		if (source.kind !== 'local') return null;
		const full = path.join(source.root, rel.split('/').join(path.sep));
		const ext = (rel.split('.').pop() ?? '').toLowerCase();
		if (!IMAGE_EXTENSIONS.includes(ext) && !VIDEO_EXTENSIONS.includes(ext)) return null;
		let stat;
		try {
			stat = await fsp.stat(full);
		} catch {
			return null;
		}
		if (!stat.isFile()) return null;
		const key = crypto
			.createHash('sha1')
			.update(`${full}|${stat.size}|${Math.round(stat.mtimeMs)}`)
			.digest('hex')
			.slice(0, 24);
		const cacheFile = path.join(this.ctx.dirs.thumbs, `${safePrefix(source.id)}-${key}.png`);
		if (fs.existsSync(cacheFile)) return mediaUrl(cacheFile);
		try {
			const image = await nativeImage.createThumbnailFromPath(full, { width: 400, height: 400 });
			if (image.isEmpty()) return null;
			ensureDir(this.ctx.dirs.thumbs);
			await fsp.writeFile(cacheFile, image.toPNG());
			return mediaUrl(cacheFile);
		} catch {
			return null;
		}
	}

	/** Thumbnail an already-downloaded (for example decrypted) file. */
	async getFromFile(full: string, keySeed: string): Promise<string | null> {
		const ext = (full.split('.').pop() ?? '').toLowerCase();
		if (!IMAGE_EXTENSIONS.includes(ext) && !VIDEO_EXTENSIONS.includes(ext)) return null;
		let stat;
		try {
			stat = await fsp.stat(full);
		} catch {
			return null;
		}
		if (!stat.isFile()) return null;
		const key = crypto
			.createHash('sha1')
			.update(`${keySeed}|${stat.size}|${Math.round(stat.mtimeMs)}`)
			.digest('hex')
			.slice(0, 24);
		const cacheFile = path.join(
			this.ctx.dirs.thumbs,
			`${safePrefix(keySeed.split(':')[0] ?? keySeed)}-${key}.png`
		);
		if (fs.existsSync(cacheFile)) return mediaUrl(cacheFile);
		try {
			const image = await nativeImage.createThumbnailFromPath(full, { width: 400, height: 400 });
			if (image.isEmpty()) return null;
			ensureDir(this.ctx.dirs.thumbs);
			await fsp.writeFile(cacheFile, image.toPNG());
			return mediaUrl(cacheFile);
		} catch {
			return null;
		}
	}

	async clear(): Promise<void> {
		await fsp.rm(this.ctx.dirs.thumbs, { recursive: true, force: true });
		ensureDir(this.ctx.dirs.thumbs);
	}
}
