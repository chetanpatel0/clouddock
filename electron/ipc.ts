import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { app, dialog, ipcMain, shell } from 'electron';
import type { Ctx } from './context';
import { emitFilesChanged, emitToast } from './context';
import type { IndexService } from './indexer';
import type { SearchService } from './search';
import type { DuplicateService } from './duplicates';
import type { Rclone } from './rclone';
import { parseConfigBlock } from './rclone';
import type { MountService } from './mounts';
import type { VolumeService } from './volumes';
import type { FileService } from './files';
import type { TransferService } from './transfers';
import type { ThumbService } from './thumbs';
import type { BackupService } from './backup';
import type { OAuthManager } from './oauth';
import type { BuiltinBrowser } from './builtinBrowser';
import type { BrowserCaptureInput } from '../shared/browser';
import type { EncryptionService } from './encryption';
import type { ShellIntegrationService } from './shellIntegration';
import {
	APP_NAME,
	type AddCloudInput,
	type AddLocalInput,
	type AppStats,
	type BrowserProfile,
	type EngineStatus,
	type FileRef,
	type FileTransferRequest,
	type MaintenanceAction,
	type MaintenanceActionResult,
	type MountAllResult,
	type MountInput,
	type OAuthStartInput,
	type PurgeSourceOptions,
	type Settings,
	type Source,
	type SourceTestResult,
	type ThemeId,
	type Density,
	type CardStyle,
	type UploadOptions
} from '../shared/types';
import { providerFor } from '../shared/providers';
import { buildBrowserGuide } from '../shared/guides';
import { ensureDir, errMessage, shortId } from './util';
import { purgeAndRestart } from './portable';
import { addCloudSource, nextOrder, verifyCloudSource } from './sources';
import { defaultBackupName } from './backup';
import { listBrowsers, openUrl } from './browsers';

const COLORS = ['#2499ff', '#8b5cf6', '#22d3ee', '#f472b6', '#fb923c', '#34d399', '#eab308', '#f87171'];

/** Browser cookie/snapshot domains that belong to a provider. */
const PURGE_HOSTS: Record<string, string[]> = {
	drive: ['google'],
	googlephotos: ['google'],
	dropbox: ['dropbox'],
	onedrive: ['onedrive', 'microsoftonline', 'live.com'],
	mega: ['mega.nz', 'mega.io'],
	terabox: ['terabox', '1024tera'],
	pcloud: ['pcloud'],
	box: ['box.com'],
	yandex: ['yandex'],
	jottacloud: ['jottacloud'],
	mailru: ['mail.ru'],
	koofr: ['koofr'],
	amazonclouddrive: ['amazon'],
	s3: ['amazonaws'],
	b2: ['backblaze'],
	azureblob: ['azure'],
	sharepoint: ['sharepoint', 'microsoftonline'],
	webdav: [],
	ftp: [],
	sftp: []
};

/**
 * Trim pasted credentials and remove provider options that cannot work.
 * Dropbox `shared_files` is a read-only listing mode; keeping it in the
 * config is what produced "not supported in shared files mode" on upload.
 */
function sanitizeProviderConfig(
	providerId: string,
	config: Record<string, string>
): Record<string, string> {
	const clean: Record<string, string> = {};
	for (const [key, raw] of Object.entries(config ?? {})) {
		if (providerId === 'dropbox' && key === 'shared_files') continue;
		let value = typeof raw === 'string' ? raw.trim() : String(raw ?? '').trim();
		if (providerId === 'filen' && key === 'api_key') {
			value = value
				.replace(/^api[\s_-]?key\s*[:=]\s*/i, '')
				.replace(/^["']|["']$/g, '')
				.replace(/\s+/g, '');
		}
		clean[key] = value;
	}
	return clean;
}

function validateProviderConfig(providerId: string, config: Record<string, string>): void {
	if (providerId !== 'filen') return;
	const key = String(config.api_key ?? '');
	if (!key) return;
	if (key.length < 16 || /\s/.test(key)) {
		throw new Error(
			'That Filen API key does not look valid. Run "filen export-api-key" and paste only the key, then try again.'
		);
	}
}

const THEMES: ThemeId[] = ['dark', 'light', 'midnight', 'noir', 'slate', 'nord', 'mocha'];
const DENSITIES: Density[] = ['compact', 'cozy', 'comfortable'];
const CARD_STYLES: CardStyle[] = ['glass', 'flat'];

export interface Services {
	indexer: IndexService;
	search: SearchService;
	duplicates: DuplicateService;
	rclone: Rclone;
	mounts: MountService;
	volumes: VolumeService;
	files: FileService;
	transfers: TransferService;
	thumbs: ThumbService;
	oauth: OAuthManager;
	browser: BuiltinBrowser;
	backup: BackupService;
	encryption: EncryptionService;
	shellIntegration: ShellIntegrationService;
}

function clamp(value: number, min: number, max: number, fallback: number): number {
	const number = Number(value);
	if (!Number.isFinite(number)) return fallback;
	return Math.max(min, Math.min(max, number));
}

const NUMBER_SETTINGS: Record<string, [number, number]> = {
	fontSize: [10, 24],
	fontSizeSmall: [8, 20],
	fontSizeHeading: [14, 42],
	fontSizeDisplay: [18, 64],
	lineHeight: [1, 2.2],
	letterSpacing: [-1, 3],
	fontWeight: [300, 800],
	sidebarFontSize: [9, 20],
	fileFontSize: [9, 22],
	radius: [0, 40],
	sidebarWidth: [180, 480],
	inspectorWidth: [220, 640],
	gridSize: [80, 400],
	topbarHeight: [36, 96],
	contentWidth: [0, 2400],
	panelPadding: [6, 40],
	rowHeight: [0, 64],
	controlHeight: [0, 56],
	borderWidth: [0, 4],
	iconScale: [70, 160],
	motionSpeed: [0, 200],
	hoverLift: [0, 12],
	panelOpacity: [40, 100],
	panelBlur: [0, 40],
	backgroundBlur: [0, 40],
	backgroundOpacity: [0, 100],
	backgroundDim: [0, 95],
	autoIndexInterval: [0, 10080],
	indexConcurrency: [1, 4],
	floatingX: [-1, 20000],
	floatingY: [-1, 20000],
	floatingScreenX: [-1, 20000],
	floatingScreenY: [-1, 20000],
	floatingSize: [88, 190],
	floatingWidth: [0, 620],
	floatingFontScale: [85, 150],
	floatingRadius: [10, 32],
	floatingOpacity: [40, 100],
	notifyProgressStep: [5, 100],
	oauthTimeoutMinutes: [2, 60],
	oauthPreferredPort: [1024, 65535],
	editorFontSize: [9, 32],
	maxIndexEntries: [1000, 2_000_000]
};

const BOOLEAN_SETTINGS = new Set<keyof Settings>([
	'inspectorOpen',
	'reduceMotion',
	'autoIndex',
	'confirmDelete',
	'firstRun',
	'glowEffects',
	'backgroundFixed',
	'autoIndexOnChange',
	'autoIndexOnStartup',
	'floatingTransfers',
	'floatingMinimized',
	'floatingShowSpeed',
	'floatingShowEta',
	'floatingShowFiles',
	'floatingAutoHide',
	'notifications',
	'notifyStart',
	'notifyComplete',
	'notifyErrors',
	'notifyProgress',
	'notifySound',
	'notifyFoldersOnly',
	'oauthCopyLink',
	'editorWordWrap',
	'editorAutoSave',
	'editorLineNumbers',
	'encryptUploadsByDefault',
	'thumbnailPrefetch',
	'encryptThumbnails',
	'shellSendTo',
	'shellOpenWith',
	'clipboardContextMenu',
	'launchAtStartup',
	'backgroundMode',
	'mountActivityDock',
	'tutorialSeen'
]);

async function dirSize(target: string): Promise<{ bytes: number; entries: number }> {
	let bytes = 0;
	let entries = 0;
	const walk = async (dir: string) => {
		let items: fs.Dirent[];
		try {
			items = await fsp.readdir(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const item of items) {
			const full = path.join(dir, item.name);
			if (item.isDirectory()) {
				await walk(full);
				continue;
			}
			if (!item.isFile()) continue;
			entries += 1;
			try {
				bytes += (await fsp.stat(full)).size;
			} catch {
				/* ignore */
			}
		}
	};
	await walk(target);
	return { bytes, entries };
}

export function registerIpc(ctx: Ctx, services: Services): void {
	const {
		indexer,
		search,
		duplicates,
		rclone,
		mounts,
		volumes,
		files,
		transfers,
		thumbs,
		oauth,
		browser,
		backup,
		encryption,
		shellIntegration
	} = services;

	const handle = (channel: string, fn: (...args: any[]) => Promise<unknown> | unknown) => {
		ipcMain.handle(channel, async (_event, ...args) => {
			try {
				return await fn(...args);
			} catch (error) {
				ctx.log(`IPC ${channel} failed`, error);
				throw new Error(errMessage(error));
			}
		});
	};

	const portable = !(
		app.isPackaged && !(process.env.PORTABLE_EXECUTABLE_DIR ?? '').trim()
	);

	const engineStatus = async (): Promise<EngineStatus> => {
		const info = await rclone.detect();
		const winfsp = await rclone.isWinFspInstalled();
		return {
			appVersion: app.getVersion(),
			platform: process.platform,
			dataDir: ctx.userData,
			installed: !portable,
			portable,
			rclone: {
				available: info.available,
				path: info.path,
				version: info.version,
				source: info.source
			},
			winfsp
		};
	};

	handle('app:info', engineStatus);
	handle('app:version', () => app.getVersion());
	handle('app:openDataDir', async () => {
		await shell.openPath(ctx.userData);
	});
	handle('app:openExternal', async (url: string) => {
		if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) throw new Error('Only http(s) links are allowed.');
		await shell.openExternal(url);
	});
	handle('app:openBrowser', async (url?: string, oauthSessionId?: string, providerName?: string, profileId?: string, providerId?: string) => {
		browser.open({
			url,
			oauthSessionId,
			providerName,
			profileId,
			guide: buildBrowserGuide({ providerId, providerName, mode: 'builtin', url })
		});
	});
	handle('app:browserCookies', (url: string) => browser.cookies(url));
	handle('app:browserProfiles', () => browser.profiles());
	handle('app:addBrowserProfile', (name: string, provider?: string): BrowserProfile =>
		browser.addProfile(name, provider)
	);
	handle('app:removeBrowserProfile', (id: string) => browser.removeProfile(id));
	handle('app:pickBrowser', async () => {
		const options: Electron.OpenDialogOptions = {
			title: 'Choose the browser CloudDock should use',
			properties: ['openFile'],
			filters: [{ name: 'Browsers', extensions: ['exe'] }]
		};
		const chosen = ctx.win
			? await dialog.showOpenDialog(ctx.win, options)
			: await dialog.showOpenDialog(options);
		return chosen.canceled ? null : chosen.filePaths[0] ?? null;
	});
	handle('app:browsers', (_event, force?: unknown) => listBrowsers(Boolean(force)));
	handle('app:openInBrowser', async (url: string, browserPath?: string) => {
		await openUrl(url, browserPath);
	});
	handle('app:shellIntegration', () => shellIntegration.status());
	handle('app:setShellIntegration', async (patch: { sendTo?: boolean; openWith?: boolean }) => {
		const status = await shellIntegration.apply(patch ?? {});
		emitToast(
			ctx,
			'success',
			`Shell integration updated${status.sendTo ? ' · Send To' : ''}${status.openWith ? ' · Open with' : ''}`
		);
		return status;
	});
	handle('app:revealFile', async (file: string) => {
		if (typeof file !== 'string' || !file.trim()) return;
		shell.showItemInFolder(path.resolve(file));
	});

	handle('sources:list', () => {
		return [...ctx.store.data.sources].sort((a, b) => {
			const ap = a.pinned ? 0 : 1;
			const bp = b.pinned ? 0 : 1;
			if (ap !== bp) return ap - bp;
			return Number(a.order ?? 0) - Number(b.order ?? 0);
		});
	});

	handle('sources:addLocal', async (input: AddLocalInput) => {
		if (!input || typeof input.path !== 'string') throw new Error('Choose a folder first.');
		const root = path.resolve(input.path);
		const stat = await fsp.stat(root).catch(() => null);
		if (!stat?.isDirectory()) throw new Error('That folder does not exist.');
		const name = (input.name?.trim() || path.basename(root) || root.replace(':', '')).slice(0, 80);
		const source: Source = {
			id: shortId('src_'),
			name,
			kind: 'local',
			provider: 'local',
			root,
			color: input.color || COLORS[ctx.store.data.sources.length % COLORS.length],
			createdAt: Date.now(),
			indexStatus: 'none',
			fileCount: 0,
			totalSize: 0,
			indexEnabled: input.autoIndex ?? true,
			order: nextOrder(ctx),
			hidden: false,
			locked: false,
			pinned: false,
			indexInterval: input.indexInterval,
			watchChanges: input.watchChanges ?? ctx.store.data.settings.autoIndexOnChange,
			indexRules: input.indexRules ?? { skipHidden: true },
			health: 'unknown',
			origin: 'manual'
		};
		ctx.store.data.sources.push(source);
		ctx.store.save();
		ctx.refreshTray?.();
		indexer.configure(source);
		if (source.indexEnabled && ctx.store.data.settings.autoIndex) {
			void indexer.start(source).catch((error) => ctx.log('Auto index failed', error));
		}
		return source;
	});

	handle('sources:addCloud', async (input: AddCloudInput) => {
		if (!input?.provider) throw new Error('Choose a provider.');
		const def = providerFor(input.provider);
		if (!def) throw new Error('Unknown provider.');
		if (def.auth === 'oauth') {
			throw new Error('This provider uses browser sign-in. Use Connect with browser instead.');
		}
		const allFields = [...def.fields, ...(def.advancedFields ?? [])];
		for (const field of allFields) {
			if (!field.required) continue;
			if (!String(input.config?.[field.key] ?? '').trim()) {
				throw new Error(`${field.label} is required.`);
			}
		}
		for (const field of def.metadataFields ?? []) {
			if (!field.required) continue;
			if (!String(input.metadata?.[field.key] ?? '').trim()) {
				throw new Error(`${field.label} is required for ${def.name}.`);
			}
		}
		const config = sanitizeProviderConfig(def.id, input.config ?? {});
		validateProviderConfig(def.id, config);
		await rclone.ensure();
		const remote = shortId('cdock_');
		const name = input.name?.trim() || `CloudDock · ${def.name}`;
		try {
			await rclone.createRemote(remote, def.id, config);
			const source = addCloudSource(ctx, def.id, name, remote, input.path ?? '', {
				autoIndex: input.autoIndex,
				indexInterval: input.indexInterval,
				watchChanges: input.watchChanges,
				indexRules: input.indexRules,
				metadata: input.metadata
			});
			await verifyCloudSource(ctx, rclone, source);
			ctx.refreshTray?.();
			emitToast(ctx, 'success', `${source.name} connected`);
			if (source.indexEnabled !== false && ctx.store.data.settings.autoIndex) {
				void indexer.start(source).catch((error) => ctx.log('Auto index failed', error));
			}
			return source;
		} catch (error) {
			await rclone.deleteRemote(remote);
			throw error;
		}
	});

	handle('sources:update', (id: string, patch: Partial<Source>) => {
		const source = ctx.store.data.sources.find((item) => item.id === id);
		if (!source) throw new Error('Source not found.');
		let nextLocalRoot = '';
		if (patch.root !== undefined && source.kind === 'local') {
			nextLocalRoot = String(patch.root).trim();
			if (!nextLocalRoot) throw new Error('Choose a folder for this location.');
			const resolved = path.resolve(nextLocalRoot);
			let stat: fs.Stats;
			try {
				stat = fs.statSync(resolved);
			} catch {
				throw new Error('That folder does not exist or cannot be opened.');
			}
			if (!stat.isDirectory()) throw new Error('Choose a folder, not a file.');
			nextLocalRoot = resolved;
		}
		const indexingTouched =
			patch.indexInterval !== undefined ||
			patch.watchChanges !== undefined ||
			patch.indexRules !== undefined ||
			patch.indexEnabled !== undefined ||
			patch.hidden !== undefined ||
			patch.root !== undefined;
		if (typeof patch.name === 'string' && patch.name.trim()) source.name = patch.name.trim().slice(0, 80);
		if (typeof patch.color === 'string' && /^#[0-9a-f]{6}$/i.test(patch.color)) source.color = patch.color;
		if (typeof patch.indexEnabled === 'boolean') source.indexEnabled = patch.indexEnabled;
		if (typeof patch.hidden === 'boolean') source.hidden = patch.hidden;
		if (typeof patch.locked === 'boolean') source.locked = patch.locked;
		if (typeof patch.pinned === 'boolean') source.pinned = patch.pinned;
		if (patch.indexInterval !== undefined) {
			const value = Number(patch.indexInterval);
			// -1 follows the global interval; 0 means manual only.
			source.indexInterval = Number.isFinite(value) ? Math.max(-1, Math.min(10_080, value)) : undefined;
		}
		if (typeof patch.watchChanges === 'boolean') source.watchChanges = patch.watchChanges;
		if (patch.indexRules && typeof patch.indexRules === 'object') {
			source.indexRules = {
				...source.indexRules,
				...patch.indexRules,
				includeExtensions: Array.isArray(patch.indexRules.includeExtensions)
					? patch.indexRules.includeExtensions.map((value) => String(value).replace(/^\./, '')).filter(Boolean).slice(0, 100)
					: source.indexRules?.includeExtensions,
				excludePatterns: Array.isArray(patch.indexRules.excludePatterns)
					? patch.indexRules.excludePatterns.map(String).filter(Boolean).slice(0, 100)
					: source.indexRules?.excludePatterns
			};
		}
		if (patch.metadata && typeof patch.metadata === 'object') {
			source.metadata = Object.fromEntries(
				Object.entries(patch.metadata)
					.map(([key, value]) => [key, String(value ?? '').slice(0, 2000)])
					.filter(([, value]) => value.trim())
			);
		}
		if (typeof patch.notes === 'string') source.notes = patch.notes.slice(0, 4000);
		let rootChanged = false;
		if (nextLocalRoot && nextLocalRoot !== source.root) {
			source.root = nextLocalRoot;
			rootChanged = true;
		}
		if (typeof patch.remotePath === 'string' && source.kind === 'cloud' && source.remote) {
			const clean = patch.remotePath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
			const nextRoot = clean ? `${source.remote}:${clean}` : `${source.remote}:`;
			if (nextRoot !== source.root) rootChanged = true;
			source.remotePath = clean;
			source.root = nextRoot;
		}
		if (typeof patch.order === 'number' && Number.isFinite(patch.order)) source.order = patch.order;
		if (rootChanged) {
			files.invalidate(source.id);
			indexer.remove(source.id);
			source.fileCount = 0;
			source.totalSize = 0;
			source.indexStatus = 'none';
			source.lastIndexedAt = undefined;
			source.error = undefined;
		}
		ctx.store.save();
		if (indexingTouched) {
			indexer.configure(source);
			indexer.noteChange(source.id, 800);
		}
		ctx.refreshTray?.();
		return source;
	});

	handle('sources:config', async (id: string) => {
		const source = ctx.store.data.sources.find((item) => item.id === id);
		if (!source || source.kind !== 'cloud' || !source.remote) return {};
		const def = providerFor(source.provider);
		if (!def || def.auth !== 'static') return {};
		const raw = parseConfigBlock(await rclone.configShow(source.remote)).values;
		const values: Record<string, string> = {};
		for (const field of [...def.fields, ...(def.advancedFields ?? [])]) {
			if (field.password) continue;
			if (raw[field.key] !== undefined) values[field.key] = raw[field.key];
		}
		return values;
	});

	handle('sources:updateConfig', async (id: string, config: Record<string, string>) => {
		const source = ctx.store.data.sources.find((item) => item.id === id);
		if (!source) throw new Error('Source not found.');
		if (source.kind !== 'cloud' || !source.remote) {
			throw new Error('Only cloud locations have provider credentials.');
		}
		const def = providerFor(source.provider);
		if (!def) throw new Error('Unknown provider.');
		if (def.auth === 'oauth') {
			throw new Error('This location signs in through a browser. Reconnect it to change those credentials.');
		}
		if (!config || typeof config !== 'object') throw new Error('No settings were supplied.');
		await rclone.ensure();
		const values: Record<string, string> = {};
		if (def.auth === 'config') {
			const block = String(config.block ?? '').trim();
			if (!block) throw new Error('Paste the rclone config block first.');
			const parsed = parseConfigBlock(block);
			if (!parsed.type) throw new Error('The config block must contain a "type = ..." line.');
			Object.assign(values, parsed.values);
		} else {
			for (const field of [...def.fields, ...(def.advancedFields ?? [])]) {
				const value = String(config[field.key] ?? '').trim();
				// A blank password keeps the saved secret instead of clearing it.
				if (field.password && !value) continue;
				if (field.required && !value) throw new Error(`${field.label} is required.`);
				values[field.key] = value;
			}
		}
		if (Object.keys(values).length === 0) throw new Error('Enter at least one setting to update.');
		const clean = sanitizeProviderConfig(def.id, values);
		// Clear a read-only Dropbox mode saved by an older CloudDock build.
		if (def.id === 'dropbox') clean.shared_files = 'false';
		validateProviderConfig(def.id, clean);
		await rclone.configUpdate(source.remote, clean);
		const test = await rclone.test(source.root);
		source.health = test.ok ? 'ok' : 'error';
		source.lastCheckedAt = Date.now();
		ctx.store.save();
		return { ok: test.ok, message: test.message };
	});

	handle('sources:reorder', (ids: string[]) => {
		if (!Array.isArray(ids)) throw new Error('Invalid source order.');
		const known = new Set(ctx.store.data.sources.map((item) => item.id));
		const ordered = ids.filter((id) => known.has(id));
		let index = 0;
		for (const id of ordered) {
			const source = ctx.store.data.sources.find((item) => item.id === id);
			if (source) source.order = index++;
		}
		for (const source of ctx.store.data.sources) {
			if (!ordered.includes(source.id)) source.order = index++;
		}
		ctx.store.save();
		return [...ctx.store.data.sources].sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
	});

	handle('sources:remove', async (id: string, deleteIndex = true, options: PurgeSourceOptions = {}) => {
		const source = ctx.store.data.sources.find((item) => item.id === id);
		if (!source) return;
		// Stop only this location's work. Other providers keep uploading and
		// keep their mounts untouched. None of these steps may block removal.
		const cancelled = transfers.cancelForSource(id);
		indexer.stop(id);
		indexer.cancel(id);
		await mounts.removeSource(id).catch((error) =>
			ctx.log('Could not detach mounts for the removed source', error)
		);
		if (deleteIndex) indexer.remove(id);
		ctx.store.data.transfers = ctx.store.data.transfers.filter(
			(job) => job.meta?.sourceId !== id && job.meta?.targetSourceId !== id
		);
		ctx.store.data.sources = ctx.store.data.sources.filter((item) => item.id !== id);
		ctx.store.save();
		ctx.refreshTray?.();
		emitFilesChanged(ctx, id);
		emitToast(
			ctx,
			'success',
			`${source.name} removed${cancelled > 0 ? ` · ${cancelled} transfer${cancelled === 1 ? '' : 's'} stopped` : ''}. Cleaning up in the background.`
		);

		// Provider config, thumbnails and browser traces are cleaned after the
		// location is already gone from the UI, so a slow provider cannot hang
		// the Remove button.
		void (async () => {
			try {
				if (source.kind === 'cloud' && options?.deleteRemoteFiles) {
					// Destructive opt-in: remove the provider-side folder too.
					await rclone
						.run(['purge', source.root], { timeoutMs: 10 * 60_000 })
						.catch((error) => ctx.log('Could not purge provider files', error));
				}
				if (source.encryption?.cryptRemote) {
					await rclone.deleteRemote(source.encryption.cryptRemote).catch(() => undefined);
				}
				for (const folder of source.encryption?.folders ?? []) {
					if (folder.cryptRemote) {
						await rclone.deleteRemote(folder.cryptRemote).catch(() => undefined);
					}
				}
				if (source.remote) await rclone.deleteRemote(source.remote).catch(() => undefined);
				await ctx.vault.clearThumbsFor(id).catch(() => undefined);
				const keywords = new Set<string>(PURGE_HOSTS[source.provider] ?? []);
				const provider = providerFor(source.provider);
				if (provider?.name) {
					for (const word of provider.name.toLowerCase().split(/[^a-z0-9.]+/)) {
						if (word.length >= 4) keywords.add(word);
					}
				}
				await browser
					.purgeTraces([...keywords])
					.catch((error) =>
						ctx.log('Could not clear browser traces for the removed source', error)
					);
			} catch (error) {
				ctx.log('Background cleanup after removing a source failed', error);
			}
		})();
	});

	handle('sources:test', async (id: string) => {
		const source = ctx.store.data.sources.find((item) => item.id === id);
		if (!source) throw new Error('Source not found.');
		if (source.kind === 'local') {
			const stat = await fsp.stat(source.root).catch(() => null);
			if (!stat?.isDirectory()) return { ok: false, message: 'Folder is missing or inaccessible.' };
			return { ok: true, message: 'Folder is available.' };
		}
		const result = await rclone.test(source.root);
		source.health = result.ok ? 'ok' : 'error';
		source.lastCheckedAt = Date.now();
		ctx.store.save();
		return result;
	});

	handle('sources:testAll', async (): Promise<SourceTestResult[]> => {
		const list = [...ctx.store.data.sources];
		const results: SourceTestResult[] = [];
		for (let index = 0; index < list.length; index += 3) {
			const batch = list.slice(index, index + 3);
			const tested = await Promise.all(
				batch.map(async (source): Promise<SourceTestResult> => {
					try {
						if (source.kind === 'local') {
							const stat = await fsp.stat(source.root).catch(() => null);
							const ok = Boolean(stat?.isDirectory());
							return {
								sourceId: source.id,
								name: source.name,
								kind: source.kind,
								ok,
								message: ok ? 'Folder is available.' : 'Folder is missing or inaccessible.'
							};
						}
						const result = await rclone.test(source.root);
						source.health = result.ok ? 'ok' : 'error';
						source.lastCheckedAt = Date.now();
						return {
							sourceId: source.id,
							name: source.name,
							kind: source.kind,
							ok: result.ok,
							message: result.message,
							entries: result.entries
						};
					} catch (error) {
						source.health = 'error';
						source.lastCheckedAt = Date.now();
						return {
							sourceId: source.id,
							name: source.name,
							kind: source.kind,
							ok: false,
							message: errMessage(error)
						};
					}
				})
			);
			results.push(...tested);
		}
		ctx.store.save();
		ctx.send('sources:health', results);
		return results;
	});

	handle('sources:index', (id: string) => {
		const source = ctx.store.data.sources.find((item) => item.id === id);
		if (!source) throw new Error('Source not found.');
		if (indexer.isRunning(id)) return { sourceId: id, status: 'scanning', scanned: 0, files: 0, bytes: 0, current: 'Already running' };
		void indexer.start(source).catch((error) => ctx.log('Index failed', error));
		return {
			sourceId: id,
			status: 'scanning',
			scanned: 0,
			files: source.fileCount,
			bytes: source.totalSize,
			current: 'Starting…'
		};
	});

	handle('sources:cancelIndex', (id: string) => {
		indexer.cancel(id);
	});

	handle('sources:stats', (id?: string) => {
		if (id) {
			const source = ctx.store.data.sources.find((item) => item.id === id);
			if (!source) throw new Error('Source not found.');
			return indexer.statsFor(source);
		}
		return indexer.allStats() as AppStats;
	});

	handle('sources:vault', (id: string) => {
		const source = ctx.store.data.sources.find((item) => item.id === id);
		if (!source) throw new Error('Source not found.');
		return encryption.info(source);
	});
	handle('sources:createVault', async (id: string, password: string, vaultPath?: string) => {
		const source = ctx.store.data.sources.find((item) => item.id === id);
		if (!source) throw new Error('Source not found.');
		const info = await encryption.create(source, password, vaultPath);
		indexer.noteChange(source.id);
		emitToast(ctx, 'success', `Encryption vault ready for ${source.name}`);
		return info;
	});
	handle('sources:unlockVault', async (id: string, password: string) => {
		const source = ctx.store.data.sources.find((item) => item.id === id);
		if (!source) throw new Error('Source not found.');
		return encryption.unlock(source, password);
	});
	handle('sources:lockVault', (id: string) => {
		const source = ctx.store.data.sources.find((item) => item.id === id);
		if (source) encryption.lock(source);
	});
	handle('sources:changeVaultPassword', async (id: string, oldPassword: string, newPassword: string) => {
		const source = ctx.store.data.sources.find((item) => item.id === id);
		if (!source) throw new Error('Source not found.');
		await encryption.changePassword(source, oldPassword, newPassword);
		emitToast(ctx, 'success', 'Vault password changed');
	});
	handle('sources:destroyVault', async (id: string) => {
		const source = ctx.store.data.sources.find((item) => item.id === id);
		if (!source) throw new Error('Source not found.');
		if (source.locked) throw new Error('Unlock this location before removing its vault.');
		await encryption.destroy(source);
		indexer.noteChange(source.id);
		emitToast(ctx, 'success', `Encryption vault removed from ${source.name}`);
	});

	handle('oauth:start', async (input: OAuthStartInput) => {
		return oauth.start(input);
	});
	handle('oauth:open', async (id: string, browserPath?: string) => oauth.open(id, browserPath));
	handle('oauth:openBuiltin', async (id: string) => {
		const session = oauth.get(id);
		if (!session?.url) throw new Error('The authorization link is not ready yet.');
		browser.open({
			url: session.url,
			oauthSessionId: session.id,
			providerName: session.name,
			guide: buildBrowserGuide({
				providerId: session.provider,
				providerName: session.name,
				mode: 'builtin',
				url: session.url
			})
		});
	});
	handle('oauth:get', (id: string) => oauth.get(id));
	handle('oauth:manual', async (id: string, value: string) => oauth.manual(id, value));
	handle('oauth:analyze', (id: string, value: string) => oauth.analyze(id, value));
	handle('oauth:cancel', async (id: string) => oauth.cancel(id));
	handle('oauth:active', () => oauth.list());

	// Built-in browser surface. These channels are used by browser.html and
	// never expose raw cookie values to the main renderer.
	handle('browser:context', () => browser.currentContext());
	handle('browser:cookies', (url: string) => browser.cookies(url));
	handle('browser:capture', (input: BrowserCaptureInput) => browser.capture(input));
	handle('browser:sessions', () => browser.sessions());
	handle('browser:removeSession', (id: string) => browser.removeSession(id));
	handle('browser:clear', () => browser.clear());
	handle('browser:openExternal', (url: string) => browser.openExternal(url));
	handle('browser:oauthState', () => oauth.all());
	handle('browser:oauthManual', (id: string, value: string) => oauth.manual(id, value));
	handle('browser:close', () => browser.close());
	handle('browser:switchProfile', (id: string) => browser.switchProfile(id));
	handle('browser:profiles', () => browser.profiles());
	handle('browser:addProfile', (name: string, provider?: string) =>
		browser.addProfile(name, provider)
	);

	handle('files:list', (sourceId: string, rel: string) => files.list(sourceId, rel));
	handle('files:search', (query: string, filters: any) => search.search(String(query ?? ''), filters ?? {}));
	handle('files:recent', (limit?: number) => search.recent(Math.max(1, Math.min(50, Number(limit) || 8))));
	handle('files:preview', (sourceId: string, rel: string) => files.preview(sourceId, rel));
	handle('files:thumb', (sourceId: string, rel: string) => files.thumb(sourceId, rel));
	handle('files:open', (sourceId: string, rel: string) => files.open(sourceId, rel));
	handle('files:reveal', (sourceId: string, rel: string) => files.reveal(sourceId, rel));
	handle('files:openLocation', (sourceId: string, rel: string) => files.openLocation(sourceId, rel));
	handle('files:rename', (sourceId: string, rel: string, name: string) => files.rename(sourceId, rel, name));
	handle('files:mkdir', (sourceId: string, rel: string, name: string) => files.mkdir(sourceId, rel, name));
	handle('files:remove', (items: FileRef[]) => files.remove(items));
	handle('files:download', (sourceId: string, rel: string) => files.download(sourceId, rel));
	handle('files:upload', (sourceId: string, rel: string, options?: UploadOptions) =>
		files.upload(sourceId, rel, options)
	);
	handle('files:uploadFiles', (sourceId: string, rel: string, localPaths: string[], options?: UploadOptions) =>
		files.uploadFiles(sourceId, rel, localPaths, options)
	);
	handle('files:importPaths', (sourceId: string, rel: string, localPaths: string[], options?: UploadOptions) =>
		files.importPaths(sourceId, rel, localPaths, options)
	);
	handle('files:transfer', (input: FileTransferRequest) => files.transfer(input));
	handle('files:readText', (sourceId: string, rel: string) => files.readText(sourceId, rel));
	handle('files:writeText', (sourceId: string, rel: string, content: string) =>
		files.writeText(sourceId, rel, content)
	);
	handle('files:startDrag', (items: FileRef[]) => files.startDrag(items));

	handle('duplicates:scan', (sourceId?: string) => duplicates.scan(sourceId));
	handle('duplicates:cancel', () => duplicates.cancel());
	handle('duplicates:delete', (items: FileRef[]) => files.remove(items));

	handle('mounts:list', () => mounts.mounts);
	handle('mounts:volumes', () => volumes.list());
	handle('mounts:mount', (input: MountInput) => mounts.mount(input));
	handle('mounts:update', (id: string, patch: { label?: string }) => mounts.update(id, patch));
	handle('mounts:unmount', (id: string) => mounts.unmount(id));
	handle('mounts:unmountAll', () => mounts.unmountAll());
	handle('mounts:open', (letter: string) => mounts.open(letter));
	handle('mounts:eject', (letter: string) => volumes.eject(letter));
	handle('mounts:engine', engineStatus);
	handle('mounts:installWinFsp', () => mounts.installWinFsp());
	handle('mounts:winfspStatus', () => mounts.winfspStatus());
	handle('mounts:mountAll', (sourceIds?: string[]) => mounts.mountAll(sourceIds));
	handle('mounts:refresh', (sourceId: string) => mounts.refresh(sourceId));
	handle('mounts:activity', () => mounts.activitySnapshot());

	handle('transfers:list', () => transfers.list());
	handle('transfers:summary', () => transfers.summary());
	handle('transfers:cancel', (id: string) => transfers.cancel(id));
	handle('transfers:retry', (id: string) => transfers.retry(id));
	handle('transfers:pause', (id: string) => transfers.pause(id));
	handle('transfers:resume', (id: string) => transfers.resume(id));
	handle('transfers:clear', () => transfers.clear());

	handle('settings:get', () => ctx.store.data.settings);
	handle('settings:set', async (patch: Partial<Settings>) => {
		const settings = ctx.store.data.settings;
		if (!patch || typeof patch !== 'object') return settings;

		if (typeof patch.accent === 'string') {
			const accent = patch.accent.trim();
			if (/^#[0-9a-f]{3}$/i.test(accent)) {
				settings.accent = `#${accent[1]}${accent[1]}${accent[2]}${accent[2]}${accent[3]}${accent[3]}`.toLowerCase();
			} else if (/^#[0-9a-f]{6}$/i.test(accent)) {
				settings.accent = accent.toLowerCase();
			}
		}
		if (typeof patch.theme === 'string' && THEMES.includes(patch.theme)) settings.theme = patch.theme;
		if (typeof patch.density === 'string' && DENSITIES.includes(patch.density)) settings.density = patch.density;
		if (typeof patch.cardStyle === 'string' && CARD_STYLES.includes(patch.cardStyle)) {
			settings.cardStyle = patch.cardStyle;
		}

		const record = settings as unknown as Record<string, unknown>;
		for (const [key, [min, max]] of Object.entries(NUMBER_SETTINGS)) {
			const value = (patch as Record<string, unknown>)[key];
			if (value === undefined) continue;
			record[key] = clamp(Number(value), min, max, Number(record[key]) || min);
		}
		for (const key of BOOLEAN_SETTINGS) {
			const value = (patch as Record<string, unknown>)[key];
			if (typeof value === 'boolean') record[key] = value;
		}

		if (typeof patch.fontFamily === 'string') {
			settings.fontFamily = patch.fontFamily.trim().slice(0, 300) || settings.fontFamily;
		}
		if (typeof patch.monoFont === 'string') {
			settings.monoFont = patch.monoFont.trim().slice(0, 300) || settings.monoFont;
		}
		if (typeof patch.background === 'string') settings.background = patch.background.slice(0, 4000);
		if (typeof patch.customCss === 'string') settings.customCss = patch.customCss.slice(0, 200_000);
		if (typeof patch.backgroundPosition === 'string') {
			settings.backgroundPosition = patch.backgroundPosition.slice(0, 80) || 'center';
		}
		if (typeof patch.floatingColor === 'string') {
			const value = patch.floatingColor.trim();
			settings.floatingColor = /^#[0-9a-f]{6}$/i.test(value) ? value : '';
		}
		if (
			typeof patch.floatingDensity === 'string' &&
			['compact', 'cozy', 'roomy'].includes(patch.floatingDensity)
		) {
			settings.floatingDensity = patch.floatingDensity as Settings['floatingDensity'];
		}
		if (
			typeof patch.backgroundSizeMode === 'string' &&
			['cover', 'contain', 'auto', 'tile'].includes(patch.backgroundSizeMode)
		) {
			settings.backgroundSizeMode = patch.backgroundSizeMode;
		}
		if (typeof patch.oauthBrowser === 'string') settings.oauthBrowser = patch.oauthBrowser.slice(0, 1000);
		if (patch.oauthBrowserMode === 'builtin' || patch.oauthBrowserMode === 'external') {
			settings.oauthBrowserMode = patch.oauthBrowserMode;
		}
		if (typeof patch.browserProfile === 'string' && patch.browserProfile.trim()) {
			settings.browserProfile = patch.browserProfile.trim().slice(0, 80);
		}
		if (typeof patch.encryptThumbnails === 'boolean') {
			ctx.vault.setEncryptThumbnails(patch.encryptThumbnails);
		}
		if (typeof patch.encryptionVaultName === 'string') {
			settings.encryptionVaultName = patch.encryptionVaultName.trim().slice(0, 80) || 'CloudDockVault';
		}
		if (typeof patch.rclonePath === 'string') {
			settings.rclonePath = patch.rclonePath.trim();
			await rclone.detect(true);
		}

		if (Array.isArray(patch.excludes)) {
			settings.excludes = patch.excludes
				.filter((item): item is string => typeof item === 'string')
				.map((item) => item.trim())
				.filter(Boolean)
				.slice(0, 200);
		}

		if (patch.shellSendTo !== undefined || patch.shellOpenWith !== undefined) {
			try {
				await shellIntegration.apply({
					sendTo: settings.shellSendTo,
					openWith: settings.shellOpenWith
				});
			} catch (error) {
				ctx.log('Could not update shell integration', error);
				const status = await shellIntegration.status().catch(() => null);
				if (status) {
					settings.shellSendTo = status.sendTo;
					settings.shellOpenWith = status.openWith;
				}
			}
		}

		if (patch.launchAtStartup !== undefined) {
			const launch = Boolean(settings.launchAtStartup);
			const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
			try {
				app.setLoginItemSettings({
					openAtLogin: launch,
					path: exe,
					args: app.isPackaged ? [] : [app.getAppPath()]
				});
				if (exe.toLowerCase().endsWith('electron.exe')) {
					// Development runs cannot register themselves reliably.
					settings.launchAtStartup = false;
				}
			} catch (error) {
				ctx.log('Could not update startup setting', error);
			}
		}

		ctx.store.save();
		if (
			patch.autoIndexInterval !== undefined ||
			patch.autoIndexOnChange !== undefined ||
			patch.autoIndexOnStartup !== undefined
		) {
			for (const source of ctx.store.data.sources) indexer.configure(source);
		}
		// Keep the detached dock window in sync with appearance changes.
		ctx.send('settings:changed', settings);
		return settings;
	});

	handle('settings:pickFolder', async () => {
		const options = { title: 'Choose a folder', properties: ['openDirectory' as const] };
		const result = ctx.win
			? await dialog.showOpenDialog(ctx.win, options)
			: await dialog.showOpenDialog(options);
		return result.canceled ? null : result.filePaths[0] ?? null;
	});

	handle('settings:pickFile', async (filters?: { name: string; extensions: string[] }[]) => {
		const options = { title: 'Choose a file', properties: ['openFile' as const], filters };
		const result = ctx.win
			? await dialog.showOpenDialog(ctx.win, options)
			: await dialog.showOpenDialog(options);
		return result.canceled ? null : result.filePaths[0] ?? null;
	});

	handle('settings:downloadRclone', async () => {
		await rclone.ensure();
		return engineStatus();
	});

	handle('backup:info', () => backup.info());

	handle('backup:create', async () => {
		const options = {
			title: `Save a ${APP_NAME} backup`,
			defaultPath: path.join(app.getPath('documents'), defaultBackupName('data')),
			filters: [{ name: `${APP_NAME} backup`, extensions: ['clouddock'] }]
		};
		const result = ctx.win
			? await dialog.showSaveDialog(ctx.win, options)
			: await dialog.showSaveDialog(options);
		if (result.canceled || !result.filePath) return null;
		const destination = result.filePath.endsWith('.clouddock')
			? result.filePath
			: `${result.filePath}.clouddock`;
		return backup.createData(destination);
	});

	handle('backup:createFull', async () => {
		const options = {
			title: `Save a full ${APP_NAME} transfer package`,
			defaultPath: path.join(app.getPath('documents'), defaultBackupName('full')),
			filters: [{ name: 'ZIP archive', extensions: ['zip'] }]
		};
		const result = ctx.win
			? await dialog.showSaveDialog(ctx.win, options)
			: await dialog.showSaveDialog(options);
		if (result.canceled || !result.filePath) return null;
		const destination = result.filePath.toLowerCase().endsWith('.zip')
			? result.filePath
			: `${result.filePath}.zip`;
		return backup.createFull(destination);
	});

	handle('backup:restore', async () => {
		const options = {
			title: `Restore a ${APP_NAME} backup`,
			properties: ['openFile' as const],
			filters: [{ name: `${APP_NAME} backup`, extensions: ['clouddock'] }]
		};
		const result = ctx.win
			? await dialog.showOpenDialog(ctx.win, options)
			: await dialog.showOpenDialog(options);
		if (result.canceled || !result.filePaths[0]) return null;
		const restored = await backup.restore(result.filePaths[0]);
		setTimeout(() => {
			app.relaunch();
			app.exit(0);
		}, 900);
		return restored;
	});

	handle('maintenance:info', async () => {
		const sizes: Record<string, number> = {};
		for (const [key, dir] of Object.entries({
			index: ctx.dirs.index,
			thumbs: ctx.dirs.thumbs,
			temp: ctx.dirs.temp,
			rclone: ctx.dirs.rclone
		})) {
			sizes[key] = (await dirSize(dir).catch(() => ({ bytes: 0, entries: 0 }))).bytes;
		}
		return { dataDir: ctx.userData, portable: true, sizes };
	});

	handle('maintenance:clearCache', async () => {
		const freed =
			(await dirSize(ctx.dirs.thumbs).catch(() => ({ bytes: 0, entries: 0 }))).bytes +
			(await dirSize(ctx.dirs.temp).catch(() => ({ bytes: 0, entries: 0 }))).bytes +
			(await dirSize(path.join(ctx.dirs.rclone, 'cache')).catch(() => ({ bytes: 0, entries: 0 }))).bytes;
		await thumbs.clear();
		await fsp.rm(ctx.dirs.temp, { recursive: true, force: true }).catch(() => undefined);
		ensureDir(ctx.dirs.temp);
		await fsp.rm(path.join(ctx.dirs.rclone, 'cache'), { recursive: true, force: true }).catch(() => undefined);
		ensureDir(path.join(ctx.dirs.rclone, 'cache'));
		await fsp.rm(path.join(ctx.userData, 'hashes.json'), { force: true }).catch(() => undefined);
		if (ctx.win && !ctx.win.isDestroyed()) {
			const session = ctx.win.webContents.session;
			await session.clearCache().catch(() => undefined);
			await session
				.clearStorageData({ storages: ['cachestorage', 'shadercache', 'serviceworkers'] })
				.catch(() => undefined);
		}
		return { ok: true, dataDir: ctx.userData, freedBytes: freed };
	});

	handle('maintenance:run', async (action: MaintenanceAction): Promise<MaintenanceActionResult> => {
		let freed = 0;
		let message = '';
		switch (action) {
			case 'thumbnails': {
				freed = (await dirSize(ctx.dirs.thumbs).catch(() => ({ bytes: 0, entries: 0 }))).bytes;
				await thumbs.clear();
				message = 'Thumbnail cache removed.';
				break;
			}
			case 'indexes': {
				for (const source of [...ctx.store.data.sources]) {
					freed += (await dirSize(ctx.dirs.index).catch(() => ({ bytes: 0, entries: 0 }))).bytes;
					indexer.cancel(source.id);
					indexer.remove(source.id);
					source.indexStatus = 'none';
					source.fileCount = 0;
					source.totalSize = 0;
					source.lastIndexedAt = undefined;
				}
				ctx.store.save();
				ensureDir(ctx.dirs.index);
				message = 'Indexes cleared. Locations can be indexed again.';
				break;
			}
			case 'temp': {
				freed = (await dirSize(ctx.dirs.temp).catch(() => ({ bytes: 0, entries: 0 }))).bytes;
				await fsp.rm(ctx.dirs.temp, { recursive: true, force: true }).catch(() => undefined);
				ensureDir(ctx.dirs.temp);
				message = 'Temporary previews, editor copies and drag files removed.';
				break;
			}
			case 'rcloneCache': {
				freed = (await dirSize(path.join(ctx.dirs.rclone, 'cache')).catch(() => ({ bytes: 0, entries: 0 }))).bytes;
				await fsp.rm(path.join(ctx.dirs.rclone, 'cache'), { recursive: true, force: true }).catch(() => undefined);
				ensureDir(path.join(ctx.dirs.rclone, 'cache'));
				message = 'rclone VFS cache removed.';
				break;
			}
			case 'transfers': {
				transfers.clear();
				message = 'Transfer history cleared.';
				break;
			}
			case 'session': {
				if (ctx.win && !ctx.win.isDestroyed()) {
					const session = ctx.win.webContents.session;
					await session.clearCache().catch(() => undefined);
					await session
						.clearStorageData({ storages: ['cachestorage', 'shadercache', 'serviceworkers'] })
						.catch(() => undefined);
				}
				await fsp.rm(path.join(ctx.userData, 'crashes'), { recursive: true, force: true }).catch(() => undefined);
				message = 'Browser cache and crash reports cleared. No sign-in tokens are stored there.';
				break;
			}
			case 'registry': {
				await shellIntegration.apply({ openWith: false });
				app.setLoginItemSettings({ openAtLogin: false });
				message = 'CloudDock registry entries and the startup entry were removed.';
				break;
			}
			case 'shortcuts': {
				await shellIntegration.apply({ sendTo: false });
				message = 'Send To shortcut removed.';
				break;
			}
			case 'recent': {
				app.clearRecentDocuments();
				message = 'Windows jump-list recent items cleared.';
				break;
			}
			case 'windowState': {
				const settings = ctx.store.data.settings;
				settings.floatingX = -1;
				settings.floatingY = -1;
				settings.floatingMinimized = false;
				ctx.store.save();
				message = 'Floating dock position reset.';
				break;
			}
			case 'everything': {
				for (const dir of [ctx.dirs.thumbs, ctx.dirs.temp, path.join(ctx.dirs.rclone, 'cache')]) {
					freed += (await dirSize(dir).catch(() => ({ bytes: 0, entries: 0 }))).bytes;
				}
				await thumbs.clear();
				await fsp.rm(ctx.dirs.temp, { recursive: true, force: true }).catch(() => undefined);
				ensureDir(ctx.dirs.temp);
				await fsp.rm(path.join(ctx.dirs.rclone, 'cache'), { recursive: true, force: true }).catch(() => undefined);
				ensureDir(path.join(ctx.dirs.rclone, 'cache'));
				for (const source of [...ctx.store.data.sources]) {
					indexer.cancel(source.id);
					indexer.remove(source.id);
					source.indexStatus = 'none';
					source.fileCount = 0;
					source.totalSize = 0;
				}
				transfers.clear();
				await shellIntegration.removeAll().catch(() => undefined);
				app.setLoginItemSettings({ openAtLogin: false });
				app.clearRecentDocuments();
				ctx.store.data.settings.floatingX = -1;
				ctx.store.data.settings.floatingY = -1;
				ctx.store.data.settings.lastMaintenanceAt = Date.now();
				ctx.store.save();
				message =
					'All caches, indexes, transfer history, shell entries and recent items cleared. Locations and settings were kept.';
				break;
			}
			default:
				throw new Error('Unknown maintenance action.');
		}
		ctx.store.data.settings.lastMaintenanceAt = Date.now();
		ctx.store.save();
		return { ok: true, action, message, freedBytes: freed };
	});

	handle('maintenance:purge', async () => {
		const letters = new Set<string>();
		for (const mount of ctx.store.data.mounts) {
			if (mount.type === 'netuse') letters.add(mount.letter);
		}
		for (const mount of mounts.mounts) {
			if (mount.type === 'netuse') letters.add(mount.letter);
		}
		await shellIntegration.removeAll().catch(() => undefined);
		app.setLoginItemSettings({ openAtLogin: false });
		transfers.shutdown();
		await mounts.shutdown().catch((error) => ctx.log('Unmount before purge failed', error));
		purgeAndRestart(ctx.userData, [...letters]);
		return { ok: true };
	});

	handle('security:status', () => ctx.vault.status(ctx.userData));

	handle('security:unlock', async (password: string) => {
		if (!ctx.vault.enabled) return ctx.vault.status(ctx.userData);
		await ctx.vault.unlockAndRestore(String(password ?? ''));
		ctx.store.reload();
		for (const source of ctx.store.data.sources) indexer.configure(source);
		await mounts
			.reconcile()
			.catch((error) => ctx.log('Could not reconcile mounts after unlock', error));
		ctx.vault.emit();
		// Large caches restore while the window is already interactive.
		void ctx.vault
			.decryptCaches()
			.catch((error) => ctx.log('Could not restore encrypted caches', error));
		return ctx.vault.status(ctx.userData);
	});

	handle(
		'security:enable',
		async (password: string, options?: { encryptThumbnails?: boolean }) => {
			if (ctx.vault.enabled) throw new Error('The app lock is already enabled.');
			const encryptThumbnails = options?.encryptThumbnails !== false;
			ctx.store.data.settings.encryptThumbnails = encryptThumbnails;
			ctx.store.save();
			await ctx.vault.enable(String(password ?? ''), { encryptThumbnails });
			ctx.store.save();
			ctx.send('settings:changed', ctx.store.data.settings);
			return ctx.vault.status(ctx.userData);
		}
	);

	handle('security:disable', async (password: string) => {
		if (!ctx.vault.enabled) return ctx.vault.status(ctx.userData);
		ctx.store.save();
		await ctx.vault.disable(String(password ?? ''));
		ctx.store.save();
		return ctx.vault.status(ctx.userData);
	});

	handle('security:changePassword', async (oldPassword: string, newPassword: string) => {
		ctx.vault.changePassword(String(oldPassword ?? ''), String(newPassword ?? ''));
		return ctx.vault.status(ctx.userData);
	});

	handle('security:lockNow', async () => {
		if (!ctx.vault.enabled) return ctx.vault.status(ctx.userData);
		ctx.store.save();
		await ctx.vault.lock();
		ctx.store.locked = true;
		ctx.send('security:changed', ctx.vault.status(ctx.userData));
		return ctx.vault.status(ctx.userData);
	});

	handle('security:forgotPassword', async () => {
		const letters = new Set<string>();
		for (const mount of ctx.store.data.mounts) {
			if (mount.type === 'netuse') letters.add(mount.letter);
		}
		transfers.shutdown();
		await mounts.shutdown().catch((error) => ctx.log('Unmount before wipe failed', error));
		purgeAndRestart(ctx.userData, [...letters]);
		return { ok: true };
	});

	ensureDir(ctx.dirs.temp);
}
