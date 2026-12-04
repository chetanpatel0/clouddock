import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { Readable } from 'node:stream';
import {
	BrowserWindow,
	Menu,
	Tray,
	app,
	dialog,
	ipcMain,
	nativeImage,
	protocol,
	screen,
	shell,
	webContents
} from 'electron';
import { createContext, emitFilesChanged, emitNavigate, emitOpenWith, emitToast, emitTransfer, type Ctx } from './context';
import { IndexService } from './indexer';
import { SearchService } from './search';
import { DuplicateService } from './duplicates';
import { Rclone, extractToken, lineReader, parseStatsLine } from './rclone';
import { MountService, freePort } from './mounts';
import { VolumeService } from './volumes';
import { FileService } from './files';
import { TransferService } from './transfers';
import { ThumbService } from './thumbs';
import { OAuthManager } from './oauth';
import { BuiltinBrowser } from './builtinBrowser';
import { SecureVault } from './secure';
import { BackupService } from './backup';
import { EncryptionService } from './encryption';
import { ShellIntegrationService } from './shellIntegration';
import { addCloudSource, verifyCloudSource } from './sources';
import { registerIpc, type Services } from './ipc';
import { runPowerShell, shortId, sleep } from './util';
import { applyPortablePaths, failPortable, purgeIfPending, resolvePortable } from './portable';
import { APP_ID, APP_NAME, type Page, type Source, type TransferJob } from '../shared/types';
import { PROVIDER_MAP, PROVIDERS } from '../shared/providers';
import { buildBrowserGuide, PROVIDER_LOGIN_URLS } from '../shared/guides';

const isSmoke = process.env.CLOUDDOCK_SMOKE === '1';
const appRoot = path.join(__dirname, '..');
const portable = isSmoke ? null : resolvePortable();

if (isSmoke) {
	const smokeData = path.join(app.getPath('temp'), 'clouddock-smoke');
	try {
		fs.rmSync(smokeData, { recursive: true, force: true });
	} catch {
		/* ignore */
	}
	fs.mkdirSync(smokeData, { recursive: true });
	fs.mkdirSync(path.join(smokeData, 'session'), { recursive: true });
	fs.mkdirSync(path.join(smokeData, 'temp'), { recursive: true });
	app.setPath('userData', smokeData);
	app.setPath('sessionData', path.join(smokeData, 'session'));
	app.setPath('temp', path.join(smokeData, 'temp'));
	app.disableHardwareAcceleration();
} else if (portable) {
	try {
		applyPortablePaths(portable.dataDir);
	} catch (error) {
		failPortable(error);
	}
}

// Keep Chromium's disk footprint near zero. Everything that is still written
// lives inside CloudDockData and is removed by "Remove all traces".
app.commandLine.appendSwitch('disable-http-cache');
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.commandLine.appendSwitch('disk-cache-size', '1');

function mimeFor(file: string): string {
	const ext = file.split('.').pop()?.toLowerCase() ?? '';
	const map: Record<string, string> = {
		jpg: 'image/jpeg',
		jpeg: 'image/jpeg',
		png: 'image/png',
		gif: 'image/gif',
		webp: 'image/webp',
		avif: 'image/avif',
		bmp: 'image/bmp',
		svg: 'image/svg+xml',
		ico: 'image/x-icon',
		mp4: 'video/mp4',
		m4v: 'video/mp4',
		mkv: 'video/x-matroska',
		webm: 'video/webm',
		mov: 'video/quicktime',
		avi: 'video/x-msvideo',
		mp3: 'audio/mpeg',
		wav: 'audio/wav',
		flac: 'audio/flac',
		ogg: 'audio/ogg',
		m4a: 'audio/mp4',
		aac: 'audio/aac',
		pdf: 'application/pdf',
		txt: 'text/plain; charset=utf-8',
		md: 'text/markdown; charset=utf-8',
		json: 'application/json; charset=utf-8',
		csv: 'text/csv; charset=utf-8'
	};
	return map[ext] ?? 'application/octet-stream';
}

protocol.registerSchemesAsPrivileged([
	{
		scheme: 'clouddock-media',
		privileges: {
			standard: true,
			secure: true,
			supportFetchAPI: true,
			stream: true,
			bypassCSP: true
		}
	}
]);

let ctx: Ctx | null = null;
let services: Services | null = null;
let win: BrowserWindow | null = null;
let quitting = false;
let forceQuit = false;
let tray: Tray | null = null;

/**
 * A tiny frameless window that shows the transfer dock above other apps while
 * the main window is minimized. It is created lazily and kept hidden when
 * there is nothing to report.
 */
let dockWindow: BrowserWindow | null = null;
let dockPinned = true;
let dockWantsVisible = false;
let dockReady = false;
let dockSaveTimer: NodeJS.Timeout | undefined;

function clampDock(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

function dockWorkArea(): Electron.Rectangle {
	const display = dockWindow
		? screen.getDisplayMatching(dockWindow.getBounds())
		: screen.getPrimaryDisplay();
	return display.workArea;
}

/** Union of every display so the dock can be dragged across monitors. */
function dockVirtualBounds(): Electron.Rectangle {
	const displays = screen.getAllDisplays();
	if (displays.length === 0) return dockWorkArea();
	const left = Math.min(...displays.map((display) => display.workArea.x));
	const top = Math.min(...displays.map((display) => display.workArea.y));
	const right = Math.max(...displays.map((display) => display.workArea.x + display.workArea.width));
	const bottom = Math.max(...displays.map((display) => display.workArea.y + display.workArea.height));
	return { x: left, y: top, width: right - left, height: bottom - top };
}

function mainWindowHidden(): boolean {
	if (!win || win.isDestroyed()) return true;
	return !win.isVisible() || win.isMinimized();
}

function placeDockWindow(): void {
	if (!dockWindow || dockWindow.isDestroyed()) return;
	const area = dockWorkArea();
	const bounds = dockVirtualBounds();
	const [width, height] = dockWindow.getSize();
	const settings = ctx?.store.data.settings;
	const savedX = Number(settings?.floatingScreenX ?? -1);
	const savedY = Number(settings?.floatingScreenY ?? -1);
	const x =
		savedX >= 0
			? clampDock(savedX, bounds.x, bounds.x + bounds.width - width)
			: area.x + area.width - width - 18;
	const y =
		savedY >= 0
			? clampDock(savedY, bounds.y, bounds.y + bounds.height - height)
			: area.y + area.height - height - 18;
	dockPinned = savedX < 0 || savedY < 0;
	dockWindow.setPosition(Math.round(x), Math.round(y));
}

function syncDockVisibility(): void {
	if (!ctx) return;
	const settings = ctx.store.data.settings;
	const allowed = settings.floatingTransfers || settings.mountActivityDock !== false;
	const shouldShow = allowed && dockWantsVisible && mainWindowHidden();
	if (!shouldShow) {
		hideDockWindow();
		return;
	}
	const window = ensureDockWindow();
	if (!window || !dockReady) return;
	if (dockPinned) placeDockWindow();
	if (!window.isVisible()) window.showInactive();
}

function ensureDockWindow(): BrowserWindow | null {
	if (!ctx) return null;
	const settings = ctx.store.data.settings;
	if (!settings.floatingTransfers && settings.mountActivityDock === false) return null;
	if (dockWindow && !dockWindow.isDestroyed()) return dockWindow;

	dockReady = false;
	const window = new BrowserWindow({
		width: 420,
		height: 300,
		show: false,
		frame: false,
		transparent: true,
		backgroundColor: '#00000000',
		resizable: false,
		movable: true,
		minimizable: false,
		maximizable: false,
		fullscreenable: false,
		closable: false,
		skipTaskbar: true,
		alwaysOnTop: true,
		hasShadow: false,
		focusable: true,
		title: `${APP_NAME} transfers`,
		webPreferences: {
			preload: preloadPath(),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: false,
			spellcheck: false,
			webSecurity: true
		}
	});
	window.setAlwaysOnTop(true, 'floating');
	window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
	installClipboardMenu(window);
	window.webContents.setWindowOpenHandler(({ url }) => {
		if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
		return { action: 'deny' };
	});
	window.webContents.on('will-navigate', (event, url) => {
		const allowed = process.env.VITE_DEV_SERVER_URL;
		if (allowed && url.startsWith(allowed)) return;
		if (url.startsWith('file://')) return;
		event.preventDefault();
		if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
	});

	const devUrl = process.env.VITE_DEV_SERVER_URL;
	if (devUrl) {
		void window.loadURL(`${devUrl}?dock=1`);
	} else {
		void window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), {
			query: { dock: '1' }
		});
	}
	window.webContents.on('did-finish-load', () => {
		dockReady = true;
		syncDockVisibility();
	});
	window.on('closed', () => {
		dockReady = false;
		if (dockWindow === window) dockWindow = null;
	});
	dockWindow = window;
	placeDockWindow();
	return window;
}

function hideDockWindow(): void {
	if (dockWindow && !dockWindow.isDestroyed() && dockWindow.isVisible()) dockWindow.hide();
}

function destroyDockWindow(): void {
	if (dockSaveTimer) {
		clearTimeout(dockSaveTimer);
		dockSaveTimer = undefined;
	}
	if (dockWindow && !dockWindow.isDestroyed()) {
		// Keep a user-moved position even if the window is restored before the
		// debounced save fires.
		saveDockPosition();
		dockWindow.destroy();
	}
	dockWindow = null;
	dockReady = false;
}

function saveDockPosition(): void {
	if (!ctx || !dockWindow || dockWindow.isDestroyed() || dockPinned) return;
	const [x, y] = dockWindow.getPosition();
	ctx.store.data.settings.floatingScreenX = x;
	ctx.store.data.settings.floatingScreenY = y;
	ctx.store.save();
	ctx.send('settings:changed', ctx.store.data.settings);
}

function persistDockPosition(): void {
	if (dockSaveTimer) clearTimeout(dockSaveTimer);
	dockSaveTimer = setTimeout(() => {
		dockSaveTimer = undefined;
		saveDockPosition();
	}, 250);
}

function registerDockIpc(): void {
	ipcMain.handle('dock:visible', (_event, visible: unknown) => {
		dockWantsVisible = Boolean(visible);
		syncDockVisibility();
	});

	ipcMain.handle('dock:resize', (_event, widthValue: unknown, heightValue: unknown) => {
		if (!dockWindow || dockWindow.isDestroyed()) return;
		const width = Math.round(clampDock(Number(widthValue) || 0, 140, 680));
		const height = Math.round(clampDock(Number(heightValue) || 0, 110, 760));
		const settings = ctx?.store.data.settings;
		const reset =
			Number(settings?.floatingScreenX ?? -1) < 0 || Number(settings?.floatingScreenY ?? -1) < 0;
		if (reset) {
			dockPinned = true;
			dockWindow.setSize(width, height);
			placeDockWindow();
			return;
		}
		const bounds = dockWindow.getBounds();
		const x = dockPinned ? bounds.x + bounds.width - width : bounds.x;
		const y = dockPinned ? bounds.y + bounds.height - height : bounds.y;
		dockWindow.setBounds({ x, y, width, height });
	});

	ipcMain.handle('dock:moveTo', (_event, xValue: unknown, yValue: unknown) => {
		if (!dockWindow || dockWindow.isDestroyed()) return;
		const x = Number(xValue);
		const y = Number(yValue);
		if (!Number.isFinite(x) || !Number.isFinite(y)) return;
		const bounds = dockVirtualBounds();
		const [width, height] = dockWindow.getSize();
		const nextX = clampDock(Math.round(x), bounds.x, bounds.x + bounds.width - width);
		const nextY = clampDock(Math.round(y), bounds.y, bounds.y + bounds.height - height);
		dockWindow.setPosition(nextX, nextY);
		dockPinned = false;
		persistDockPosition();
	});

	ipcMain.handle('dock:moveBy', (_event, dxValue: unknown, dyValue: unknown) => {
		if (!dockWindow || dockWindow.isDestroyed()) return;
		const dx = Number(dxValue);
		const dy = Number(dyValue);
		if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
		const [x, y] = dockWindow.getPosition();
		const bounds = dockVirtualBounds();
		const [width, height] = dockWindow.getSize();
		const nextX = clampDock(x + Math.round(dx), bounds.x, bounds.x + bounds.width - width);
		const nextY = clampDock(y + Math.round(dy), bounds.y, bounds.y + bounds.height - height);
		dockWindow.setPosition(nextX, nextY);
		dockPinned = false;
		persistDockPosition();
	});

	ipcMain.handle('dock:moveEnd', () => {
		if (dockSaveTimer) {
			clearTimeout(dockSaveTimer);
			dockSaveTimer = undefined;
		}
		saveDockPosition();
	});

	ipcMain.handle('dock:openMain', () => {
		if (!win || win.isDestroyed()) return;
		if (win.isMinimized()) win.restore();
		win.show();
		win.focus();
		if (ctx) emitNavigate(ctx, 'transfers');
		hideDockWindow();
	});
}

function preloadPath(): string {
	const candidates = ['preload.js', 'preload.mjs', 'preload.cjs'].map((file) =>
		path.join(__dirname, file)
	);
	return candidates.find((file) => fs.existsSync(file)) ?? candidates[0];
}

function appIcon(): string | undefined {
	const candidates = app.isPackaged
		? [path.join(process.resourcesPath, 'icon.png'), path.join(process.resourcesPath, 'build', 'icon.png')]
		: [path.join(appRoot, 'build', 'icon.png')];
	return candidates.find((file) => fs.existsSync(file));
}

/** Reopen or focus the main window, recreating it if it was destroyed. */
function showMainWindow(page?: Page): void {
	if (!win || win.isDestroyed()) {
		win = createWindow();
		wireMainWindow(win);
	}
	if (win.isMinimized()) win.restore();
	win.show();
	win.focus();
	if (page && ctx) emitNavigate(ctx, page);
}

function ensureTray(): void {
	if (isSmoke || tray) return;
	const icon = appIcon();
	if (!icon) return;
	const image = nativeImage.createFromPath(icon);
	tray = new Tray(image.isEmpty() ? icon : image.resize({ width: 16, height: 16 }));
	const refresh = () => {
		if (!tray || tray.isDestroyed()) return;
		try {
			const mounted = services?.mounts.mounts ?? [];
			tray.setToolTip(
				`${APP_NAME} is running in the background${
					mounted.length
						? ` · ${mounted.length} drive${mounted.length === 1 ? '' : 's'} mounted`
						: ''
				}`
			);
			tray.setContextMenu(buildTrayMenu());
		} catch (error) {
			ctx?.log('Could not refresh the tray menu', error);
		}
	};
	if (ctx) ctx.refreshTray = refresh;
	refresh();
	tray.on('click', () => showMainWindow());
	tray.on('double-click', () => showMainWindow());
}

function trayError(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function trayMount(sourceId: string): void {
	const mountService = services?.mounts;
	if (!mountService) return;
	void mountService.mount({ sourceId, type: 'rclone' }).catch((error) => {
		if (ctx) emitToast(ctx, 'error', trayError(error));
		showMainWindow('mounts');
	});
}

function trayUnmount(id: string): void {
	const mountService = services?.mounts;
	if (!mountService) return;
	void mountService.unmount(id).catch((error) => {
		if (ctx) emitToast(ctx, 'error', trayError(error));
		showMainWindow('mounts');
	});
}

/**
 * The notification-area menu mirrors the Locations page: quick mount/unmount
 * actions for every active drive, plus one-click mount entries for pinned
 * providers. It is rebuilt whenever mounts or source pins change.
 */
function buildTrayMenu(): Menu {
	const allMounts = services?.mounts.mounts ?? [];
	const sources = ctx?.store.data.sources ?? [];
	const mountedSources = new Set(
		allMounts
			.filter((mount) => mount.status !== 'error')
			.map((mount) => mount.sourceId)
			.filter((id): id is string => Boolean(id))
	);
	const mountable = sources.filter(
		(source) => source.kind === 'cloud' && !source.hidden && !mountedSources.has(source.id)
	);
	const pinned = mountable.filter((source) => source.pinned);
	const items: Electron.MenuItemConstructorOptions[] = [
		{ label: `Open ${APP_NAME}`, click: () => showMainWindow() },
		{ label: 'Mounted drives', click: () => showMainWindow('mounts') },
		{ label: 'Transfers', click: () => showMainWindow('transfers') },
		{ type: 'separator' },
		{
			label: 'Mount all cloud drives',
			enabled: mountable.length > 0,
			click: () => {
				void services?.mounts.mountAll().then((result) => {
					if (result.failed.length > 0) showMainWindow('mounts');
				});
			}
		},
		{
			label: 'Unmount all drives',
			enabled: allMounts.length > 0,
			click: () => {
				void services?.mounts.unmountAll();
			}
		}
	];

	if (pinned.length > 0) {
		items.push({
			label: `Mount pinned provider${pinned.length === 1 ? '' : 's'}`,
			submenu: pinned.slice(0, 12).map((source) => ({
				label: source.name,
				click: () => trayMount(source.id)
			}))
		});
	}

	if (allMounts.length > 0) {
		const entries: Electron.MenuItemConstructorOptions[] = allMounts
			.slice(0, 12)
			.map((mount) => ({
				label: `Unmount ${mount.letter} · ${mount.label || mount.sourceName}`,
				click: () => trayUnmount(mount.id)
			}));
		if (allMounts.length > 12) {
			entries.push({
				label: `${allMounts.length - 12} more…`,
				click: () => showMainWindow('mounts')
			});
		}
		items.push({ label: 'Unmount a drive', submenu: entries });
	}

	items.push(
		{ type: 'separator' },
		{
			label: `Exit ${APP_NAME} completely`,
			click: () => {
				forceQuit = true;
				app.quit();
			}
		}
	);
	return Menu.buildFromTemplate(items);
}

function destroyTray(): void {
	if (!tray) return;
	if (ctx) ctx.refreshTray = undefined;
	tray.destroy();
	tray = null;
}

interface WindowState {
	x?: number;
	y?: number;
	width?: number;
	height?: number;
	maximized?: boolean;
}

function windowStateFile(): string | null {
	return ctx ? path.join(ctx.userData, 'window.json') : null;
}

function readWindowState(): WindowState {
	const file = windowStateFile();
	if (!file) return {};
	try {
		const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as WindowState;
		return parsed && typeof parsed === 'object' ? parsed : {};
	} catch {
		return {};
	}
}

function writeWindowState(window: BrowserWindow): void {
	const file = windowStateFile();
	if (!file || window.isDestroyed()) return;
	const bounds = window.isMaximized() || window.isMinimized() ? window.getNormalBounds() : window.getBounds();
	try {
		fs.writeFileSync(
			file,
			JSON.stringify({
				x: bounds.x,
				y: bounds.y,
				width: bounds.width,
				height: bounds.height,
				maximized: window.isMaximized()
			}),
			'utf8'
		);
	} catch {
		/* window state is cosmetic */
	}
}

/** Paths passed by the Send To shortcut or the Open With verbs. */
function shellLaunchPaths(argv: string[]): string[] | null {
	const index = argv.findIndex(
		(arg) => arg === '--clouddock-upload' || arg === '--clouddock-open'
	);
	if (index < 0) return null;
	const paths = argv
		.slice(index + 1)
		.filter((arg) => !arg.startsWith('--'))
		.map((arg) => arg.replace(/^"(.*)"$/, '$1'))
		.filter((arg) => {
			try {
				return fs.existsSync(arg);
			} catch {
				return false;
			}
		});
	return paths.length ? paths : null;
}

let pendingOpenWith: string[] | null = null;

function deliverOpenWith(): void {
	if (!pendingOpenWith || !ctx || !win || win.webContents.isLoading()) return;
	const paths = pendingOpenWith;
	pendingOpenWith = null;
	emitOpenWith(ctx, paths);
	emitNavigate(ctx, 'files');
}

function queueOpenWith(paths: string[] | null): void {
	if (!paths?.length) return;
	pendingOpenWith = [...(pendingOpenWith ?? []), ...paths];
	if (!win) return;
	if (win.isMinimized()) win.restore();
	win.show();
	win.focus();
	deliverOpenWith();
}

function installClipboardMenu(window: BrowserWindow): void {
	window.webContents.on('context-menu', (_event, params) => {
		if (ctx && ctx.store.data.settings.clipboardContextMenu === false) return;
		const items: Electron.MenuItemConstructorOptions[] = [];
		if (params.isEditable) {
			items.push(
				{ role: 'cut', enabled: params.editFlags.canCut },
				{ role: 'copy', enabled: params.editFlags.canCopy },
				{ role: 'paste', enabled: params.editFlags.canPaste },
				{ type: 'separator' },
				{ role: 'selectAll' }
			);
		} else if (params.selectionText.trim()) {
			items.push({ role: 'copy' });
		}
		if (!items.length) return;
		Menu.buildFromTemplate(items).popup({ window });
	});
}

function wireMainWindow(window: BrowserWindow): void {
	win = window;
	if (ctx) ctx.win = window;
	window.on('minimize', () => {
		// The dock renderer reports back whether it has anything to show.
		ensureDockWindow();
		syncDockVisibility();
	});
	window.on('restore', () => syncDockVisibility());
	// Closing to the notification area hides (but does not minimize) the
	// window, so both events must be able to hand off to the floating dock.
	window.on('hide', () => {
		ensureDockWindow();
		syncDockVisibility();
	});
	window.on('show', () => syncDockVisibility());
	window.on('closed', () => {
		destroyDockWindow();
		if (win === window) win = null;
		if (ctx) ctx.win = null;
	});
}

function createWindow(): BrowserWindow {
	const icon = appIcon();
	const state = readWindowState();
	const window = new BrowserWindow({
		width: state.width ?? 1380,
		height: state.height ?? 880,
		x: state.x,
		y: state.y,
		minWidth: 1060,
		minHeight: 700,
		show: false,
		backgroundColor: '#1b1b26',
		title: APP_NAME,
		icon,
		titleBarStyle: 'hidden',
		titleBarOverlay: {
			color: '#1b1b26',
			symbolColor: '#c8c9d4',
			height: 48
		},
		webPreferences: {
			preload: preloadPath(),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: false,
			spellcheck: false,
			webSecurity: true
		}
	});

	if (state.maximized) window.maximize();
	installClipboardMenu(window);

	let saveTimer: NodeJS.Timeout | undefined;
	const persist = () => {
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = setTimeout(() => {
			saveTimer = undefined;
			writeWindowState(window);
		}, 500);
	};
	window.on('resize', persist);
	window.on('move', persist);
	window.on('close', (event) => {
		if (saveTimer) clearTimeout(saveTimer);
		writeWindowState(window);
		if (isSmoke || forceQuit || quitting) return;
		// Background mode: closing the window keeps uploads, indexing and
		// mounted drives alive. Quit explicitly from the tray icon.
		if (ctx?.store.data.settings.backgroundMode !== false) {
			event.preventDefault();
			window.hide();
			ensureTray();
		}
	});

	// ready-to-show is the ideal moment, but some GPU/driver combinations never
	// emit it for a hidden window. Reveal on load as well so the app can never
	// start invisibly.
	const reveal = () => {
		if (window.isDestroyed() || window.isVisible()) return;
		window.show();
	};
	window.once('ready-to-show', reveal);
	window.webContents.once('did-finish-load', () => setTimeout(reveal, 150));
	window.webContents.on('did-finish-load', () => {
		// Shell drops arrive before React has mounted its listeners.
		setTimeout(deliverOpenWith, 900);
	});
	setTimeout(reveal, 5000).unref();

	window.webContents.setWindowOpenHandler(({ url }) => {
		if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
		return { action: 'deny' };
	});
	window.webContents.on('will-navigate', (event, url) => {
		const allowed = process.env.VITE_DEV_SERVER_URL;
		if (allowed && url.startsWith(allowed)) return;
		if (url.startsWith('file://')) return;
		event.preventDefault();
		if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
	});

	const devUrl = process.env.VITE_DEV_SERVER_URL;
	if (devUrl) {
		void window.loadURL(devUrl);
		if (process.env.CLOUDDOCK_DEVTOOLS === '1') window.webContents.openDevTools({ mode: 'detach' });
	} else {
		void window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
	}
	return window;
}

/**
 * Dropbox's `shared_files` option is a read-only listing mode. Older builds
 * exposed it as a checkbox, and any source saved with it enabled fails every
 * upload with "not supported in shared files mode". Repair those configs once
 * at startup so existing users do not have to recreate the source.
 */
async function repairDropboxSharedFiles(services: Services): Promise<void> {
	if (!ctx) return;
	for (const source of ctx.store.data.sources) {
		if (source.kind !== 'cloud' || source.provider !== 'dropbox' || !source.remote) continue;
		try {
			const raw = await services.rclone.rawRemoteConfig(source.remote);
			if (!/^\s*shared_files\s*=\s*true\s*$/im.test(raw)) continue;
			await services.rclone.configUpdate(source.remote, { shared_files: 'false' });
			ctx.log(`Turned off read-only shared_files mode for Dropbox source ${source.name}`);
		} catch (error) {
			ctx.log(`Could not repair Dropbox source ${source.name}`, error);
		}
	}
}

async function seedDemo(services: Services): Promise<void> {
	if (!ctx) return;
	const demo = path.join(ctx.userData, 'Demo Library');
	const dirs = ['Photos', 'Documents', 'Projects', 'Archive'].map((name) => path.join(demo, name));
	for (const dir of dirs) await fsp.mkdir(dir, { recursive: true });

	// Generate a handful of colourful images so the UI has real thumbnails.
	const script = `
Add-Type -AssemblyName System.Drawing
$colors = @(
  @('#7c6cff','#22d3ee'), @('#f472b6','#fb923c'), @('#34d399','#0ea5e9'),
  @('#f59e0b','#ef4444'), @('#8b5cf6','#ec4899'), @('#14b8a6','#84cc16')
)
$i = 0
foreach ($pair in $colors) {
  $bmp = New-Object System.Drawing.Bitmap 1200,800
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $rect = New-Object System.Drawing.Rectangle 0,0,1200,800
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, [System.Drawing.ColorTranslator]::FromHtml($pair[0]), [System.Drawing.ColorTranslator]::FromHtml($pair[1]), 35
  $g.FillRectangle($brush, $rect)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(70,255,255,255)), 3
  for ($c = 0; $c -lt 5; $c++) {
    $x = 150 + ($c * 210); $y = 170 + (($c % 3) * 120)
    $g.DrawEllipse($pen, $x, $y, 260, 260)
    $g.DrawLine($pen, $x, $y, $x + 420, $y + 300)
  }
  $g.Dispose()
  $bmp.Save("${path.join(demo, 'Photos')}\\gradient-$i.png", [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  $i++
}
`;
	try {
		await new Promise<void>((resolve, reject) => {
			const child = spawn('powershell.exe', ['-NoProfile', '-Command', script], { windowsHide: true });
			child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`seed images failed ${code}`))));
			child.on('error', reject);
		});
	} catch (error) {
		ctx.log('Could not generate demo images', error);
	}

	await fsp.writeFile(
		path.join(demo, 'Documents', 'welcome.md'),
		`# Welcome to CloudDock\n\nThis is a demo library created for the smoke test.\n\n- Index local drives\n- Connect cloud accounts\n- Mount a drive letter\n- Find duplicates\n\nEverything stays on this machine.\n`,
		'utf8'
	);
	await fsp.writeFile(
		path.join(demo, 'Documents', 'budget.csv'),
		`Month,Income,Expenses,Saved\nJanuary,5200,3900,1300\nFebruary,5200,4100,1100\nMarch,5600,3800,1800\nApril,5600,4300,1300\n`,
		'utf8'
	);
	await fsp.writeFile(
		path.join(demo, 'Projects', 'index-notes.ts'),
		`// Demo project notes\nexport const sources = ['local', 'cloud'] as const;\nexport function mount(letter: string) {\n\treturn \`mounted \${letter}\`;\n}\n`,
		'utf8'
	);
	await fsp.copyFile(
		path.join(demo, 'Photos', 'gradient-0.png'),
		path.join(demo, 'Photos', 'gradient-0-copy.png')
	);
	await fsp.copyFile(
		path.join(demo, 'Photos', 'gradient-1.png'),
		path.join(demo, 'Archive', 'gradient-1-backup.png')
	);

	const existing = ctx.store.data.sources.find((source) => source.name === 'Demo Library');
	if (!existing) {
		const source = {
			id: shortId('src_'),
			name: 'Demo Library',
			kind: 'local' as const,
			provider: 'local' as const,
			root: demo,
			color: '#7c6cff',
			createdAt: Date.now(),
			indexStatus: 'none' as const,
			fileCount: 0,
			totalSize: 0,
			indexEnabled: true
		};
		ctx.store.data.sources.push(source);
		ctx.store.save();
		await services.indexer.start(source);
	}
}

async function runSmoke(services: Services): Promise<void> {
	if (!ctx || !win) return;
	const smokeDir = app.isPackaged
		? path.join(app.getPath('userData'), 'smoke')
		: path.join(appRoot, 'smoke');
	fs.mkdirSync(smokeDir, { recursive: true });
	const results: Record<string, unknown> = {};
	let smokeVaultSource: Source | null = null;
	try {
		const source = ctx.store.data.sources[0];
		results.source = source?.name;
		results.indexed = services.indexer.load(source.id).length;
		results.stats = services.indexer.allStats();
		results.search = services.search.search('gradient', {}).slice(0, 5);
		const dup = await services.duplicates.scan();
		results.duplicates = { groups: dup.groups.length, reclaimable: dup.reclaimable };

		// Every catalog provider needs a usable form or a browser/config path.
		try {
			const fieldKeys = (id: string): string[] => {
				const def = PROVIDERS.find((item) => item.id === id);
				return [...(def?.fields ?? []), ...(def?.advancedFields ?? [])].map((field) => field.key);
			};
			results.providers = {
				count: PROVIDERS.length,
				oauth: PROVIDERS.filter((item) => item.auth === 'oauth').length,
				staticWithoutFields: PROVIDERS.filter(
					(item) =>
						item.auth === 'static' &&
						item.id !== 'local' &&
						item.fields.length + (item.advancedFields?.length ?? 0) === 0
				).map((item) => item.id),
				linkboxToken: fieldKeys('linkbox').includes('token'),
				jottacloudLoginToken: fieldKeys('jottacloud').includes('config_login_token'),
				teraboxCookie: fieldKeys('terabox').includes('cookie')
			};
		} catch (error) {
			results.providers = { error: error instanceof Error ? error.message : String(error) };
		}

		// Real rclone stats must parse even when the line is split across chunks.
		try {
			const real = parseStatsLine(
				'2026/11/28 12:12:16 INFO  :    10.996 MiB / 100 MiB, 11%, 20.9 MiB/s, ETA 4s'
			);
			const prefixed = parseStatsLine(
				'Transferred:   1.5 MiB / 2 MiB, 75%, 1.2 MiB/s, ETA 1s'
			);
			const zero = parseStatsLine('2026/11/28 12:12:16 INFO  : 0 B / 8 MiB, 0%, 0 B/s, ETA -');
			const lines: string[] = [];
			const feed = lineReader((line) => lines.push(line));
			const sample = '2026/11/28 12:12:16 INFO  : 2 MiB / 4 MiB, 50%, 1 MiB/s, ETA 2s\r\n';
			feed(Buffer.from(sample.slice(0, 18)));
			feed(Buffer.from(sample.slice(18)));
			results.progressParser = {
				real: real
					? { done: real.bytesDone, total: real.bytesTotal, percent: real.percent }
					: null,
				prefixed: prefixed?.percent ?? null,
				zero: zero?.percent ?? null,
				splitLines: lines.length
			};
		} catch (error) {
			results.progressParser = {
				error: error instanceof Error ? error.message : String(error)
			};
		}

		// A plain local upload must paint intermediate percentages, not 0 then 100.
		try {
			const progressFile = path.join(smokeDir, 'progress-large.bin');
			fs.writeFileSync(progressFile, '');
			fs.truncateSync(progressFile, 192 * 1024 * 1024);
			const jobs = await services.files.importPaths(source.id, 'SmokeProgress', [progressFile], {});
			const jobId = jobs[0]?.id;
			const samples = new Set<number>();
			let status = 'none';
			const deadline = Date.now() + 30_000;
			while (jobId && Date.now() < deadline) {
				const current = services.transfers.list().find((item) => item.id === jobId);
				if (current) {
					if (current.status === 'running') samples.add(current.percent);
					if (['done', 'error', 'cancelled'].includes(current.status)) {
						status = current.status;
						break;
					}
				}
				await new Promise((resolve) => setTimeout(resolve, 40));
			}
			results.progress = {
				status,
				samples: [...samples].sort((a, b) => a - b),
				intermediate: [...samples].filter((value) => value > 0 && value < 100).length
			};
			fs.rmSync(path.join(source.root, 'SmokeProgress'), { recursive: true, force: true });
			fs.rmSync(progressFile, { force: true });
		} catch (error) {
			results.progress = { error: error instanceof Error ? error.message : String(error) };
		}

		const mount = await services.mounts.mount({
			type: 'subst',
			target: path.join(source.root, 'Photos')
		});
		results.mount = { letter: mount.letter, exists: fs.existsSync(`${mount.letter}\\`) };
		await services.mounts.unmount(mount.id);
		results.unmounted = !fs.existsSync(`${mount.letter}\\`);

		// Bulk unmount must clear every record in the same tick, then detach
		// the drive letters in the background. This is the action behind the
		// Locations page, sidebar and tray "Unmount all drives" entries.
		try {
			const letters: string[] = [];
			for (const folder of ['Photos', 'Documents']) {
				const bulkMount = await services.mounts.mount({
					type: 'subst',
					target: path.join(source.root, folder)
				});
				letters.push(bulkMount.letter);
			}
			const before = services.mounts.mounts.length;
			const started = Date.now();
			const bulk = await services.mounts.unmountAll();
			const recordsMs = Date.now() - started;
			const remaining = services.mounts.mounts.length;
			let lettersGone = false;
			const bulkDeadline = Date.now() + 12_000;
			while (Date.now() < bulkDeadline) {
				if (letters.every((letter) => !fs.existsSync(`${letter}\\`))) {
					lettersGone = true;
					break;
				}
				await sleep(250);
			}
			results.unmountAll = {
				before,
				unmounted: bulk.unmounted,
				remaining,
				lettersGone,
				recordsMs
			};
		} catch (error) {
			results.unmountAll = { error: error instanceof Error ? error.message : String(error) };
		}

		// Mounted drives use `rclone about` so Explorer reports provider
		// capacity instead of the VFS cache disk. Verify the query works.
		try {
			const aboutRemote = `cdock_smoke_about_${Date.now()}`;
			await services.rclone.createRemote(aboutRemote, 'local', {});
			const quota = await services.rclone.about(`${aboutRemote}:${source.root}`);
			await services.rclone.deleteRemote(aboutRemote);
			results.quota = {
				total: Boolean(quota?.total && quota.total > 0),
				used: Boolean(quota?.used && quota.used > 0),
				free: Boolean(quota?.free && quota.free > 0)
			};
		} catch (error) {
			results.quota = { error: error instanceof Error ? error.message : String(error) };
		}

		// Verify the exact byte count CloudDock passes to rclone becomes the
		// capacity Windows reports for the mounted drive. rclone parses a bare
		// number as KiB, so this guards the `b` suffix in startMount.
		try {
			const winfsp = await services.rclone.isWinFspInstalled();
			if (!winfsp.installed) {
				results.mountSize = { skipped: 'WinFsp is not installed' };
			} else {
				const sizeRemote = `cdock_smoke_size_${Date.now()}`;
				const sizeDir = path.join(smokeDir, 'size-data');
				fs.mkdirSync(sizeDir, { recursive: true });
				await services.rclone.createRemote(sizeRemote, 'local', {});
				const letter = services.mounts.freeLetter();
				const port = await freePort();
				const expected = 1_099_511_627_776; // 1 TiB
				const child = await services.rclone.startMount(
					`${sizeRemote}:${sizeDir}`,
					letter,
					'SmokeSize',
					port,
					expected
				);
				try {
					await services.rclone.waitForMount(letter, child, 30_000);
					await sleep(1200);
					const out = await runPowerShell(
						`Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='${letter}'" | Select-Object -ExpandProperty Size`,
						15_000
					);
					const reported = Number(out.trim());
					results.mountSize = { expected, reported, match: reported === expected };
				} finally {
					await services.rclone.unmountRc(port, letter).catch(() => undefined);
					await sleep(500);
					if (child.pid) await services.rclone.killTree(child.pid).catch(() => undefined);
					await services.rclone.deleteRemote(sizeRemote).catch(() => undefined);
				}
			}
		} catch (error) {
			results.mountSize = { error: error instanceof Error ? error.message : String(error) };
		}

		// Live Explorer activity and forced removal: mount a temporary cloud
		// source, write through the drive with a bandwidth limit, confirm the
		// RC stats surface progress, then remove the source mid-upload.
		try {
			const liveRemote = `cdock_smoke_live_${Date.now()}`;
			const liveDir = path.join(smokeDir, 'live-data');
			fs.mkdirSync(liveDir, { recursive: true });
			await services.rclone.createRemote(liveRemote, 'local', {});
			const liveSource: Source = {
				id: shortId('src_'),
				name: 'Smoke Live Mount',
				kind: 'cloud',
				provider: 'local',
				root: `${liveRemote}:${liveDir}`,
				color: '#7c6cff',
				createdAt: Date.now(),
				indexStatus: 'none',
				fileCount: 0,
				totalSize: 0,
				indexEnabled: false
			};
			ctx.store.data.sources.push(liveSource);
			ctx.store.save();

			// The tray menu mirrors the Locations page. A pinned cloud source
			// must add its mount entry without requiring the tray window.
			try {
				const wasPinned = liveSource.pinned;
				liveSource.pinned = true;
				const trayMenu = buildTrayMenu();
				const labels = trayMenu.items.map((item) => item.label);
				const pinnedMenu = trayMenu.items.find((item) =>
					item.label.startsWith('Mount pinned provider')
				);
				results.trayMenu = {
					mountAll: labels.includes('Mount all cloud drives'),
					unmountAll: labels.includes('Unmount all drives'),
					pinned: (pinnedMenu?.submenu?.items ?? []).map((item) => item.label),
					quit: labels.some((label) => label.startsWith('Exit '))
				};
				liveSource.pinned = wasPinned;
			} catch (error) {
				results.trayMenu = { error: error instanceof Error ? error.message : String(error) };
			}

			const bigFile = path.join(smokeDir, 'live-upload.bin');
			fs.writeFileSync(bigFile, '');
			fs.truncateSync(bigFile, 96 * 1024 * 1024);
			process.env.RCLONE_BWLIMIT = '2M';
			const liveMount = await services.mounts.mount({
				sourceId: liveSource.id,
				type: 'rclone'
			});
			delete process.env.RCLONE_BWLIMIT;
			const mountedBefore = fs.existsSync(`${liveMount.letter}\\`);
			let volumeLabel = '';
			try {
				await sleep(700);
				volumeLabel = (
					await runPowerShell(
						`(Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='${liveMount.letter}'").VolumeName`,
						15_000
					)
				).trim();
			} catch {
				/* reported as volumeLabelOk false below */
			}
			const target = path.join(`${liveMount.letter}\\`, 'live-upload.bin');
			await fsp.copyFile(bigFile, target);
			let liveActivity: ReturnType<typeof services.mounts.activitySnapshot>[number] | null = null;
			const activityDeadline = Date.now() + 30_000;
			while (Date.now() < activityDeadline) {
				const snapshot = services.mounts
					.activitySnapshot()
					.find((item) => item.mountId === liveMount.id);
				if (snapshot?.active && (snapshot.files.length > 0 || snapshot.bytes > 0)) {
					liveActivity = snapshot;
					break;
				}
				await sleep(250);
			}
			let duplicateBlocked = false;
			try {
				await services.mounts.mount({ sourceId: liveSource.id, type: 'rclone' });
			} catch {
				duplicateBlocked = true;
			}
			const removeStarted = Date.now();
			await services.mounts.removeSource(liveSource.id);
			const removeMs = Date.now() - removeStarted;
			const recordGone = !services.mounts.mounts.some((item) => item.id === liveMount.id);
			let letterGone = false;
			const letterDeadline = Date.now() + 15_000;
			while (Date.now() < letterDeadline) {
				if (!fs.existsSync(`${liveMount.letter}\\`)) {
					letterGone = true;
					break;
				}
				await sleep(250);
			}
			results.mountActivity = {
				mounted: mountedBefore,
				volumeLabel,
				volumeLabelOk: volumeLabel === 'Local folder - Smoke Live Mount',
				active: Boolean(liveActivity?.active),
				files: liveActivity?.files.length ?? 0,
				percent: liveActivity?.percent ?? 0,
				speed: liveActivity?.speed ?? 0,
				duplicateBlocked,
				removeMs,
				recordGone,
				letterGone
			};
			ctx.store.data.sources = ctx.store.data.sources.filter(
				(item) => item.id !== liveSource.id
			);
			ctx.store.save();
			await services.rclone.deleteRemote(liveRemote).catch(() => undefined);
			fs.rmSync(liveDir, { recursive: true, force: true });
			fs.rmSync(bigFile, { force: true });
		} catch (error) {
			delete process.env.RCLONE_BWLIMIT;
			results.mountActivity = {
				error: error instanceof Error ? error.message : String(error)
			};
		}

		// End-to-end vault check: create, encrypted upload, decrypt, lock, unlock.
		try {
			smokeVaultSource = source;
			// Two simultaneous creates must share one vault and one crypt remote.
			const [created] = await Promise.all([
				services.encryption.create(source, 'clouddock-smoke-pass', 'SmokeVault'),
				services.encryption.create(source, 'clouddock-smoke-pass', 'SmokeVault')
			]);
			const configPath = path.join(ctx.dirs.rclone, 'rclone.conf');
			const countCryptRemotes = () => {
				if (!fs.existsSync(configPath)) return 0;
				return fs
					.readFileSync(configPath, 'utf8')
					.split(/\r?\n/)
					.filter((line) => /^\[cdcrypt_/.test(line.trim())).length;
			};
			const cryptRemotesBefore = countCryptRemotes();
			const secret = path.join(smokeDir, 'vault-secret.txt');
			fs.writeFileSync(
				secret,
				`top secret from CloudDock smoke\n${'x'.repeat(4 * 1024 * 1024)}`,
				'utf8'
			);
			const vaultSamples = new Set<number>();
			let vaultStatus = 'none';
			process.env.RCLONE_BWLIMIT = '1M';
			try {
				const jobs = await services.files.importPaths(source.id, '', [secret], { encrypt: true });
				const jobId = jobs[0]?.id;
				const deadline = Date.now() + 60_000;
				while (jobId && Date.now() < deadline) {
					const current = services.transfers.list().find((item) => item.id === jobId);
					if (current) {
						if (current.status === 'running') vaultSamples.add(current.percent);
						if (['done', 'error', 'cancelled'].includes(current.status)) {
							vaultStatus = current.status;
							break;
						}
					}
					await new Promise((resolve) => setTimeout(resolve, 100));
				}
			} finally {
				delete process.env.RCLONE_BWLIMIT;
			}
			const vaultDir = path.join(source.root, 'SmokeVault_clouddockenc');
			const onDisk = fs.existsSync(vaultDir) ? fs.readdirSync(vaultDir) : [];
			const vaultMarker = onDisk.find((name) => name.endsWith('.clouddockenc'));
			const vaultCipher = vaultMarker
				? fs.readFileSync(path.join(vaultDir, vaultMarker))
				: Buffer.alloc(0);
			const listed = await services.files.list(source.id, 'SmokeVault');
			const rootAfterVault = await services.files.list(source.id, '');
			const vaultMarkerVisible = rootAfterVault.some((entry) => entry.name === 'SmokeVault');
			const vaultMarkerHidden = !rootAfterVault.some(
				(entry) => entry.name === 'SmokeVault_clouddockenc'
			);

			// “Encrypt in this folder” must reuse one folder crypt, even twice.
			const folderSecret = path.join(smokeDir, 'folder-secret.txt');
			fs.writeFileSync(folderSecret, 'encrypted in place by CloudDock smoke\n', 'utf8');
			const [folderA, folderB] = await Promise.all([
				services.encryption.ensureFolder(source, 'SmokeFolder'),
				services.encryption.ensureFolder(source, 'SmokeFolder')
			]);
			const folderJobs = await services.files.importPaths(source.id, 'SmokeFolder', [folderSecret], {
				encryptHere: true
			});
			const folderJobId = folderJobs[0]?.id;
			let folderStatus = 'none';
			const folderDeadline = Date.now() + 30_000;
			while (folderJobId && Date.now() < folderDeadline) {
				const current = services.transfers.list().find((item) => item.id === folderJobId);
				if (current && ['done', 'error', 'cancelled'].includes(current.status)) {
					folderStatus = current.status;
					break;
				}
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
			const folderDir = path.join(source.root, 'SmokeFolder_clouddockenc');
			const folderOnDisk = fs.existsSync(folderDir) ? fs.readdirSync(folderDir) : [];
			const folderMarker = folderOnDisk.find((name) => name.endsWith('.clouddockenc'));
			const folderCipher = folderMarker
				? fs.readFileSync(path.join(folderDir, folderMarker))
				: Buffer.alloc(0);
			const folderListed = await services.files.list(source.id, 'SmokeFolder');
			const rootAfterFolder = await services.files.list(source.id, '');
			const folderMarkerVisible = rootAfterFolder.some((entry) => entry.name === 'SmokeFolder');
			const folderMarkerHidden = !rootAfterFolder.some(
				(entry) => entry.name === 'SmokeFolder_clouddockenc'
			);

			services.encryption.lock(source);
			let wrongPasswordRejected = false;
			try {
				await services.encryption.unlock(source, 'not-the-password');
			} catch {
				wrongPasswordRejected = true;
			}
			let lockedListRejected = false;
			try {
				await services.files.list(source.id, 'SmokeVault');
			} catch {
				lockedListRejected = true;
			}
			await services.encryption.unlock(source, 'clouddock-smoke-pass');
			results.vault = {
				created: created.enabled && !created.locked,
				upload: vaultStatus,
				progress: {
					samples: [...vaultSamples].sort((a, b) => a - b),
					intermediate: [...vaultSamples].filter((value) => value > 0 && value < 100).length
				},
				encryptedOnDisk:
					Boolean(vaultMarker) &&
					vaultCipher.length > 0 &&
					!vaultCipher.includes(Buffer.from('top secret')),
				marker: vaultMarker ?? null,
				markerVisible: vaultMarkerVisible,
				markerHidden: vaultMarkerHidden,
				decryptedList: listed.some((entry) => entry.name === 'vault-secret.txt'),
				wrongPasswordRejected,
				lockedListRejected,
				folder: {
					sameRemote: folderA.cryptRemote === folderB.cryptRemote,
					count: source.encryption?.folders?.length ?? 0,
					upload: folderStatus,
					encryptedOnDisk:
						Boolean(folderMarker) &&
						folderCipher.length > 0 &&
						!folderCipher.includes(Buffer.from('encrypted in place')),
					marker: folderMarker ?? null,
					markerVisible: folderMarkerVisible,
					markerHidden: folderMarkerHidden,
					decryptedList: folderListed.some((entry) => entry.name === 'folder-secret.txt')
				},
				cryptRemotesBefore
			};
		} catch (error) {
			results.vault = { error: error instanceof Error ? error.message : String(error) };
		}

		// App-lock crypto: every managed path encrypts at rest, a wrong password
		// is rejected, unlock restores the data, and disabling removes the key.
		try {
			const lockDir = path.join(smokeDir, 'lock-profile');
			fs.rmSync(lockDir, { recursive: true, force: true });
			for (const dir of ['index', 'thumbs', 'rclone', 'browser-sessions', 'session/Partitions/cdock-smoke']) {
				fs.mkdirSync(path.join(lockDir, dir), { recursive: true });
			}
			const configFile = path.join(lockDir, 'config.json');
			const thumbFile = path.join(lockDir, 'thumbs', 'src-a.jpg');
			const thumbBytes = Buffer.from([1, 2, 3, 4, 5]);
			fs.writeFileSync(configFile, JSON.stringify({ secret: 'plain-config' }), 'utf8');
			fs.writeFileSync(path.join(lockDir, 'index', 'src.json'), '[{"name":"a.txt"}]', 'utf8');
			fs.writeFileSync(path.join(lockDir, 'rclone', 'rclone.conf'), '[remote]\ntype = local\n', 'utf8');
			fs.writeFileSync(path.join(lockDir, 'browser-sessions', 'one.json'), '{"cookie":"secret"}', 'utf8');
			fs.writeFileSync(
				path.join(lockDir, 'session', 'Partitions', 'cdock-smoke', 'Cookies'),
				'cookie-db',
				'utf8'
			);
			fs.writeFileSync(thumbFile, thumbBytes);

			const lockVault = new SecureVault(lockDir);
			await lockVault.enable('smoke-master-pass', { encryptThumbnails: true });
			const configEncrypted = !fs.readFileSync(configFile, 'utf8').includes('plain-config');
			const thumbEncrypted = !fs.readFileSync(thumbFile).equals(thumbBytes);
			await lockVault.lock();
			let wrongRejected = false;
			try {
				await lockVault.unlockAndRestore('wrong-password');
			} catch {
				wrongRejected = true;
			}
			await lockVault.unlockAndRestore('smoke-master-pass');
			await lockVault.decryptCaches();
			const configRestored = fs.readFileSync(configFile, 'utf8').includes('plain-config');
			const thumbRestored = fs.readFileSync(thumbFile).equals(thumbBytes);
			await lockVault.disable('smoke-master-pass');
			const keyRemoved = !fs.existsSync(path.join(lockDir, 'lock.json'));
			results.security = {
				configEncrypted,
				thumbEncrypted,
				wrongRejected,
				configRestored,
				thumbRestored,
				keyRemoved
			};
		} catch (error) {
			results.security = { error: error instanceof Error ? error.message : String(error) };
		}

		// Browser sign-in regression: create the remote without starting a second
		// OAuth flow, store/replace the captured token, and build a valid blob.
		try {
			const probe = `cdock_smoke_oauth_${Date.now()}`;
			const tokenA = JSON.stringify({
				access_token: 'smoke-token-a',
				token_type: 'Bearer',
				refresh_token: 'smoke-refresh-a',
				expiry: '2026-12-31T00:00:00Z'
			});
			const tokenB = JSON.stringify({
				access_token: 'smoke-token-b',
				token_type: 'Bearer',
				refresh_token: 'smoke-refresh-b',
				expiry: '2026-12-31T00:00:00Z'
			});
			const started = Date.now();
			await services.rclone.createRemote(probe, 'drive', {
				client_id: 'smoke-client.apps.googleusercontent.com',
				client_secret: 'smoke-secret',
				scope: 'drive'
			});
			const createMs = Date.now() - started;
			await services.rclone.configUpdateToken(probe, tokenA);
			const first = await services.rclone.rawRemoteConfig(probe);
			await services.rclone.configUpdateToken(probe, tokenB);
			const second = await services.rclone.rawRemoteConfig(probe);
			const blob = await services.rclone.oauthConfigBlob(probe);
			const decoded = blob
				? (JSON.parse(Buffer.from(blob, 'base64').toString('utf8')) as Record<string, string>)
				: null;
			await services.rclone.deleteRemote(probe);
			const afterDelete = await services.rclone.rawRemoteConfig(probe);
			const ansiToken = extractToken(
				'\u001b[0m--->\n{"access_token":"ansi-token","token_type":"Bearer"}\n<---End paste\u001b[0m'
			);
			// rclone v1.66+ prints a base64 config blob instead of raw JSON.
			const base64Token = extractToken(
				`--->\n${Buffer.from(tokenA, 'utf8').toString('base64')}\n<---End paste`
			);
			const wrappedToken = extractToken(
				`--->\n${Buffer.from(JSON.stringify({ token: tokenA }), 'utf8').toString('base64')}\n<---End paste`
			);
			results.oauth = {
				createMs,
				createQuick: createMs < 15_000,
				firstTokenStored: first.includes(tokenA),
				replacedTokenStored: second.includes(tokenB) && !second.includes(tokenA),
				blobUnpadded: Boolean(blob) && !blob.includes('='),
				blobKeys: decoded ? Object.keys(decoded).sort() : [],
				blobTypeExcluded: decoded ? !('type' in decoded) : false,
				blobTokenExcluded: decoded ? !('token' in decoded) : false,
				blobClientId: decoded?.client_id ?? null,
				ansiTokenParsed: Boolean(ansiToken),
				base64TokenParsed:
					Boolean(base64Token) &&
					(JSON.parse(base64Token!) as { access_token?: string }).access_token === 'smoke-token-a',
				wrappedTokenParsed:
					Boolean(wrappedToken) &&
					(JSON.parse(wrappedToken!) as { access_token?: string }).access_token === 'smoke-token-a',
				staticAuth: {
					mailru: PROVIDER_MAP.mailru?.auth,
					jottacloud: PROVIDER_MAP.jottacloud?.auth
				},
				deleted: afterDelete.trim() === ''
			};
		} catch (error) {
			results.oauth = { error: error instanceof Error ? error.message : String(error) };
		}

		// Built-in browser runtime: the embedded Chromium webview must load a
		// page in its isolated profile, keep the cookie jar, and save a session
		// snapshot. A local page keeps the check offline and deterministic.
		let browserServer: Server | null = null;
		try {
			browserServer = createServer((_request, response) => {
				response.writeHead(200, {
					'Content-Type': 'text/html; charset=utf-8',
					'Set-Cookie': 'cd_smoke=on; Path=/; SameSite=Lax'
				});
				response.end(
					'<!doctype html><html><head><title>CloudDock Browser Smoke</title></head>' +
						'<body><h1>browser-ok</h1><script>' +
						'localStorage.setItem("cd_smoke","yes");' +
						'sessionStorage.setItem("cd_tab","one");' +
						'</script></body></html>'
				);
			});
			await new Promise<void>((resolve) => browserServer!.listen(0, '127.0.0.1', () => resolve()));
			const address = browserServer.address();
			const port = typeof address === 'object' && address ? address.port : 0;
			const testUrl = `http://127.0.0.1:${port}/`;
			services.browser.open({ providerName: 'Smoke Cloud' });

			let browserWin: BrowserWindow | undefined;
			let guest: Electron.WebContents | undefined;
			const deadline = Date.now() + 20_000;
			while (Date.now() < deadline) {
				browserWin = BrowserWindow.getAllWindows().find(
					(item) => item !== win && item.webContents.getURL().includes('browser.html')
				);
				if (browserWin) {
					guest = webContents
						.getAllWebContents()
						.find(
							(item) =>
								item.getType() === 'webview' && item.hostWebContents === browserWin!.webContents
						);
					if (guest) break;
				}
				await new Promise((resolve) => setTimeout(resolve, 200));
			}
			let homeVisible = false;
			if (browserWin) {
				const homeDeadline = Date.now() + 8000;
				while (Date.now() < homeDeadline) {
					homeVisible = await browserWin.webContents.executeJavaScript(
						"Boolean(document.querySelector('.cdb-home') && document.querySelector('.cdb-provider'))"
					);
					if (homeVisible) break;
					await new Promise((resolve) => setTimeout(resolve, 150));
				}
				await capture(browserWin, path.join(smokeDir, 'builtin-browser-home.png'));
			}
			services.browser.open({
				url: testUrl,
				providerName: 'Smoke Cloud',
				guide: buildBrowserGuide({ providerId: 'terabox', mode: 'builtin' })
			});
			// A launch that changes OAuth session or profile replaces the window.
			// Re-resolve the live window and guest so the rest of the smoke test
			// never touches a destroyed webContents.
			const reusedDeadline = Date.now() + 10_000;
			while (Date.now() < reusedDeadline) {
				const currentWin = BrowserWindow.getAllWindows().find(
					(item) =>
						item !== win &&
						!item.isDestroyed() &&
						item.webContents.getURL().includes('browser.html')
				);
				const currentGuest = currentWin
					? webContents
							.getAllWebContents()
							.find(
								(item) =>
									!item.isDestroyed() &&
									item.getType() === 'webview' &&
									item.hostWebContents === currentWin.webContents
							)
					: undefined;
				if (currentWin && currentGuest) {
					browserWin = currentWin;
					guest = currentGuest;
					break;
				}
				await new Promise((resolve) => setTimeout(resolve, 200));
			}
			const loadedDeadline = Date.now() + 20_000;
			while (Date.now() < loadedDeadline) {
				if (guest && guest.getURL() === testUrl && !guest.isLoading()) break;
				await new Promise((resolve) => setTimeout(resolve, 200));
			}

			const loadedUrl = guest?.getURL() ?? '';
			const pageTitle = guest?.getTitle() ?? '';
			const pageState = guest
				? ((await guest.executeJavaScript(
						'({ heading: document.querySelector("h1")?.textContent, storage: localStorage.getItem("cd_smoke"), cookie: document.cookie })'
					)) as { heading?: string; storage?: string; cookie?: string })
				: null;
			const cookieList = await services.browser.cookies(testUrl);
			let cookieDrawer: { open: boolean; rows: number; copyHeader: boolean } = {
				open: false,
				rows: 0,
				copyHeader: false
			};
			if (browserWin) {
				await browserWin.webContents.executeJavaScript(
					"Array.from(document.querySelectorAll('.cdb-tools button')).find((button) => button.title === 'Cookies and site data')?.click()"
				);
				const drawerDeadline = Date.now() + 5000;
				while (Date.now() < drawerDeadline) {
					cookieDrawer = await browserWin.webContents.executeJavaScript(
						"({ open: Boolean(document.querySelector('.cdb-drawer')), rows: document.querySelectorAll('.cdb-cookie').length, copyHeader: Array.from(document.querySelectorAll('.cdb-drawer-actions button')).some((button) => button.textContent?.includes('Copy header')) })"
					);
					if (cookieDrawer.open && cookieDrawer.rows > 0) break;
					await new Promise((resolve) => setTimeout(resolve, 150));
				}
				await capture(browserWin, path.join(smokeDir, 'builtin-browser-cookies.png'));
				await browserWin.webContents.executeJavaScript(
					"document.querySelector('.cdb-drawer-head button')?.click()"
				);
				await new Promise((resolve) => setTimeout(resolve, 300));
			}
			const captured = await services.browser.capture({
				url: testUrl,
				title: pageTitle,
				cookies: cookieList,
				localStorage: { cd_smoke: 'yes' },
				sessionStorage: { cd_tab: 'one' }
			});
			const snapshots = await services.browser.sessions();
			const smokeProfile = services.browser.addProfile('Smoke Account', 'smoke');
			const profileList = services.browser.profiles();
			const browserGuide = browserWin
				? ((await browserWin.webContents.executeJavaScript(
						`(() => {
							const guide = document.querySelector('.cdb-guide');
							return {
								visible: Boolean(guide),
								title: guide?.querySelector('.cdb-guide-title strong')?.textContent ?? null,
								steps: guide?.querySelectorAll('.cdb-guide-step').length ?? 0,
								next: Boolean(guide?.querySelector('.cdb-guide-nav'))
							};
						})()`
					)) as { visible: boolean; title: string | null; steps: number; next: boolean })
				: { visible: false, title: null, steps: 0, next: false };
			if (browserWin) await capture(browserWin, path.join(smokeDir, 'builtin-browser.png'));
			results.browser = {
				windowOpened: Boolean(browserWin),
				homeVisible: Boolean(homeVisible),
				webviewAttached: Boolean(guest),
				loaded: loadedUrl === testUrl,
				title: pageTitle,
				heading: pageState?.heading ?? null,
				storage: pageState?.storage ?? null,
				cookieInPage: Boolean(pageState?.cookie?.includes('cd_smoke=on')),
				cookieJar: cookieList.some((cookie) => cookie.name === 'cd_smoke' && cookie.value === 'on'),
				cookieDrawer,
				guide: browserGuide,
				captured: Boolean(captured.id),
				snapshotListed: snapshots.some((item) => item.id === captured.id),
				snapshotFile: fs.existsSync(captured.file),
				profiles: {
					created: profileList.some((profile) => profile.id === smokeProfile.id),
					isolated: smokeProfile.partition !== 'persist:clouddock-browser',
					count: profileList.length
				}
			};
			await services.browser.removeSession(captured.id);
			services.browser.close();
			await new Promise((resolve) => setTimeout(resolve, 500));
			(results.browser as Record<string, unknown>).closed = !BrowserWindow.getAllWindows().some(
				(item) => item !== win && item.webContents.getURL().includes('browser.html')
			);
			await services.browser.removeProfile(smokeProfile.id).catch(() => undefined);
		} catch (error) {
			results.browser = { error: error instanceof Error ? error.message : String(error) };
		} finally {
			browserServer?.close();
		}
	} catch (error) {
		results.error = error instanceof Error ? error.message : String(error);
	}

	// Guide generation is pure data, so verify every browser-based provider
	// has a usable built-in and external step set without launching a sign-in.
	const browserProviders = PROVIDERS.filter(
		(provider) => provider.auth === 'oauth' || provider.needsCookie
	);
	results.guides = {
		providers: browserProviders.length,
		allBuiltin: browserProviders.every(
			(provider) => (buildBrowserGuide({ providerId: provider.id, mode: 'builtin' })?.steps.length ?? 0) > 0
		),
		allExternal: browserProviders.every(
			(provider) => (buildBrowserGuide({ providerId: provider.id, mode: 'external' })?.steps.length ?? 0) > 0
		),
		teraboxUrl: PROVIDER_LOGIN_URLS.terabox,
		terabox: buildBrowserGuide({ providerId: 'terabox', mode: 'external' }),
		drive: buildBrowserGuide({ providerId: 'drive', mode: 'external' })
	};

	// Packaged startup can be slower than development; wait for the first-run
	// tour instead of assuming it has mounted after a fixed delay.
	const tourDeadline = Date.now() + 20_000;
	while (Date.now() < tourDeadline) {
		const present = await win.webContents.executeJavaScript(
			"Boolean(document.querySelector('.tour-tip'))"
		);
		if (present) break;
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	results.tutorial = await win.webContents.executeJavaScript(
		`(() => {
			const tip = document.querySelector('.tour-tip');
			const rect = tip?.getBoundingClientRect();
			return {
				opened: Boolean(tip),
				steps: document.querySelectorAll('.tour-dot').length,
				title: document.querySelector('.tour-title h3')?.textContent ?? null,
				spotlight: Boolean(document.querySelector('.tour-spot')),
				insideViewport: Boolean(
					rect && rect.left >= 0 && rect.top >= 0 &&
					rect.right <= window.innerWidth && rect.bottom <= window.innerHeight
				)
			};
		})()`
	);
	(results.tutorial as Record<string, unknown>).seen = await win.webContents.executeJavaScript(
		"window.nexus.settings.get().then((value) => value.tutorialSeen)"
	);
	await capture(win, path.join(smokeDir, 'tutorial-welcome.png'));
	await win.webContents.executeJavaScript("document.querySelectorAll('.tour-dot')[4]?.click()");
	await new Promise((resolve) => setTimeout(resolve, 1200));
	results.tutorialPages = await win.webContents.executeJavaScript(
		`(() => ({
			hash: location.hash,
			title: document.querySelector('.tour-title h3')?.textContent ?? null,
			spotlight: Boolean(document.querySelector('.tour-spot')),
			filesPage: Boolean(document.querySelector('[data-tour="page-files"]'))
		}))()`
	);
	await capture(win, path.join(smokeDir, 'tutorial-files.png'));
	await win.webContents.executeJavaScript("document.querySelectorAll('.tour-dot')[12]?.click()");
	await new Promise((resolve) => setTimeout(resolve, 1800));
	results.tutorialProviders = await win.webContents.executeJavaScript(
		`(() => ({
			modal: Boolean(document.querySelector('.modal')),
			grid: Boolean(document.querySelector('[data-tour="provider-grid"]')),
			cards: document.querySelectorAll('[data-tour="provider-card"]').length,
			title: document.querySelector('.tour-title h3')?.textContent ?? null
		}))()`
	);
	await capture(win, path.join(smokeDir, 'tutorial-providers.png'));
	await win.webContents.executeJavaScript("document.querySelectorAll('.tour-dot')[13]?.click()");
	await new Promise((resolve) => setTimeout(resolve, 1400));
	results.tutorialProviderSetup = await win.webContents.executeJavaScript(
		`(() => ({
			setup: Boolean(document.querySelector('[data-tour="provider-setup"]')),
			provider: document.querySelector('.provider-setup-title strong')?.textContent ?? null,
			guide: Boolean(document.querySelector('[data-tour="provider-guide"]'))
		}))()`
	);
	await capture(win, path.join(smokeDir, 'tutorial-provider-setup.png'));
	await win.webContents.executeJavaScript("document.querySelectorAll('.tour-dot')[14]?.click()");
	await new Promise((resolve) => setTimeout(resolve, 1400));
	results.tutorialBrowserChooser = await win.webContents.executeJavaScript(
		`(() => {
			const chooser = document.querySelector('[data-tour="browser-chooser"]');
			return {
				chooser: Boolean(chooser),
				tiles: chooser?.querySelectorAll('.signin-browser-tile').length ?? 0,
				builtin: Boolean(chooser?.querySelector('[data-browser="builtin"]')),
				names: [...(chooser?.querySelectorAll('.signin-browser-tile') ?? [])]
					.map((tile) => tile.getAttribute('data-browser'))
					.filter(Boolean),
				scan: chooser?.querySelector('.browser-scan-count')?.textContent?.trim() ?? null
			};
		})()`
	);
	await capture(win, path.join(smokeDir, 'tutorial-browser-chooser.png'));
	await win.webContents.executeJavaScript("document.querySelector('.tour-skip')?.click()");
	await new Promise((resolve) => setTimeout(resolve, 700));
	results.tutorialDismissed = await win.webContents.executeJavaScript(
		`(() => ({
			tipGone: !document.querySelector('.tour-tip'),
			spotGone: !document.querySelector('.tour-spot'),
			modalGone: !document.querySelector('.modal')
		}))()`
	);
	await capture(win, path.join(smokeDir, 'overview.png'));
	await win.webContents.executeJavaScript("location.hash = 'files'");
	await new Promise((resolve) => setTimeout(resolve, 1200));
	await win.webContents.executeJavaScript("document.querySelector('.source-picker-row')?.click()");
	await new Promise((resolve) => setTimeout(resolve, 1400));
	await capture(win, path.join(smokeDir, 'files.png'));
	await win.webContents.executeJavaScript("location.hash = 'search'");
	await new Promise((resolve) => setTimeout(resolve, 1000));
	await capture(win, path.join(smokeDir, 'search.png'));
	await win.webContents.executeJavaScript("location.hash = 'mounts'");
	await new Promise((resolve) => setTimeout(resolve, 1200));
	await capture(win, path.join(smokeDir, 'mounts.png'));
	await win.webContents.executeJavaScript("location.hash = 'duplicates'");
	await new Promise((resolve) => setTimeout(resolve, 900));
	await capture(win, path.join(smokeDir, 'duplicates.png'));
	await win.webContents.executeJavaScript("location.hash = 'transfers'");
	await new Promise((resolve) => setTimeout(resolve, 900));
	await capture(win, path.join(smokeDir, 'transfers.png'));
	await win.webContents.executeJavaScript("location.hash = 'customize'");
	await new Promise((resolve) => setTimeout(resolve, 1000));
	await capture(win, path.join(smokeDir, 'customize.png'));
	await win.webContents.executeJavaScript("location.hash = 'settings'");
	await new Promise((resolve) => setTimeout(resolve, 1000));
	await capture(win, path.join(smokeDir, 'settings.png'));
	await win.webContents.executeJavaScript(
		"[...document.querySelectorAll('h3')].find((el) => el.textContent?.trim() === 'Browser sign-in')?.closest('section')?.scrollIntoView({block:'start'})"
	);
	await new Promise((resolve) => setTimeout(resolve, 700));
	await capture(win, path.join(smokeDir, 'settings-browser-signin.png'));
	await win.webContents.executeJavaScript(
		"[...document.querySelectorAll('h3')].find((el) => el.textContent?.trim() === 'App lock')?.closest('section')?.scrollIntoView({block:'start'})"
	);
	await new Promise((resolve) => setTimeout(resolve, 700));
	await capture(win, path.join(smokeDir, 'settings-app-lock.png'));
	await win.webContents.executeJavaScript(
		"document.querySelector('.vault-list, .vault-create-block')?.scrollIntoView({block:'center'})"
	);
	await new Promise((resolve) => setTimeout(resolve, 700));
	await capture(win, path.join(smokeDir, 'settings-vault.png'));
	await win.webContents.executeJavaScript(
		"document.querySelector('.maintenance-card')?.scrollIntoView({block:'start'})"
	);
	await new Promise((resolve) => setTimeout(resolve, 700));
	await capture(win, path.join(smokeDir, 'settings-maintenance.png'));
	await win.webContents.executeJavaScript(
		"document.querySelector('.shortcuts-card')?.scrollIntoView({block:'start'})"
	);
	await new Promise((resolve) => setTimeout(resolve, 700));
	await capture(win, path.join(smokeDir, 'settings-about.png'));
	await win.webContents.executeJavaScript(
		"[...document.querySelectorAll('button')].find((button) => button.textContent?.includes('About CloudDock'))?.click()"
	);
	await new Promise((resolve) => setTimeout(resolve, 700));
	results.aboutModal = await win.webContents.executeJavaScript(
		"Boolean(document.querySelector('.about-modal .about-credit'))"
	);
	await capture(win, path.join(smokeDir, 'settings-about-modal.png'));
	await win.webContents.executeJavaScript(
		"window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"
	);
	await new Promise((resolve) => setTimeout(resolve, 500));
	await win.webContents.executeJavaScript(
		"document.querySelector('.app-content')?.scrollTo(0, 0)"
	);
	await win.webContents.executeJavaScript("location.hash = 'search'");
	await new Promise((resolve) => setTimeout(resolve, 900));
	await win.webContents.executeJavaScript("document.querySelector('.filter-toggle')?.click()");
	await new Promise((resolve) => setTimeout(resolve, 700));
	await capture(win, path.join(smokeDir, 'search-filters.png'));
	await win.webContents.executeJavaScript("location.hash = 'files'");
	await new Promise((resolve) => setTimeout(resolve, 1000));
	await win.webContents.executeJavaScript(
		"[...document.querySelectorAll('.file-card')].find((el) => el.textContent.includes('Documents'))?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))"
	);
	await new Promise((resolve) => setTimeout(resolve, 1200));
	await win.webContents.executeJavaScript(
		"[...document.querySelectorAll('.file-card, .file-row')].find((el) => el.textContent.includes('welcome.md'))?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))"
	);
	await new Promise((resolve) => setTimeout(resolve, 1400));
	await capture(win, path.join(smokeDir, 'preview-editor.png'));
	await win.webContents.executeJavaScript(
		"window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"
	);
	await new Promise((resolve) => setTimeout(resolve, 600));
	await win.webContents.executeJavaScript("location.hash = 'overview'");
	await new Promise((resolve) => setTimeout(resolve, 900));
	await win.webContents.executeJavaScript("document.querySelector('.source-manage-link')?.click()");
	await new Promise((resolve) => setTimeout(resolve, 800));
	await capture(win, path.join(smokeDir, 'locations.png'));
	await win.webContents.executeJavaScript(
		"document.querySelector('.source-manager-row .icon-btn[title=\"Edit all settings\"]')?.click()"
	);
	await new Promise((resolve) => setTimeout(resolve, 800));
	results.sourceEditor = await win.webContents.executeJavaScript(
		"Boolean(document.querySelector('.source-editor .source-editor-heading'))"
	);
	await capture(win, path.join(smokeDir, 'source-editor.png'));

	// Saving the editor must persist every field, not only render the form.
	try {
		const editorTarget = ctx.store.data.sources[0];
		if (!editorTarget) throw new Error('No source to edit.');
		const originalName = editorTarget.name;
		const originalNotes = editorTarget.notes ?? '';
		const editedName = `${originalName} Edited`;
		const editedNotes = 'edited by CloudDock smoke';
		const setField = (selector: string, value: string) => `(() => {
			const el = document.querySelector(${JSON.stringify(selector)});
			if (!el) return false;
			const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
			Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
			el.dispatchEvent(new Event('input', { bubbles: true }));
			return true;
		})()`;
		const nameSet = await win.webContents.executeJavaScript(
			setField('.source-editor .field input', editedName)
		);
		const notesSet = await win.webContents.executeJavaScript(
			setField('.source-editor textarea', editedNotes)
		);
		const clicked = await win.webContents.executeJavaScript(
			"(() => { const button = [...document.querySelectorAll('.modal button')].find((item) => item.textContent.includes('Save changes')); if (!button) return false; button.click(); return true; })()"
		);
		const saveDeadline = Date.now() + 8000;
		let saved = false;
		while (Date.now() < saveDeadline) {
			const current = ctx.store.data.sources.find((item) => item.id === editorTarget.id);
			if (current?.name === editedName && current?.notes === editedNotes) {
				saved = true;
				break;
			}
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		const current = ctx.store.data.sources.find((item) => item.id === editorTarget.id);
		results.sourceEditorSave = {
			nameSet,
			notesSet,
			clicked,
			saved,
			name: current?.name,
			notes: current?.notes
		};
		if (current) {
			current.name = originalName;
			current.notes = originalNotes;
			ctx.store.save();
		}
	} catch (error) {
		results.sourceEditorSave = {
			error: error instanceof Error ? error.message : String(error)
		};
	}

	await win.webContents.executeJavaScript(
		"window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"
	);
	await new Promise((resolve) => setTimeout(resolve, 500));
	await win.webContents.executeJavaScript(
		"window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"
	);
	await new Promise((resolve) => setTimeout(resolve, 600));

	// Remove the smoke vault again so the backup test runs against a clean source.
	if (smokeVaultSource?.encryption?.enabled) {
		const vaultDir = path.join(smokeVaultSource.root, 'SmokeVault_clouddockenc');
		try {
			await services.encryption.destroy(smokeVaultSource);
			const vaultResults = (results.vault ?? {}) as Record<string, unknown>;
			const configPath = path.join(ctx.dirs.rclone, 'rclone.conf');
			vaultResults.destroyed = !fs.existsSync(vaultDir) && !smokeVaultSource.encryption;
			vaultResults.cryptRemotesAfter = fs.existsSync(configPath)
				? fs
						.readFileSync(configPath, 'utf8')
						.split(/\r?\n/)
						.filter((line) => /^\[cdcrypt_/.test(line.trim())).length
				: 0;
			vaultResults.folderRemoved = !fs.existsSync(
				path.join(smokeVaultSource.root, 'SmokeFolder_clouddockenc')
			);
			results.vault = vaultResults;
		} catch (error) {
			const vaultResults = (results.vault ?? {}) as Record<string, unknown>;
			vaultResults.destroyError = error instanceof Error ? error.message : String(error);
			results.vault = vaultResults;
		}
	}

	await win.webContents.executeJavaScript("location.hash = 'overview'");
	await new Promise((resolve) => setTimeout(resolve, 800));
	await win.webContents.executeJavaScript("document.querySelector('.add-source-btn')?.click()");
	await new Promise((resolve) => setTimeout(resolve, 800));
	await capture(win, path.join(smokeDir, 'add-source.png'));
	await win.webContents.executeJavaScript(
		"[...document.querySelectorAll('.source-mode-tabs button')].find((b) => b.textContent.includes('Cloud'))?.click()"
	);
	await new Promise((resolve) => setTimeout(resolve, 700));
	await capture(win, path.join(smokeDir, 'providers.png'));
	await win.webContents.executeJavaScript("document.querySelector('.provider-card')?.click()");
	await new Promise((resolve) => setTimeout(resolve, 800));
	await capture(win, path.join(smokeDir, 'provider-setup.png'));
	await new Promise((resolve) => setTimeout(resolve, 900));
	results.browserScan = await win.webContents.executeJavaScript(
		`(() => {
			const chooser = document.querySelector('.signin-browser');
			const tiles = [...(chooser?.querySelectorAll('.signin-browser-tile') ?? [])];
			return {
				chooser: Boolean(chooser),
				row: Boolean(chooser?.querySelector('.browser-scan-row')),
				count: chooser?.querySelector('.browser-scan-count')?.textContent?.trim() ?? null,
				tiles: tiles.length,
				builtin: Boolean(chooser?.querySelector('[data-browser="builtin"]')),
				names: tiles.map((tile) => tile.getAttribute('data-browser')).filter(Boolean),
				active: chooser?.querySelector('.signin-browser-tile.active')?.getAttribute('data-browser') ?? null,
				emptyState: Boolean(chooser?.querySelector('.signin-browser-empty'))
			};
		})()`
	);
	await win.webContents.executeJavaScript(
		"document.querySelector('.signin-browser-tile:not([data-browser=\"builtin\"])')?.click()"
	);
	await new Promise((resolve) => setTimeout(resolve, 800));
	(results.browserScan as Record<string, unknown>).externalSelected =
		await win.webContents.executeJavaScript(
			`(() => {
				const chooser = document.querySelector('.signin-browser');
				return {
					active: chooser?.querySelector('.signin-browser-tile.active')?.getAttribute('data-browser') ?? null,
					selected: chooser?.querySelector('.signin-browser-selected')?.textContent?.trim() ?? null
				};
			})()`
		);
	await capture(win, path.join(smokeDir, 'provider-setup-external.png'));
	await win.webContents.executeJavaScript(
		"document.querySelector('.signin-browser-tile[data-browser=\"builtin\"]')?.click()"
	);
	await new Promise((resolve) => setTimeout(resolve, 400));
	await win.webContents.executeJavaScript(
		"window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); document.querySelector('.modal .icon-btn[aria-label=\"Close\"]')?.click();"
	);
	await new Promise((resolve) => setTimeout(resolve, 500));

	// Detached dock: minimize, inject a live job, capture the panel and ball.
	try {
		const source = ctx.store.data.sources[0];
		const fake: TransferJob = {
			id: shortId('job_'),
			direction: 'upload',
			fileName: 'presentation-recording.mp4',
			sourceName: source.name,
			bytesTotal: 734_003_200,
			bytesDone: 268_435_456,
			percent: 37,
			speed: 5_242_880,
			eta: 89,
			status: 'running',
			createdAt: Date.now(),
			encrypted: true,
			meta: {
				sourceId: source.id,
				folder: false,
				localPath: 'C:\\Videos\\presentation-recording.mp4',
				remotePath: 'gdrive:Backups\\presentation-recording.mp4'
			}
		};
		ctx.store.data.transfers.push(fake);
		emitTransfer(ctx, fake);
		win.minimize();
		// A cold packaged start can take longer to load the dock renderer than
		// the dev build. Wait for the window to become visible instead of
		// assuming a fixed delay is enough.
		const dockDeadline = Date.now() + 15_000;
		let dock: BrowserWindow | undefined;
		while (Date.now() < dockDeadline) {
			dock = BrowserWindow.getAllWindows().find((window) => window !== win && !window.isDestroyed());
			if (dock?.isVisible()) break;
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
		results.dock = { created: Boolean(dock), visible: dock?.isVisible() ?? false };
		if (dock) {
			const dockContentDeadline = Date.now() + 10_000;
			while (Date.now() < dockContentDeadline) {
				const ready = await dock.webContents
					.executeJavaScript("Boolean(document.querySelector('.transfer-dock'))")
					.catch(() => false);
				if (ready) break;
				await new Promise((resolve) => setTimeout(resolve, 200));
			}
			await capture(dock, path.join(smokeDir, 'dock-window.png'));
			// Resting the pointer on the dock must reveal the delayed detail
			// panel with file names and the cloud path, then collapse on leave.
			results.dockDetails = await dock.webContents.executeJavaScript(
				`new Promise((resolve) => {
					const node = document.querySelector('.transfer-dock');
					if (!node) return resolve({ found: false });
					node.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
					setTimeout(() => {
						const details = document.querySelector('.transfer-dock-details');
						const path = details?.querySelector('.transfer-dock-detail-path')?.textContent ?? '';
						const files = details?.querySelectorAll('.transfer-dock-detail-file').length ?? 0;
						resolve({ found: true, open: Boolean(details), path, files });
					}, 1700);
				})`
			);
			await capture(dock, path.join(smokeDir, 'dock-details.png'));
			const collapsed = await dock.webContents.executeJavaScript(
				`new Promise((resolve) => {
					const node = document.querySelector('.transfer-dock');
					if (!node) return resolve(true);
					node.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse', relatedTarget: document.body }));
					setTimeout(() => resolve(!document.querySelector('.transfer-dock-details')), 250);
				})`
			);
			(results.dockDetails as Record<string, unknown>).collapsed = collapsed;
			await dock.webContents.executeJavaScript(
				"document.querySelector('.transfer-dock .dock-btn[title=\"Minimize to a progress ball\"]')?.click()"
			);
			await new Promise((resolve) => setTimeout(resolve, 1100));
			await capture(dock, path.join(smokeDir, 'dock-ball.png'));
		}
		win.restore();
		await new Promise((resolve) => setTimeout(resolve, 800));
		ctx.store.data.settings.floatingMinimized = false;
		ctx.store.save();
		ctx.send('settings:changed', ctx.store.data.settings);
		await new Promise((resolve) => setTimeout(resolve, 500));
		results.dockClose = await win.webContents.executeJavaScript(
			`new Promise((resolve) => {
				const button = document.querySelector('.transfer-dock .dock-btn[title="Close the transfer popup"]');
				if (!button) return resolve({ found: false });
				button.click();
				setTimeout(() => resolve({ found: true, hidden: !document.querySelector('.transfer-dock') }), 400);
			})`
		);
		ctx.store.data.transfers = ctx.store.data.transfers.filter((job) => job.id !== fake.id);
		emitTransfer(ctx, { ...fake, status: 'cancelled', finishedAt: Date.now(), speed: 0 });
		ctx.store.data.settings.floatingMinimized = false;
		ctx.store.data.settings.floatingScreenX = -1;
		ctx.store.data.settings.floatingScreenY = -1;
		ctx.store.save();
	} catch (error) {
		results.dock = { error: error instanceof Error ? error.message : String(error) };
	}

	// Light-theme visual QA: files, settings and customize.
	try {
		await win.webContents.executeJavaScript("window.nexus.settings.set({ theme: 'light' })");
		await win.webContents.executeJavaScript("location.hash = 'files'");
		await new Promise((resolve) => setTimeout(resolve, 1100));
		const background = await win.webContents.executeJavaScript(
			"getComputedStyle(document.querySelector('.app-shell') ?? document.body).backgroundColor"
		);
		const horizontalOverflow = await win.webContents.executeJavaScript(
			"document.documentElement.scrollWidth > document.documentElement.clientWidth + 2"
		);
		const modalOpen = await win.webContents.executeJavaScript(
			"Boolean(document.querySelector('.modal-backdrop'))"
		);
		await capture(win, path.join(smokeDir, 'files-light.png'));
		await win.webContents.executeJavaScript("location.hash = 'settings'");
		await new Promise((resolve) => setTimeout(resolve, 900));
		await capture(win, path.join(smokeDir, 'settings-light.png'));
		await win.webContents.executeJavaScript("location.hash = 'customize'");
		await new Promise((resolve) => setTimeout(resolve, 900));
		await capture(win, path.join(smokeDir, 'customize-light.png'));
		results.lightTheme = { background, horizontalOverflow, modalOpen };
		await win.webContents.executeJavaScript("window.nexus.settings.set({ theme: 'dark' })");
		await new Promise((resolve) => setTimeout(resolve, 500));
	} catch (error) {
		results.lightTheme = { error: error instanceof Error ? error.message : String(error) };
	}

	try {
		const backupFile = path.join(smokeDir, 'profile-test.clouddock');
		fs.rmSync(backupFile, { force: true });
		const created = await services.backup.createData(backupFile);
		const restored = await services.backup.restore(backupFile);
		results.backup = {
			path: created.path,
			bytes: created.bytes,
			entries: created.entries,
			restored: restored.ok,
			restarting: restored.restarting,
			indexFiles: fs.existsSync(path.join(ctx.userData, 'index'))
		};
	} catch (error) {
		results.backup = { error: error instanceof Error ? error.message : String(error) };
	}

	if (app.isPackaged && process.env.CLOUDDOCK_SMOKE_FULL === '1') {
		try {
			const fullFile = path.join(smokeDir, 'full-package-test.zip');
			fs.rmSync(fullFile, { force: true });
			const full = await services.backup.createFull(fullFile);
			results.fullBackup = {
				path: full.path,
				bytes: full.bytes,
				entries: full.entries,
				exists: fs.existsSync(fullFile)
			};
		} catch (error) {
			results.fullBackup = { error: error instanceof Error ? error.message : String(error) };
		}
	}

	fs.writeFileSync(path.join(smokeDir, 'results.json'), JSON.stringify(results, null, 2), 'utf8');
	app.quit();
}

async function capture(window: BrowserWindow, file: string): Promise<void> {
	try {
		if (!window.isDestroyed()) {
			// A window that is behind the terminal can hand back a stale frame;
			// bring it forward and give the compositor a moment to paint.
			if (window.isMinimized()) window.restore();
			window.show();
			window.focus();
			await new Promise((resolve) => setTimeout(resolve, 120));
		}
		const image = await window.webContents.capturePage();
		await fsp.writeFile(file, image.toPNG());
	} catch (error) {
		ctx?.log('Screenshot failed', error);
	}
}

async function bootstrap(): Promise<void> {
	if (!isSmoke && portable) {
		const wiped = await purgeIfPending(portable.dataDir);
		if (wiped) {
			// Recreate the session/temp folders removed by the wipe before
			// Chromium and the services start using them.
			applyPortablePaths(portable.dataDir);
		}
	}
	await app.whenReady();
	app.setName(APP_NAME);
	Menu.setApplicationMenu(null);
	app.setAppUserModelId(APP_ID);

	const vault = new SecureVault(app.getPath('userData'), (channel, payload) => {
		for (const window of BrowserWindow.getAllWindows()) {
			if (!window.isDestroyed()) window.webContents.send(channel, payload);
		}
	});
	const context = createContext(app.getPath('userData'), isSmoke, vault);
	ctx = context;
	const rclone = new Rclone(context);
	const indexer = new IndexService(context, rclone);
	const search = new SearchService(context, indexer);
	const duplicates = new DuplicateService(context, indexer);
	const mounts = new MountService(context, rclone);
	const volumes = new VolumeService(context);
	const thumbs = new ThumbService(context);
	const encryption = new EncryptionService(context, rclone);
	const transfers = new TransferService(context, rclone, encryption, (sourceId) => {
		emitFilesChanged(context, sourceId);
		void mounts.refresh(sourceId).catch(() => undefined);
	});
	const files = new FileService(context, rclone, indexer, thumbs, transfers, encryption, (sourceId, changedPath) => {
		emitFilesChanged(context, sourceId, changedPath);
		void mounts.refresh(sourceId).catch(() => undefined);
	});
	const backup = new BackupService(context);
	const shellIntegration = new ShellIntegrationService(context);
	const oauth = new OAuthManager(context, rclone, async (providerId, name, remote, remotePath) => {
		const source = addCloudSource(context, providerId, name, remote, remotePath);
		await verifyCloudSource(context, rclone, source);
		context.refreshTray?.();
		return source;
	});
	const browser = new BuiltinBrowser(context);
	const bag: Services = {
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
	};
	services = bag;

	protocol.handle('clouddock-media', async (request) => {
		try {
			const url = new URL(request.url);
			if (url.host !== 'local') return new Response('Not found', { status: 404 });
			const encoded = url.pathname.replace(/^\//, '');
			const filePath = Buffer.from(encoded, 'base64url').toString('utf8');
			const stat = await fsp.stat(filePath);
			if (!stat.isFile()) return new Response('Not found', { status: 404 });
			const size = stat.size;
			const headers = new Headers({
				'Content-Type': mimeFor(filePath),
				'Accept-Ranges': 'bytes',
				'Cache-Control': 'no-store'
			});
			const range = request.headers.get('Range');
			if (!range) {
				headers.set('Content-Length', String(size));
				if (request.method === 'HEAD') return new Response(null, { headers });
				const stream = Readable.toWeb(fs.createReadStream(filePath)) as ReadableStream;
				return new Response(stream, { headers });
			}
			const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
			if (!match) {
				return new Response('Range not satisfiable', {
					status: 416,
					headers: { 'Content-Range': `bytes */${size}` }
				});
			}
			let start = match[1] ? Number(match[1]) : 0;
			let end = match[2] ? Number(match[2]) : size - 1;
			if (!match[1] && match[2]) {
				start = Math.max(0, size - Number(match[2]));
				end = size - 1;
			}
			if (start >= size || end >= size || start > end) {
				return new Response('Range not satisfiable', {
					status: 416,
					headers: { 'Content-Range': `bytes */${size}` }
				});
			}
			headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
			headers.set('Content-Length', String(end - start + 1));
			const stream = Readable.toWeb(fs.createReadStream(filePath, { start, end })) as ReadableStream;
			return new Response(stream, { status: 206, headers });
		} catch {
			return new Response('Not found', { status: 404 });
		}
	});

	registerIpc(context, bag);
	registerDockIpc();
	await repairDropboxSharedFiles(bag).catch((error) =>
		context.log('Dropbox config repair failed', error)
	);
	indexer.startScheduler();
	await mounts.reconcile().catch((error) => context.log('Mount reconciliation failed', error));
	pendingOpenWith = shellLaunchPaths(process.argv);

	if (isSmoke) {
		try {
			await seedDemo(bag);
		} catch (error) {
			context.log('Smoke seed failed', error);
		}
	}

	wireMainWindow(createWindow());

	if (isSmoke && win) {
		win.webContents.once('did-finish-load', () => {
			void runSmoke(bag);
		});
	}
}

if (isSmoke) {
	void bootstrap().catch((error) => {
		console.error(error);
		app.exit(1);
	});
} else {
	const gotLock = app.requestSingleInstanceLock();
	if (!gotLock) {
		app.quit();
	} else {
		app.on('second-instance', (_event, argv) => {
			const paths = shellLaunchPaths(argv);
			if (!win) {
				queueOpenWith(paths);
				return;
			}
			if (win.isMinimized()) win.restore();
			win.show();
			win.focus();
			queueOpenWith(paths);
		});
		void bootstrap().catch((error) => {
			dialog.showErrorBox(`${APP_NAME} could not start`, error instanceof Error ? error.message : String(error));
			app.quit();
		});
	}
}

app.on('window-all-closed', () => {
	if (process.platform === 'darwin') return;
	if (!forceQuit && ctx?.store.data.settings.backgroundMode !== false) {
		// Keep the process and its mounts alive; the tray reopens the window.
		ensureTray();
		return;
	}
	app.quit();
});

app.on('before-quit', (event) => {
	destroyDockWindow();
	services?.browser.close();
	services?.oauth.shutdown();
	services?.transfers.shutdown();
	services?.indexer.shutdown();
	if (quitting || !services) {
		quitting = true;
		destroyTray();
		return;
	}
	const needsMounts = services.mounts.mounts.length > 0;
	const needsEncrypt = Boolean(ctx?.vault.enabled && !ctx.vault.locked);
	if (!needsMounts && !needsEncrypt) {
		quitting = true;
		destroyTray();
		return;
	}
	event.preventDefault();
	quitting = true;
	void (async () => {
		try {
			if (needsMounts) {
				await Promise.race([
					services!.mounts.shutdown(),
					new Promise((resolve) => setTimeout(resolve, 8000))
				]);
			}
			if (needsEncrypt && ctx) {
				ctx.store.save();
				// Give Chromium a moment to release its profile handles before
				// the session data is encrypted.
				await new Promise((resolve) => setTimeout(resolve, 350));
				await ctx.vault.encryptAll('encrypt');
			}
		} catch (error) {
			ctx?.log('Could not encrypt data before quit', error);
		} finally {
			destroyTray();
			app.quit();
		}
	})();
});
