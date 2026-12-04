import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { BrowserWindow, app, session, shell, type Session, type WebContents } from 'electron';
import type { Ctx } from './context';
import { emitToast } from './context';
import type {
	BrowserCaptureInput,
	BrowserContext,
	BrowserCookie,
	BrowserGuide,
	BrowserNavState,
	BrowserSessionSnapshot
} from '../shared/browser';
import type { BrowserProfile } from '../shared/types';
import { ensureDir, readJson, shortId, writeJsonAtomic } from './util';

const DEFAULT_PROFILE_ID = 'default';
const DEFAULT_PARTITION = 'persist:clouddock-browser';

function cleanChromeUserAgent(): string {
	const major = (process.versions.chrome ?? '131').split('.')[0] || '131';
	return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

function safeName(value: string): string {
	return (
		value
			.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
			.replace(/\s+/g, ' ')
			.trim()
			.slice(0, 80) || 'download'
	);
}

function hostOf(url: string): string {
	try {
		return new URL(url).hostname.replace(/^www\./i, '') || 'site';
	} catch {
		return 'site';
	}
}

/** Sites whose cookies often live on a sibling host (Terabox uses ndus on dm.*). */
function cookieUrls(url: string): string[] {
	const urls = [url];
	try {
		const host = new URL(url).hostname.toLowerCase();
		if (host.includes('terabox') || host.includes('1024tera')) {
			urls.push(
				'https://www.terabox.com/',
				'https://terabox.com/',
				'https://dm.terabox.com/',
				'https://www.1024tera.com/',
				'https://1024tera.com/'
			);
		}
		if (host.includes('google')) {
			urls.push('https://accounts.google.com/', 'https://drive.google.com/');
		}
	} catch {
		/* keep the original URL */
	}
	return [...new Set(urls)];
}

function cookieKey(cookie: BrowserCookie): string {
	return `${cookie.domain}|${cookie.path}|${cookie.name}`;
}

function sortCookies(cookies: BrowserCookie[]): BrowserCookie[] {
	return [...cookies].sort((a, b) => {
		// Terabox refuses to connect without ndus; surface it first in the UI.
		if (a.name === 'ndus') return -1;
		if (b.name === 'ndus') return 1;
		return a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name);
	});
}

interface ProfileFile {
	version: 1;
	active: string;
	profiles: BrowserProfile[];
}

/**
 * A real Chromium browser that lives inside CloudDock.
 *
 * Each sign-in can use its own persistent partition, so two Google Drive or
 * MEGA accounts never share cookies. Partitions live inside CloudDockData and
 * are encrypted with the rest of the profile when the app lock is enabled.
 */
export class BuiltinBrowser {
	private win: BrowserWindow | null = null;
	private guest: WebContents | null = null;
	private context: BrowserContext = {};
	private profileFile: string;
	private profilesData: ProfileFile;
	private readonly configured = new Set<string>();
	private readonly downloadsDir: string;
	private readonly sessionsDir: string;

	constructor(private ctx: Ctx) {
		this.downloadsDir = path.join(ctx.userData, 'browser-downloads');
		this.sessionsDir = path.join(ctx.userData, 'browser-sessions');
		this.profileFile = path.join(ctx.userData, 'browser-profiles.json');
		ensureDir(this.downloadsDir);
		ensureDir(this.sessionsDir);
		this.profilesData = readJson<ProfileFile>(this.profileFile, {
			version: 1,
			active: DEFAULT_PROFILE_ID,
			profiles: []
		});
		this.ensureDefaultProfile();
	}

	private ensureDefaultProfile(): void {
		if (!Array.isArray(this.profilesData.profiles)) this.profilesData.profiles = [];
		if (!this.profilesData.profiles.some((profile) => profile.id === DEFAULT_PROFILE_ID)) {
			this.profilesData.profiles.unshift({
				id: DEFAULT_PROFILE_ID,
				name: 'Main account',
				partition: DEFAULT_PARTITION,
				createdAt: Date.now()
			});
		}
		if (!this.profilesData.profiles.some((profile) => profile.id === this.profilesData.active)) {
			this.profilesData.active = DEFAULT_PROFILE_ID;
		}
		this.saveProfiles();
	}

	private saveProfiles(): void {
		writeJsonAtomic(this.profileFile, this.profilesData);
	}

	profiles(): BrowserProfile[] {
		return this.profilesData.profiles.map((profile) => ({ ...profile }));
	}

	activeProfile(): BrowserProfile {
		return (
			this.profilesData.profiles.find((profile) => profile.id === this.profilesData.active) ??
			this.profilesData.profiles[0]
		);
	}

	private profile(id?: string): BrowserProfile {
		const wanted = id || this.profilesData.active;
		return (
			this.profilesData.profiles.find((profile) => profile.id === wanted) ?? this.activeProfile()
		);
	}

	addProfile(name: string, provider?: string): BrowserProfile {
		const clean = String(name ?? '').trim().slice(0, 60) || 'New account';
		const id = shortId('bp_');
		const profile: BrowserProfile = {
			id,
			name: clean,
			partition: `persist:clouddock-browser-${id}`,
			provider,
			createdAt: Date.now()
		};
		this.profilesData.profiles.push(profile);
		this.saveProfiles();
		this.ctx.store.data.settings.browserProfile = id;
		this.ctx.store.save();
		return { ...profile };
	}

	async removeProfile(id: string): Promise<BrowserProfile[]> {
		if (id === DEFAULT_PROFILE_ID) throw new Error('The main browser profile cannot be removed.');
		const profile = this.profilesData.profiles.find((item) => item.id === id);
		if (!profile) return this.profiles();
		if (this.profilesData.active === id) {
			this.profilesData.active = DEFAULT_PROFILE_ID;
			this.ctx.store.data.settings.browserProfile = DEFAULT_PROFILE_ID;
			this.ctx.store.save();
			this.close();
		}
		this.profilesData.profiles = this.profilesData.profiles.filter((item) => item.id !== id);
		this.saveProfiles();
		await session.fromPartition(profile.partition).clearStorageData().catch(() => undefined);
		return this.profiles();
	}

	private sessionFor(profile: BrowserProfile): Session {
		const browserSession = session.fromPartition(profile.partition);
		if (this.configured.has(profile.partition)) return browserSession;
		this.configured.add(profile.partition);
		browserSession.setUserAgent(cleanChromeUserAgent());
		browserSession.setPermissionRequestHandler((_contents, permission, callback) => {
			const allowed = new Set([
				'clipboard-read',
				'clipboard-sanitized-write',
				'fullscreen',
				'pointerLock'
			]);
			callback(allowed.has(permission));
		});
		browserSession.on('will-download', (_event, item) => {
			const base = safeName(item.getFilename());
			let target = path.join(this.downloadsDir, base);
			if (fs.existsSync(target)) {
				const ext = path.extname(base);
				const stem = ext ? base.slice(0, -ext.length) : base;
				for (let index = 1; index < 500; index += 1) {
					const candidate = path.join(this.downloadsDir, `${stem} (${index})${ext}`);
					if (!fs.existsSync(candidate)) {
						target = candidate;
						break;
					}
				}
			}
			item.setSavePath(target);
			item.once('done', (_doneEvent, state) => {
				if (state === 'completed') {
					emitToast(this.ctx, 'success', `Browser download saved: ${path.basename(target)}`);
				}
			});
		});
		return browserSession;
	}

	get userAgent(): string {
		return cleanChromeUserAgent();
	}

	currentContext(): BrowserContext {
		const profile = this.activeProfile();
		return {
			...this.context,
			userAgent: cleanChromeUserAgent(),
			partition: profile.partition,
			profileId: profile.id,
			profileName: profile.name,
			profiles: this.profiles()
		};
	}

	open(
		options: {
			url?: string;
			oauthSessionId?: string;
			providerName?: string;
			profileId?: string;
			guide?: BrowserGuide;
		} = {}
	): void {
		const settings = this.ctx.store.data.settings;
		const profile = this.profile(options.profileId || settings.browserProfile);
		if (this.profilesData.active !== profile.id) {
			this.profilesData.active = profile.id;
			profile.lastUsedAt = Date.now();
			this.saveProfiles();
		}
		this.sessionFor(profile);
		const previousOAuth = this.context.oauthSessionId;
		const switchingOAuth = Boolean(
			options.oauthSessionId && options.oauthSessionId !== previousOAuth
		);
		const switchingProfile = Boolean(
			options.profileId && options.profileId !== this.context.profileId
		);
		this.context = {
			url: options.url ?? '',
			oauthSessionId: options.oauthSessionId,
			providerName: options.providerName,
			guide: options.guide,
			theme: settings.theme === 'light' ? 'light' : 'dark',
			userAgent: cleanChromeUserAgent(),
			partition: profile.partition,
			profileId: profile.id,
			profileName: profile.name,
			profiles: this.profiles()
		};

		if (this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
			if (switchingOAuth || switchingProfile) {
				// A new authorization or account gets a fresh window so the
				// banner, address and partition can never point at the old one.
				const previous = this.win;
				this.win = null;
				this.guest = null;
				previous.destroy();
			} else {
				// A live window may already be on the home page. Push the new
				// provider context so the address bar, OAuth banner and guide
				// strip match the navigation that is about to happen.
				this.win.webContents.send('browser:context-changed', this.context);
				if (options.url) this.win.webContents.send('browser:navigate', options.url);
				this.win.show();
				this.win.focus();
				return;
			}
		}

		const parent = this.ctx.win && !this.ctx.win.isDestroyed() ? this.ctx.win : undefined;
		const win = new BrowserWindow({
			width: 1180,
			height: 820,
			minWidth: 900,
			minHeight: 600,
			parent,
			modal: false,
			show: false,
			autoHideMenuBar: true,
			backgroundColor: this.context.theme === 'light' ? '#f4f5f8' : '#15151f',
			title: `CloudDock Browser · ${profile.name}`,
			icon: this.iconPath(),
			webPreferences: {
				preload: path.join(__dirname, 'browser.js'),
				contextIsolation: true,
				nodeIntegration: false,
				sandbox: false,
				webSecurity: true,
				webviewTag: true,
				spellcheck: true
			}
		});
		this.win = win;

		win.once('ready-to-show', () => win.show());
		win.on('closed', () => {
			// A replaced window can close after its successor was created.
			if (this.win !== win) return;
			this.win = null;
			this.guest = null;
			this.context = {};
		});

		win.webContents.on('did-attach-webview', (_event, guest) => {
			this.attachGuest(guest);
		});

		const devUrl = process.env.VITE_DEV_SERVER_URL;
		if (devUrl) {
			void win.loadURL(`${devUrl.replace(/\/$/, '')}/browser.html`);
		} else {
			void win.loadFile(path.join(__dirname, '..', 'dist', 'browser.html'));
		}
	}

	switchProfile(id: string): void {
		const profile = this.profilesData.profiles.find((item) => item.id === id);
		if (!profile) throw new Error('Browser profile not found.');
		const currentUrl = this.guest?.getURL() || this.context.url || '';
		this.open({
			url: currentUrl,
			oauthSessionId: this.context.oauthSessionId,
			providerName: this.context.providerName,
			profileId: profile.id
		});
	}

	private iconPath(): string | undefined {
		const packaged = path.join(process.resourcesPath ?? '', 'icon.png');
		const local = path.join(__dirname, '..', 'build', 'icon.png');
		if (app.isPackaged && fs.existsSync(packaged)) return packaged;
		return fs.existsSync(local) ? local : undefined;
	}

	private attachGuest(guest: WebContents): void {
		// Ignore a webview from a browser window that has already been replaced.
		if (!this.win || guest.hostWebContents !== this.win.webContents) return;
		this.guest = guest;
		const partition = this.activeProfile().partition;

		guest.setWindowOpenHandler(({ url }) => {
			if (!/^https?:/i.test(url)) return { action: 'deny' };
			return {
				action: 'allow',
				overrideBrowserWindowOptions: {
					parent: this.win ?? undefined,
					width: 980,
					height: 720,
					autoHideMenuBar: true,
					backgroundColor: '#15151f',
					webPreferences: {
						partition,
						contextIsolation: true,
						nodeIntegration: false,
						sandbox: true
					}
				}
			};
		});

		const send = (patch: Partial<BrowserNavState> = {}) => {
			if (!this.win || this.win.isDestroyed() || guest.isDestroyed()) return;
			const state: BrowserNavState = {
				url: guest.getURL(),
				title: guest.getTitle(),
				canGoBack: guest.canGoBack(),
				canGoForward: guest.canGoForward(),
				...patch
			};
			this.win.webContents.send('browser:nav', state);
		};

		guest.on('did-start-navigation', (_event, _url, _isInPlace, isMainFrame) => {
			if (isMainFrame) send({ loading: true, progress: 0.08, error: undefined });
		});
		guest.on('did-start-loading', () => send({ loading: true, progress: 0.15, error: undefined }));
		guest.on('dom-ready', () => send({ loading: true, progress: 0.62 }));
		guest.on('did-frame-finish-load', (_event, isMainFrame) => {
			if (isMainFrame) send({ loading: true, progress: 0.86 });
		});
		guest.on('did-stop-loading', () => send({ loading: false, progress: 1 }));
		guest.on('did-navigate', () => send({ error: undefined }));
		guest.on('did-navigate-in-page', () => send());
		guest.on('page-title-updated', () => send());
		guest.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
			// -3 is ERR_ABORTED and happens on normal redirects.
			if (!isMainFrame || code === -3) return;
			send({ error: `${description || 'Could not load the page'} (${url})`, loading: false });
		});
	}

	async cookies(url: string, profileId?: string): Promise<BrowserCookie[]> {
		if (!/^https?:/i.test(url)) return [];
		const profile = this.profile(profileId);
		const browserSession = this.sessionFor(profile);
		const merged = new Map<string, BrowserCookie>();
		for (const target of cookieUrls(url)) {
			const list = await browserSession.cookies.get({ url: target }).catch(() => []);
			for (const cookie of list) {
				const mapped: BrowserCookie = {
					name: cookie.name,
					value: cookie.value,
					domain: cookie.domain ?? '',
					path: cookie.path ?? '/',
					secure: Boolean(cookie.secure),
					httpOnly: Boolean(cookie.httpOnly),
					session: Boolean(cookie.session),
					expirationDate: cookie.expirationDate
				};
				merged.set(cookieKey(mapped), mapped);
			}
		}
		return sortCookies([...merged.values()]);
	}

	async capture(input: BrowserCaptureInput): Promise<BrowserSessionSnapshot> {
		const url = String(input?.url ?? '').slice(0, 4096);
		if (!/^https?:/i.test(url)) throw new Error('Open a website before saving its session.');
		const host = hostOf(url);
		const id = shortId('browser_');
		const capturedAt = Date.now();
		const snapshot: BrowserSessionSnapshot = {
			id,
			host,
			url,
			title: String(input.title ?? '').slice(0, 300),
			capturedAt,
			cookies: Array.isArray(input.cookies) ? input.cookies.slice(0, 500) : [],
			localStorage: sanitizeStore(input.localStorage),
			sessionStorage: sanitizeStore(input.sessionStorage),
			file: ''
		};
		const file = path.join(
			this.sessionsDir,
			`${new Date(capturedAt).toISOString().replace(/[:.]/g, '-')}-${safeName(host)}-${id}.json`
		);
		snapshot.file = file;
		writeJsonAtomic(file, snapshot);
		await this.trimSessions();
		return snapshot;
	}

	async sessions(): Promise<BrowserSessionSnapshot[]> {
		const files = await fsp.readdir(this.sessionsDir).catch(() => [] as string[]);
		const out: BrowserSessionSnapshot[] = [];
		for (const file of files) {
			if (!file.toLowerCase().endsWith('.json')) continue;
			const full = path.join(this.sessionsDir, file);
			const value = readJson<BrowserSessionSnapshot | null>(full, null);
			if (value && value.id && value.host) out.push({ ...value, file: full });
		}
		return out.sort((a, b) => b.capturedAt - a.capturedAt).slice(0, 100);
	}

	async removeSession(id: string): Promise<void> {
		const sessions = await this.sessions();
		const found = sessions.find((sessionItem) => sessionItem.id === id);
		if (!found) return;
		await fsp.rm(found.file, { force: true }).catch(() => undefined);
	}

	/** Remove browser snapshots and cookies that mention any of these hosts. */
	async purgeTraces(keywords: string[]): Promise<void> {
		const needles = keywords.map((item) => item.toLowerCase()).filter(Boolean);
		if (needles.length === 0) return;
		const matches = (value: string) => needles.some((needle) => value.toLowerCase().includes(needle));
		const sessions = await this.sessions();
		for (const snapshot of sessions) {
			if (!matches(snapshot.host) && !matches(snapshot.url)) continue;
			await fsp.rm(snapshot.file, { force: true }).catch(() => undefined);
		}
		for (const profile of this.profilesData.profiles) {
			const browserSession = this.sessionFor(profile);
			const cookies = await browserSession.cookies.get({}).catch(() => []);
			for (const cookie of cookies) {
				if (!matches(cookie.domain ?? '')) continue;
				await browserSession.cookies
					.remove(`https://${(cookie.domain ?? '').replace(/^\./, '')}${cookie.path ?? '/'}`, cookie.name)
					.catch(() => undefined);
			}
		}
	}

	async clear(profileId?: string): Promise<void> {
		const browserSession = this.sessionFor(this.profile(profileId));
		await browserSession.clearStorageData();
		await browserSession.clearCache();
	}

	async openExternal(url: string): Promise<void> {
		if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) links can be opened.');
		await shell.openExternal(url);
	}

	close(): void {
		if (this.win && !this.win.isDestroyed()) this.win.close();
	}

	private async trimSessions(): Promise<void> {
		const sessions = await this.sessions();
		for (const sessionItem of sessions.slice(50)) {
			await fsp.rm(sessionItem.file, { force: true }).catch(() => undefined);
		}
	}
}

function sanitizeStore(value: unknown): Record<string, string> {
	if (!value || typeof value !== 'object') return {};
	const out: Record<string, string> = {};
	for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, 200)) {
		out[String(key).slice(0, 200)] = String(item ?? '').slice(0, 20_000);
	}
	return out;
}
