import path from 'node:path';
import { BrowserWindow, Notification } from 'electron';
import type {
	IndexProgress,
	Mount,
	MountActivity,
	Page,
	Settings,
	Source,
	TransferJob
} from '../shared/types';
import { DEFAULT_EXCLUDES } from '../shared/providers';
import { ensureDir } from './util';
import type { SecureVault } from './secure';

export interface PersistedData {
	version: number;
	settings: Settings;
	sources: Source[];
	mounts: Mount[];
	transfers: TransferJob[];
	lastDuplicateScan?: number;
	lastBackupAt?: number;
}

export const DEFAULT_SETTINGS: Settings = {
	accent: '#2499ff',
	theme: 'dark',
	density: 'cozy',
	radius: 8,
	fontFamily:
		"'Inter', 'Segoe UI Variable Text', 'Segoe UI', system-ui, -apple-system, sans-serif",
	fontSize: 14,
	sidebarWidth: 248,
	inspectorWidth: 300,
	inspectorOpen: true,
	gridSize: 168,
	cardStyle: 'glass',
	background: '',
	customCss: '',
	reduceMotion: false,
	excludes: [...DEFAULT_EXCLUDES],
	maxIndexEntries: 400_000,
	autoIndex: true,
	confirmDelete: true,
	firstRun: true,

	fontSizeSmall: 12,
	fontSizeHeading: 22,
	fontSizeDisplay: 30,
	lineHeight: 1.45,
	letterSpacing: 0,
	fontWeight: 400,
	monoFont: "'Cascadia Code', 'JetBrains Mono', Consolas, ui-monospace, monospace",
	sidebarFontSize: 12,
	fileFontSize: 13,

	topbarHeight: 48,
	contentWidth: 0,
	panelPadding: 16,
	rowHeight: 0,
	controlHeight: 0,
	borderWidth: 1,
	iconScale: 100,

	motionSpeed: 100,
	hoverLift: 2,
	panelOpacity: 100,
	panelBlur: 12,
	glowEffects: true,

	backgroundBlur: 18,
	backgroundOpacity: 100,
	backgroundDim: 0,
	backgroundFixed: true,
	backgroundPosition: 'center',
	backgroundSizeMode: 'cover',

	autoIndexInterval: 0,
	autoIndexOnChange: true,
	autoIndexOnStartup: false,
	indexConcurrency: 1,

	floatingTransfers: true,
	floatingMinimized: false,
	floatingX: -1,
	floatingY: -1,
	floatingScreenX: -1,
	floatingScreenY: -1,
	floatingSize: 118,
	floatingWidth: 0,
	floatingFontScale: 108,
	floatingRadius: 18,
	floatingDensity: 'cozy',
	floatingOpacity: 100,
	floatingColor: '',
	floatingShowSpeed: true,
	floatingShowEta: true,
	floatingShowFiles: true,
	floatingAutoHide: false,

	notifications: true,
	notifyStart: true,
	notifyComplete: true,
	notifyErrors: true,
	notifyProgress: false,
	notifyProgressStep: 25,
	notifySound: false,
	notifyFoldersOnly: false,

	oauthBrowser: '',
	oauthBrowserMode: 'builtin',
	browserProfile: 'default',
	oauthCopyLink: true,
	oauthTimeoutMinutes: 20,
	oauthPreferredPort: 53682,

	tutorialSeen: false,

	thumbnailPrefetch: true,
	encryptThumbnails: true,

	editorFontSize: 13,
	editorWordWrap: true,
	editorAutoSave: false,
	editorLineNumbers: true,

	encryptUploadsByDefault: false,
	encryptionVaultName: 'CloudDockVault',

	shellSendTo: false,
	shellOpenWith: false,
	clipboardContextMenu: true,
	launchAtStartup: false,
	backgroundMode: true,
	mountActivityDock: true
};

function defaults(): PersistedData {
	return {
		version: 2,
		settings: { ...DEFAULT_SETTINGS },
		sources: [],
		mounts: [],
		transfers: []
	};
}

export class Store {
	private file: string;
	private vault: SecureVault;
	data: PersistedData;
	locked = false;

	constructor(userData: string, vault: SecureVault) {
		this.file = path.join(userData, 'config.json');
		this.vault = vault;
		this.data = defaults();
		this.load();
	}

	/** Read config.json, decrypting it when the app lock is open. */
	load(): void {
		this.locked = this.vault.locked;
		if (this.locked) {
			this.data = defaults();
			return;
		}
		const loaded = this.vault.readJson<Partial<PersistedData>>(this.file, {});
		const legacyDock = typeof (loaded.settings as Partial<Settings> | undefined)?.floatingFontScale !== 'number';
		const base = defaults();
		this.data = {
			...base,
			...loaded,
			version: 2,
			settings: { ...base.settings, ...(loaded.settings ?? {}) },
			sources: Array.isArray(loaded.sources) ? loaded.sources : [],
			mounts: Array.isArray(loaded.mounts) ? loaded.mounts : [],
			transfers: Array.isArray(loaded.transfers) ? loaded.transfers : []
		};
		// The first dock sizing update shipped with a slightly larger default.
		// Anyone still on the old default gets the new readable size once.
		if (legacyDock && Number(this.data.settings.floatingSize) <= 100) {
			this.data.settings.floatingSize = 118;
		}
		if (!['compact', 'cozy', 'roomy'].includes(this.data.settings.floatingDensity)) {
			this.data.settings.floatingDensity = 'cozy';
		}
		// Repair settings that older versions or manual edits may have damaged.
		if (!Array.isArray(this.data.settings.excludes)) {
			this.data.settings.excludes = [...DEFAULT_EXCLUDES];
		}
		if (!Number.isFinite(this.data.settings.maxIndexEntries)) {
			this.data.settings.maxIndexEntries = 400_000;
		}
		const numericBounds: [keyof Settings, number, number, number][] = [
			['fontSize', 10, 24, 14],
			['fontSizeSmall', 8, 20, 12],
			['fontSizeHeading', 14, 42, 22],
			['fontSizeDisplay', 18, 64, 30],
			['lineHeight', 1, 2.2, 1.45],
			['letterSpacing', -1, 3, 0],
			['fontWeight', 300, 800, 400],
			['sidebarFontSize', 9, 20, 12],
			['fileFontSize', 9, 22, 13],
			['radius', 0, 40, 8],
			['sidebarWidth', 180, 480, 248],
			['inspectorWidth', 220, 640, 300],
			['gridSize', 80, 400, 168],
			['topbarHeight', 36, 96, 48],
			['contentWidth', 0, 2400, 0],
			['panelPadding', 6, 40, 16],
			['rowHeight', 0, 64, 0],
			['controlHeight', 0, 56, 0],
			['borderWidth', 0, 4, 1],
			['iconScale', 70, 160, 100],
			['motionSpeed', 0, 200, 100],
			['hoverLift', 0, 12, 2],
			['panelOpacity', 40, 100, 100],
			['panelBlur', 0, 40, 12],
			['backgroundBlur', 0, 40, 18],
			['backgroundOpacity', 0, 100, 100],
			['backgroundDim', 0, 95, 0],
			['autoIndexInterval', 0, 10080, 0],
			['indexConcurrency', 1, 4, 1],
			['floatingX', -1, 20000, -1],
			['floatingY', -1, 20000, -1],
			['floatingScreenX', -1, 20000, -1],
			['floatingScreenY', -1, 20000, -1],
			['floatingSize', 88, 190, 118],
			['floatingWidth', 0, 620, 0],
			['floatingFontScale', 85, 150, 108],
			['floatingRadius', 10, 32, 18],
			['floatingOpacity', 40, 100, 100],
			['notifyProgressStep', 5, 100, 25],
			['oauthTimeoutMinutes', 2, 60, 20],
			['oauthPreferredPort', 1024, 65535, 53682],
			['editorFontSize', 9, 32, 13]
		];
		for (const [key, min, max, fallback] of numericBounds) {
			const value = Number(this.data.settings[key]);
			(this.data.settings as unknown as Record<string, unknown>)[key] = Number.isFinite(value)
				? Math.max(min, Math.min(max, value))
				: fallback;
		}
		if (typeof this.data.settings.customCss !== 'string') this.data.settings.customCss = '';
		if (typeof this.data.settings.background !== 'string') this.data.settings.background = '';
		if (typeof this.data.settings.monoFont !== 'string' || !this.data.settings.monoFont.trim()) {
			this.data.settings.monoFont = DEFAULT_SETTINGS.monoFont;
		}
		if (!['cover', 'contain', 'auto', 'tile'].includes(this.data.settings.backgroundSizeMode)) {
			this.data.settings.backgroundSizeMode = 'cover';
		}
		if (typeof this.data.settings.backgroundPosition !== 'string') {
			this.data.settings.backgroundPosition = 'center';
		}
		if (!['builtin', 'external'].includes(this.data.settings.oauthBrowserMode)) {
			this.data.settings.oauthBrowserMode = 'builtin';
		}
		if (typeof this.data.settings.browserProfile !== 'string' || !this.data.settings.browserProfile) {
			this.data.settings.browserProfile = 'default';
		}
		// Stable order for existing profiles and new sources.
		this.data.sources.forEach((source, index) => {
			if (!Number.isFinite(Number(source.order))) source.order = index;
			if (source.hidden === undefined) source.hidden = false;
			if (source.locked === undefined) source.locked = false;
			if (source.pinned === undefined) source.pinned = false;
			if (source.watchChanges === undefined) source.watchChanges = false;
			if (source.health === undefined) source.health = 'unknown';
			if (!source.indexRules) source.indexRules = { skipHidden: true };
			if (source.encryption && typeof source.encryption.enabled !== 'boolean') {
				source.encryption.enabled = false;
			}
		});
		this.data.sources.sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
		this.locked = false;
		this.save();
	}

	/** Called after unlock so the app switches from defaults to the real profile. */
	reload(): void {
		this.load();
	}

	save(): void {
		if (this.locked || this.vault.locked) return;
		this.vault.writeJson(this.file, this.data);
	}

	update(mutator: (data: PersistedData) => void): void {
		mutator(this.data);
		this.save();
	}
}

export interface AppDirs {
	userData: string;
	index: string;
	thumbs: string;
	temp: string;
	rclone: string;
	bin: string;
}

export interface Ctx {
	win: BrowserWindow | null;
	userData: string;
	dirs: AppDirs;
	store: Store;
	vault: SecureVault;
	send: (channel: string, payload: unknown) => void;
	log: (message: string, error?: unknown) => void;
	/** Rebuild the notification-area menu after mounts or pinned sources change. */
	refreshTray?: () => void;
	isSmoke: boolean;
}

export function createContext(userData: string, isSmoke: boolean, vault: SecureVault): Ctx {
	const dirs: AppDirs = {
		userData,
		index: path.join(userData, 'index'),
		thumbs: path.join(userData, 'thumbs'),
		temp: path.join(userData, 'temp'),
		rclone: path.join(userData, 'rclone'),
		bin: path.join(userData, 'bin')
	};
	for (const dir of Object.values(dirs)) ensureDir(dir);
	const store = new Store(userData, vault);

	const ctx: Ctx = {
		win: null,
		userData,
		dirs,
		store,
		vault,
		send: (channel, payload) => {
			// Broadcast so the detached transfer dock keeps live progress while
			// the main window is minimized.
			for (const window of BrowserWindow.getAllWindows()) {
				if (!window.isDestroyed()) window.webContents.send(channel, payload);
			}
		},
		log: (message, error) => {
			// Portable mode writes no log files. Diagnostics go to the console
			// only when the app was started from a terminal (dev/smoke).
			if (!isSmoke) {
				console.log(`[CloudDock] ${message}${error ? ` :: ${formatError(error)}` : ''}`);
			}
		},
		isSmoke
	};
	return ctx;
}

function formatError(error: unknown): string {
	if (error instanceof Error) return `${error.message}\n${error.stack ?? ''}`;
	try {
		return JSON.stringify(error);
	} catch {
		return String(error);
	}
}

export function emitIndex(ctx: Ctx, progress: IndexProgress): void {
	ctx.send('index:progress', progress);
}

export function emitTransfer(ctx: Ctx, job: TransferJob): void {
	ctx.send('transfer:update', job);
}

export function emitMounts(ctx: Ctx, mounts: Mount[]): void {
	ctx.send('mounts:changed', mounts);
	ctx.refreshTray?.();
}

export function emitMountActivity(ctx: Ctx, activity: MountActivity[]): void {
	ctx.send('mounts:activity', activity);
}

export function emitToast(ctx: Ctx, type: 'info' | 'error' | 'success', message: string): void {
	ctx.send('toast', { type, message });
}

export function emitNotification(
	ctx: Ctx,
	level: 'info' | 'success' | 'error',
	title: string,
	body: string,
	/** Also show an in-app toast. Transfers already have their own toast. */
	inApp = true
): void {
	if (inApp) ctx.send('notifications', { level, title, body });
	const settings = ctx.store.data.settings;
	if (!settings.notifications) return;
	try {
		if (!Notification.isSupported()) return;
		const notification = new Notification({
			title: title.slice(0, 120),
			body: body.slice(0, 400),
			silent: !settings.notifySound,
			timeoutType: level === 'error' ? 'never' : 'default'
		});
		notification.on('click', () => {
			if (!ctx.win || ctx.win.isDestroyed()) return;
			if (ctx.win.isMinimized()) ctx.win.restore();
			ctx.win.show();
			ctx.win.focus();
			ctx.send('navigate', 'transfers' as Page);
		});
		notification.show();
	} catch {
		/* Windows notifications can be disabled by policy */
	}
}

export function emitNavigate(ctx: Ctx, page: Page): void {
	ctx.send('navigate', page);
}

export function emitOpenWith(ctx: Ctx, paths: string[]): void {
	ctx.send('openwith', paths);
}

/** Tell the renderer that a folder listing changed so it can refresh immediately. */
export function emitFilesChanged(ctx: Ctx, sourceId: string, path?: string): void {
	ctx.send('files:changed', { sourceId, path });
}
