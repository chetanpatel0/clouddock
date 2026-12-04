import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
	AlertTriangle,
	ArrowLeft,
	ArrowRight,
	Camera,
	Check,
	ChevronDown,
	ChevronRight,
	Cloud,
	Cookie,
	Copy,
	ExternalLink,
	Globe2,
	Home,
	Loader2,
	Lock,
	Plus,
	RefreshCw,
	Search,
	ShieldCheck,
	Trash2,
	Users,
	X
} from 'lucide-react';
import type {
	BrowserContext,
	BrowserCookie,
	BrowserNavState,
	BrowserSessionSnapshot
} from '@shared/browser';
import type { BrowserProfile, OAuthSession } from '@shared/types';
import './browser.css';

declare global {
	interface Window {
		clouddockBrowser: import('@shared/browser').BrowserApi;
	}
}

interface WebviewElement extends HTMLElement {
	loadURL(url: string): Promise<void>;
	getURL(): string;
	getTitle(): string;
	canGoBack(): boolean;
	canGoForward(): boolean;
	goBack(): void;
	goForward(): void;
	reload(): void;
	stop(): void;
	executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
}

const PARTITION = 'persist:clouddock-browser';

const PROVIDERS = [
	{ name: 'Google Drive', url: 'https://drive.google.com', color: '#4285f4', letter: 'G' },
	{ name: 'Dropbox', url: 'https://www.dropbox.com/home', color: '#0061ff', letter: 'D' },
	{ name: 'OneDrive', url: 'https://onedrive.live.com', color: '#0078d4', letter: 'O' },
	{ name: 'MEGA', url: 'https://mega.nz/login', color: '#d9272e', letter: 'M' },
	{ name: 'pCloud', url: 'https://my.pcloud.com', color: '#21b6ff', letter: 'p' },
	{ name: 'Box', url: 'https://app.box.com/login', color: '#0061d5', letter: 'B' },
	{ name: 'Yandex Disk', url: 'https://disk.yandex.com', color: '#fc3f1d', letter: 'Y' },
	{ name: 'Zoho WorkDrive', url: 'https://workdrive.zoho.com', color: '#e42527', letter: 'Z' },
	{ name: 'Jottacloud', url: 'https://www.jottacloud.com', color: '#00a4e4', letter: 'J' },
	{ name: 'Mail.ru Cloud', url: 'https://cloud.mail.ru', color: '#005ff9', letter: 'M' },
	{ name: 'Proton Drive', url: 'https://drive.proton.me', color: '#6d4aff', letter: 'P' },
	{ name: 'Koofr', url: 'https://app.koofr.net', color: '#ff5c00', letter: 'K' }
];

function displayUrl(url: string): string {
	return !url || url === 'about:blank' ? '' : url;
}

function normalizeUrl(value: string): string {
	const text = value.trim();
	if (!text) return 'about:blank';
	if (/^(https?|about|file):/i.test(text)) return text;
	if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(text)) return `http://${text}`;
	if (/^[\w-]+(\.[\w-]+)+([/:?#].*)?$/.test(text)) return `https://${text}`;
	return `https://duckduckgo.com/?q=${encodeURIComponent(text)}`;
}

function isLocalCallback(url: string): boolean {
	return /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+\//i.test(url);
}

function timeAgo(value: number): string {
	const seconds = Math.max(1, Math.round((Date.now() - value) / 1000));
	if (seconds < 60) return `${seconds}s ago`;
	if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
	if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
	return `${Math.round(seconds / 86400)}d ago`;
}

async function copyText(value: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(value);
	} catch {
		const node = document.createElement('textarea');
		node.value = value;
		node.style.position = 'fixed';
		node.style.opacity = '0';
		document.body.appendChild(node);
		node.select();
		document.execCommand('copy');
		node.remove();
	}
}

/** Cookie header format expected by rclone backends such as Terabox. */
function cookieHeader(cookies: BrowserCookie[]): string {
	return cookies
		.filter((cookie) => cookie.name && cookie.value !== undefined)
		.map((cookie) => `${cookie.name}=${cookie.value}`)
		.join('; ');
}

function BrowserApp() {
	const [context, setContext] = useState<BrowserContext | null>(null);
	const [url, setUrl] = useState('');
	const [address, setAddress] = useState('');
	const [title, setTitle] = useState('CloudDock Browser');
	const [loading, setLoading] = useState(false);
	const [canBack, setCanBack] = useState(false);
	const [canForward, setCanForward] = useState(false);
	const [error, setError] = useState('');
	const [oauth, setOauth] = useState<OAuthSession | null>(null);
	const [cookies, setCookies] = useState<BrowserCookie[] | null>(null);
	const [cookiesOpen, setCookiesOpen] = useState(false);
	const [sessionsOpen, setSessionsOpen] = useState(false);
	const [profilesOpen, setProfilesOpen] = useState(false);
	const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
	const [newProfile, setNewProfile] = useState('');
	const [profileBusy, setProfileBusy] = useState(false);
	const [sessions, setSessions] = useState<BrowserSessionSnapshot[]>([]);
	const [saving, setSaving] = useState(false);
	const [toast, setToast] = useState<{ type: string; message: string } | null>(null);
	const [homeQuery, setHomeQuery] = useState('');
	const [ready, setReady] = useState(false);
	const [guideStep, setGuideStep] = useState(0);
	const [guideOpen, setGuideOpen] = useState(true);

	const containerRef = useRef<HTMLDivElement>(null);
	const viewRef = useRef<WebviewElement | null>(null);
	const contextRef = useRef<BrowserContext | null>(null);
	const oauthIdRef = useRef<string | undefined>(undefined);
	const toastTimer = useRef<number | undefined>(undefined);

	const flash = useCallback((type: string, message: string) => {
		setToast({ type, message });
		if (toastTimer.current) window.clearTimeout(toastTimer.current);
		toastTimer.current = window.setTimeout(() => setToast(null), 4200);
	}, []);

	const applyNav = useCallback((state: BrowserNavState) => {
		const next = state.url || '';
		setUrl(next === 'about:blank' ? '' : next);
		setAddress(displayUrl(next));
		setTitle(state.title || 'CloudDock Browser');
		setCanBack(Boolean(state.canGoBack));
		setCanForward(Boolean(state.canGoForward));
		if (typeof state.loading === 'boolean') setLoading(state.loading);
		if (state.error) setError(state.error);
		else if (!state.loading) setError('');
	}, []);

	const navigate = useCallback(
		(value: string) => {
			const next = normalizeUrl(value);
			const view = viewRef.current;
			if (!view) return;
			setError('');
			if (next === 'about:blank') {
				void view.loadURL('about:blank');
				setUrl('');
				setAddress('');
				return;
			}
			void view.loadURL(next).catch((loadError: unknown) => {
				setError(loadError instanceof Error ? loadError.message : String(loadError));
			});
		},
		[]
	);

	useEffect(() => {
		let alive = true;
		const offNav = window.clouddockBrowser.onNav(applyNav);
		const offNavigate = window.clouddockBrowser.onNavigate((next) => navigate(next));
		const offContext = window.clouddockBrowser.onContext((next) => {
			contextRef.current = next;
			oauthIdRef.current = next.oauthSessionId;
			setContext(next);
			setProfiles(next.profiles ?? []);
			setGuideStep(0);
			setGuideOpen(Boolean(next.guide));
			document.body.dataset.theme = next.theme === 'light' ? 'light' : 'dark';
		});
		const offOAuth = window.clouddockBrowser.onOAuth((session) => {
			if (oauthIdRef.current && session.id === oauthIdRef.current) setOauth(session);
		});
		const offToast = window.clouddockBrowser.onToast((next) => flash(next.type, next.message));

		window.clouddockBrowser
			.context()
			.then((next) => {
				if (!alive) return;
				contextRef.current = next;
				oauthIdRef.current = next.oauthSessionId;
				setContext(next);
				setProfiles(next.profiles ?? []);
				document.body.dataset.theme = next.theme === 'light' ? 'light' : 'dark';
				const start = next.url ?? '';
				setUrl(displayUrl(start));
				setAddress(displayUrl(start));
				setReady(true);
				if (next.oauthSessionId) {
					void window.clouddockBrowser.oauthState().then((list) => {
						if (!alive) return;
						const found = list.find((item) => item.id === next.oauthSessionId);
						if (found) setOauth(found);
					});
				}
			})
			.catch((loadError: unknown) => {
				if (alive) setError(loadError instanceof Error ? loadError.message : String(loadError));
			});

		return () => {
			alive = false;
			offNav();
			offNavigate();
			offContext();
			offOAuth();
			offToast();
		};
	}, [applyNav, flash, navigate]);

	// Create the Chromium webview exactly once, after the context arrives.
	// Context updates (new provider, OAuth session, guide) must not rebuild it:
	// the guest page keeps its sign-in state and the main process drives it
	// through browser:navigate instead.
	useEffect(() => {
		if (!ready || viewRef.current || !containerRef.current) return;
		const initial = contextRef.current;
		if (!initial) return;
		const view = document.createElement('webview') as WebviewElement;
		view.className = 'cdb-webview';
		view.setAttribute('partition', initial.partition || PARTITION);
		view.setAttribute('allowpopups', 'true');
		if (initial.userAgent) view.setAttribute('useragent', initial.userAgent);
		view.setAttribute('src', initial.url || 'about:blank');
		containerRef.current.appendChild(view);
		viewRef.current = view;

		const sync = () => {
			setCanBack(view.canGoBack());
			setCanForward(view.canGoForward());
			const current = view.getURL() || '';
			setUrl(current === 'about:blank' ? '' : current);
			setAddress(displayUrl(current));
			setTitle(view.getTitle() || 'CloudDock Browser');
		};
		const onStart = () => setLoading(true);
		const onStop = () => {
			setLoading(false);
			sync();
		};
		const onNavigateEvent = () => {
			setError('');
			sync();
		};
		const onTitle = () => setTitle(view.getTitle() || 'CloudDock Browser');
		const onFail = (event: any) => {
			if (event?.errorCode === -3 || event?.isMainFrame === false) return;
			setError(`${event?.errorDescription || 'Could not load the page'}`);
			setLoading(false);
		};

		view.addEventListener('did-start-loading', onStart);
		view.addEventListener('did-stop-loading', onStop);
		view.addEventListener('did-navigate', onNavigateEvent);
		view.addEventListener('did-navigate-in-page', onNavigateEvent);
		view.addEventListener('page-title-updated', onTitle);
		view.addEventListener('did-fail-load', onFail);
		view.addEventListener('dom-ready', sync);

		return () => {
			view.removeEventListener('did-start-loading', onStart);
			view.removeEventListener('did-stop-loading', onStop);
			view.removeEventListener('did-navigate', onNavigateEvent);
			view.removeEventListener('did-navigate-in-page', onNavigateEvent);
			view.removeEventListener('page-title-updated', onTitle);
			view.removeEventListener('did-fail-load', onFail);
			view.removeEventListener('dom-ready', sync);
			view.remove();
			viewRef.current = null;
		};
	}, [ready]);

	useEffect(() => {
		const key = (event: KeyboardEvent) => {
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
				event.preventDefault();
				document.getElementById('cdb-address')?.focus();
				(document.getElementById('cdb-address') as HTMLInputElement | null)?.select();
				return;
			}
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r') {
				event.preventDefault();
				viewRef.current?.reload();
				return;
			}
			if (event.altKey && event.key === 'ArrowLeft') {
				event.preventDefault();
				viewRef.current?.goBack();
				return;
			}
			if (event.altKey && event.key === 'ArrowRight') {
				event.preventDefault();
				viewRef.current?.goForward();
				return;
			}
			if (event.key === 'Escape') {
				setCookiesOpen(false);
				setSessionsOpen(false);
				setProfilesOpen(false);
			}
		};
		window.addEventListener('keydown', key);
		return () => window.removeEventListener('keydown', key);
	}, []);

	const submitAddress = (event: React.FormEvent) => {
		event.preventDefault();
		navigate(address);
	};

	const openCookies = async () => {
		setCookiesOpen(true);
		setSessionsOpen(false);
		try {
			const list = await window.clouddockBrowser.cookies(url || viewRef.current?.getURL() || '');
			setCookies(list);
		} catch (loadError) {
			flash('error', loadError instanceof Error ? loadError.message : String(loadError));
		}
	};

	const openSessions = async () => {
		setSessionsOpen(true);
		setCookiesOpen(false);
		setProfilesOpen(false);
		try {
			setSessions(await window.clouddockBrowser.sessions());
		} catch (loadError) {
			flash('error', loadError instanceof Error ? loadError.message : String(loadError));
		}
	};

	const openProfiles = async () => {
		setProfilesOpen(true);
		setCookiesOpen(false);
		setSessionsOpen(false);
		try {
			setProfiles(await window.clouddockBrowser.profiles());
		} catch (loadError) {
			flash('error', loadError instanceof Error ? loadError.message : String(loadError));
		}
	};

	const switchProfile = async (id: string) => {
		if (id === context?.profileId) {
			setProfilesOpen(false);
			return;
		}
		setProfileBusy(true);
		try {
			await window.clouddockBrowser.switchProfile(id);
		} catch (loadError) {
			flash('error', loadError instanceof Error ? loadError.message : String(loadError));
			setProfileBusy(false);
		}
	};

	const createProfile = async () => {
		const name = newProfile.trim();
		if (!name) return;
		setProfileBusy(true);
		try {
			const profile = await window.clouddockBrowser.addProfile(name);
			setProfiles(await window.clouddockBrowser.profiles());
			setNewProfile('');
			await window.clouddockBrowser.switchProfile(profile.id);
		} catch (loadError) {
			flash('error', loadError instanceof Error ? loadError.message : String(loadError));
			setProfileBusy(false);
		}
	};

	const copyCookieHeader = async (list: BrowserCookie[] | null) => {
		if (!list || list.length === 0) {
			flash('error', 'No cookies to copy for this page yet.');
			return;
		}
		try {
			await copyText(cookieHeader(list));
			flash('success', `Copied ${list.length} cookie${list.length === 1 ? '' : 's'} as a Cookie header.`);
		} catch (loadError) {
			flash('error', loadError instanceof Error ? loadError.message : String(loadError));
		}
	};

	const copyOneCookie = async (cookie: BrowserCookie) => {
		try {
			await copyText(`${cookie.name}=${cookie.value}`);
			flash('success', `Copied ${cookie.name}.`);
		} catch (loadError) {
			flash('error', loadError instanceof Error ? loadError.message : String(loadError));
		}
	};

	const capture = async () => {
		const view = viewRef.current;
		const current = view?.getURL() || url;
		if (!current || current === 'about:blank') {
			flash('error', 'Open a website before saving its session.');
			return;
		}
		setSaving(true);
		try {
			const cookieList = await window.clouddockBrowser.cookies(current);
			let localStorage: Record<string, string> = {};
			let sessionStorage: Record<string, string> = {};
			let pageTitle = title;
			try {
				const storage = (await view?.executeJavaScript(
					`(() => {
						const read = (store) => {
							const out = {};
							try {
								for (let i = 0; i < store.length; i += 1) {
									const key = store.key(i);
									if (key) out[key] = store.getItem(key) ?? '';
								}
							} catch (error) {}
							return out;
						};
						return {
							localStorage: read(window.localStorage),
							sessionStorage: read(window.sessionStorage),
							title: document.title || ''
						};
					})()`,
					true
				)) as {
					localStorage?: Record<string, string>;
					sessionStorage?: Record<string, string>;
					title?: string;
				} | null;
				localStorage = storage?.localStorage ?? {};
				sessionStorage = storage?.sessionStorage ?? {};
				pageTitle = storage?.title || pageTitle;
			} catch {
				/* some pages block script injection; cookies are still captured */
			}
			const snapshot = await window.clouddockBrowser.capture({
				url: current,
				title: pageTitle,
				cookies: cookieList,
				localStorage,
				sessionStorage
			});
			flash(
				'success',
				`Saved ${snapshot.cookies.length} cookie${snapshot.cookies.length === 1 ? '' : 's'} and the page session for ${snapshot.host}.`
			);
		} catch (loadError) {
			flash('error', loadError instanceof Error ? loadError.message : String(loadError));
		} finally {
			setSaving(false);
		}
	};

	const clearBrowser = async () => {
		if (!window.confirm('Clear cookies, site data and cache from the CloudDock browser? Saved session snapshots are kept.')) {
			return;
		}
		try {
			await window.clouddockBrowser.clear();
			setCookies([]);
			viewRef.current?.reload();
			flash('success', 'Browser cookies and site data cleared.');
		} catch (loadError) {
			flash('error', loadError instanceof Error ? loadError.message : String(loadError));
		}
	};

	const deleteSession = async (id: string) => {
		try {
			await window.clouddockBrowser.removeSession(id);
			setSessions(await window.clouddockBrowser.sessions());
			flash('success', 'Saved session deleted.');
		} catch (loadError) {
			flash('error', loadError instanceof Error ? loadError.message : String(loadError));
		}
	};

	const finishOAuth = async () => {
		if (!oauth) return;
		const current = viewRef.current?.getURL() || url;
		try {
			await window.clouddockBrowser.oauthManual(oauth.id, current);
			flash('success', 'Authorization delivered. CloudDock is finishing the connection.');
		} catch (loadError) {
			flash('error', loadError instanceof Error ? loadError.message : String(loadError));
		}
	};

	const oauthFinished = oauth?.status === 'success';
	const oauthFailed = oauth?.status === 'error' || oauth?.status === 'cancelled';
	const callbackReached = isLocalCallback(url);
	const showHome = !url && !loading;
	const providerLabel = oauth?.source?.name ?? context?.providerName ?? oauth?.provider ?? 'your cloud';
	const guide = context?.guide;
	const guideSteps = guide?.steps ?? [];
	const activeGuide = guideSteps[Math.min(guideStep, Math.max(0, guideSteps.length - 1))];
	const lastGuide = guideSteps.length === 0 || guideStep >= guideSteps.length - 1;

	return (
		<div className={`cdb-shell ${cookiesOpen || sessionsOpen || profilesOpen ? 'with-drawer' : ''}`}>
			<header className="cdb-toolbar">
				<div className="cdb-nav">
					<button
						className="cdb-icon"
						onClick={() => viewRef.current?.goBack()}
						disabled={!canBack}
						title="Back (Alt+Left)"
					>
						<ArrowLeft size={17} />
					</button>
					<button
						className="cdb-icon"
						onClick={() => viewRef.current?.goForward()}
						disabled={!canForward}
						title="Forward (Alt+Right)"
					>
						<ArrowRight size={17} />
					</button>
					<button
						className="cdb-icon"
						onClick={() => (loading ? viewRef.current?.stop() : viewRef.current?.reload())}
						title={loading ? 'Stop' : 'Reload (Ctrl+R)'}
					>
						{loading ? <X size={16} /> : <RefreshCw size={16} />}
					</button>
					<button className="cdb-icon" onClick={() => navigate('')} title="CloudDock home">
						<Home size={16} />
					</button>
				</div>

				<form className="cdb-address" onSubmit={submitAddress}>
					<span className="cdb-lock" title={url.startsWith('https://') ? 'Secure connection' : 'Address'}>
						{url.startsWith('https://') ? <Lock size={13} /> : <Globe2 size={14} />}
					</span>
					<input
						id="cdb-address"
						value={address}
						onChange={(event) => setAddress(event.target.value)}
						placeholder="Search or enter a website — e.g. drive.google.com"
						spellCheck={false}
						autoComplete="off"
					/>
					<button className="cdb-go" type="submit" title="Go">
						<ChevronRight size={16} />
					</button>
					<div
						className={`cdb-loadbar ${loading ? 'loading' : 'ready'}`}
						title={loading ? 'Page still loading…' : 'Page fully loaded'}
					>
						<span />
					</div>
				</form>

				<div className="cdb-tools">
					<button
						className="cdb-profile"
						onClick={() => void openProfiles()}
						title="Switch account profile"
					>
						<Users size={14} />
						<span>{context?.profileName ?? 'Default'}</span>
						<ChevronDown size={12} />
					</button>
					<button className="cdb-tool" onClick={() => void capture()} disabled={saving || !url} title="Save cookies and page session">
						{saving ? <Loader2 size={15} className="spin" /> : <Camera size={15} />}
						<span>Capture</span>
					</button>
					<button className="cdb-icon" onClick={() => void openCookies()} title="Cookies and site data">
						<Cookie size={16} />
					</button>
					<button className="cdb-icon" onClick={() => void openSessions()} title="Saved sessions">
						<ShieldCheck size={16} />
					</button>
					<button
						className="cdb-icon"
						onClick={() => void window.clouddockBrowser.openExternal(url)}
						disabled={!url}
						title="Open this page in another browser"
					>
						<ExternalLink size={15} />
					</button>
					<button className="cdb-icon" onClick={() => void window.clouddockBrowser.close()} title="Close browser">
						<X size={17} />
					</button>
				</div>
			</header>

			{guide && guideOpen ? (
				<section className="cdb-guide" data-guide-provider={guide.providerId ?? ''}>
					<div className="cdb-guide-head">
						<span className="cdb-guide-icon">{guide.cookie ? <Cookie size={15} /> : <ShieldCheck size={15} />}</span>
						<div className="cdb-guide-title">
							<strong>{guide.title}</strong>
							<span>{guide.summary}</span>
						</div>
						<div className="cdb-guide-tools">
							<span className="cdb-guide-count">
								Step {Math.min(guideStep + 1, guideSteps.length)} of {guideSteps.length}
							</span>
							<button className="cdb-icon" onClick={() => setGuideOpen(false)} title="Hide the sign-in guide">
								<X size={14} />
							</button>
						</div>
					</div>
					{activeGuide ? (
						<div className="cdb-guide-step">
							<strong>{activeGuide.title}</strong>
							<p>{activeGuide.detail}</p>
							{lastGuide && guide.note ? <em>{guide.note}</em> : null}
						</div>
					) : null}
					<div className="cdb-guide-foot">
						<button
							className="cdb-guide-nav"
							onClick={() => setGuideStep((value) => Math.max(0, value - 1))}
							disabled={guideStep === 0}
						>
							<ArrowLeft size={13} /> Back
						</button>
						{lastGuide ? (
							<button className="cdb-guide-done" onClick={() => setGuideOpen(false)}>
								<Check size={13} /> Got it
							</button>
						) : (
							<button
								className="cdb-guide-done"
								onClick={() => setGuideStep((value) => Math.min(guideSteps.length - 1, value + 1))}
							>
								Next <ArrowRight size={13} />
							</button>
						)}
					</div>
				</section>
			) : guide ? (
				<button className="cdb-guide-mini" onClick={() => setGuideOpen(true)}>
					<ShieldCheck size={13} /> Show the {guide.providerName} sign-in guide
				</button>
			) : null}

			{oauth ? (
				<div className={`cdb-oauth ${oauthFinished ? 'ok' : oauthFailed ? 'bad' : ''}`}>
					<div className="cdb-oauth-icon">
						{oauthFinished ? <Check size={17} /> : oauthFailed ? <AlertTriangle size={17} /> : <Loader2 size={16} className="spin" />}
					</div>
					<div className="cdb-oauth-copy">
						<strong>
							{oauthFinished
								? `${providerLabel} connected`
								: oauthFailed
									? 'Sign-in did not finish'
									: callbackReached
										? 'Authorization received — finishing…'
										: `Signing in to ${providerLabel}`}
						</strong>
						<span>
							{oauthFinished
								? 'CloudDock has the token and is adding the location. You can close this window.'
								: oauthFailed
									? oauth.error || oauth.message || 'Start again from CloudDock.'
									: oauth.message || 'Finish the sign-in below. CloudDock is listening on this PC.'}
						</span>
					</div>
					{oauthFinished ? (
						<button className="cdb-banner-btn" onClick={() => void window.clouddockBrowser.close()}>
							Done
						</button>
					) : oauthFailed ? (
						<button
							className="cdb-banner-btn"
							onClick={() => {
								if (context?.url) navigate(context.url);
							}}
						>
							Try again
						</button>
					) : callbackReached ? (
						<button className="cdb-banner-btn" onClick={() => void finishOAuth()}>
							Finish now
						</button>
					) : (
						<span className="cdb-banner-wait">Waiting for approval</span>
					)}
				</div>
			) : null}

			{error ? (
				<div className="cdb-error">
					<AlertTriangle size={15} />
					<span>{error}</span>
					<button className="cdb-icon" onClick={() => setError('')} title="Dismiss">
						<X size={14} />
					</button>
				</div>
			) : null}

			<div className="cdb-stage">
				<div ref={containerRef} className="cdb-view-host" />

				{showHome ? (
					<div className="cdb-home">
						<div className="cdb-home-inner">
							<div className="cdb-brand">
								<div className="cdb-brand-mark"><Cloud size={22} /></div>
								<div>
									<span className="cdb-eyebrow">CloudDock Browser</span>
									<h1>Sign in to any cloud, safely inside CloudDock.</h1>
									<p>
										This browser keeps its own private profile inside CloudDockData. Cookies stay here,
										sign-ins survive restarts, and nothing opens in your Windows default browser.
									</p>
								</div>
							</div>

							<form
								className="cdb-home-search"
								onSubmit={(event) => {
									event.preventDefault();
									navigate(homeQuery);
								}}
							>
								<Search size={17} />
								<input
									value={homeQuery}
									onChange={(event) => setHomeQuery(event.target.value)}
									placeholder="Search the web or enter any address"
									spellCheck={false}
								/>
								<button className="btn primary small" type="submit">Open</button>
							</form>

							{context?.oauthSessionId ? (
								<div className="cdb-home-oauth">
									<div>
										<strong>Continue the CloudDock sign-in</strong>
										<span>The authorization link is ready. Open it below and approve access.</span>
									</div>
									<button className="btn primary small" onClick={() => navigate(context.url ?? '')}>
										Open sign-in page
									</button>
								</div>
							) : null}

							<div className="cdb-section-title">
								<span>Cloud providers</span>
								<small>Sign in, then return to CloudDock to finish the connection.</small>
							</div>
							<div className="cdb-providers">
								{PROVIDERS.map((provider) => (
									<button
										key={provider.name}
										className="cdb-provider"
										onClick={() => navigate(provider.url)}
										title={provider.url}
									>
										<span className="cdb-provider-mark" style={{ background: provider.color }}>
											{provider.letter}
										</span>
										<span>
											<strong>{provider.name}</strong>
											<small>{new URL(provider.url).hostname.replace(/^www\./, '')}</small>
										</span>
									</button>
								))}
							</div>

							<div className="cdb-home-note">
								<ShieldCheck size={15} />
								<span>
									<strong>Account profiles.</strong> “{context?.profileName ?? 'Default'}” has its own
									persistent cookies. Switch profiles from the toolbar to keep two accounts for the same
									provider apart. <em>Capture</em> saves a local snapshot of the current sign-in.
								</span>
							</div>
						</div>
					</div>
				) : null}
			</div>

			{cookiesOpen ? (
				<aside className="cdb-drawer">
					<div className="cdb-drawer-head">
						<div>
							<strong>Cookies &amp; site data</strong>
							<span>{cookies ? `${cookies.length} cookie${cookies.length === 1 ? '' : 's'}` : 'Reading…'}</span>
						</div>
						<button className="cdb-icon" onClick={() => setCookiesOpen(false)}><X size={16} /></button>
					</div>
					<div className="cdb-drawer-actions">
						<button className="btn ghost small" onClick={() => void openCookies()}>
							<RefreshCw size={13} /> Refresh
						</button>
						<button className="btn primary small" onClick={() => void copyCookieHeader(cookies)} disabled={!cookies?.length}>
							<Copy size={13} /> Copy header
						</button>
						<button className="btn ghost small" onClick={() => void capture()} disabled={saving || !url}>
							<Camera size={13} /> Save session
						</button>
						<button className="btn danger-soft small" onClick={() => void clearBrowser()}>
							<Trash2 size={13} /> Clear data
						</button>
					</div>
					<div className="cdb-cookie-list">
						{cookies === null ? (
							<div className="cdb-empty"><Loader2 size={18} className="spin" /> Reading cookies…</div>
						) : cookies.length === 0 ? (
							<div className="cdb-empty">No cookies for this page yet. Sign in first.</div>
						) : (
							cookies.map((cookie) => (
								<div className="cdb-cookie" key={`${cookie.domain}:${cookie.path}:${cookie.name}`}>
									<div className="cdb-cookie-name">
										<Cookie size={13} />
										<span>{cookie.name}</span>
										<small>{cookie.domain}</small>
									</div>
									<div className="cdb-cookie-foot">
										<div className="cdb-cookie-flags">
											{cookie.httpOnly ? <span>HttpOnly</span> : null}
											{cookie.secure ? <span>Secure</span> : null}
											{cookie.session ? <span>Session</span> : null}
										</div>
										<button
											className="cdb-icon tiny"
											onClick={() => void copyOneCookie(cookie)}
											title={`Copy ${cookie.name}`}
										>
											<Copy size={12} />
										</button>
									</div>
								</div>
							))
						)}
					</div>
					<div className="cdb-drawer-foot">
						<ShieldCheck size={14} />
						<span>Stored only in CloudDockData on this PC.</span>
					</div>
				</aside>
			) : null}

			{sessionsOpen ? (
				<aside className="cdb-drawer">
					<div className="cdb-drawer-head">
						<div>
							<strong>Saved sessions</strong>
							<span>{sessions.length} local snapshot{sessions.length === 1 ? '' : 's'}</span>
						</div>
						<button className="cdb-icon" onClick={() => setSessionsOpen(false)}><X size={16} /></button>
					</div>
					<div className="cdb-drawer-actions">
						<button className="btn ghost small" onClick={() => void openSessions()}>
							<RefreshCw size={13} /> Refresh
						</button>
						<button className="btn primary small" onClick={() => void capture()} disabled={saving || !url}>
							<Camera size={13} /> Capture current page
						</button>
					</div>
					<div className="cdb-session-list">
						{sessions.length === 0 ? (
							<div className="cdb-empty">No saved sessions yet. Sign in and press Capture.</div>
						) : (
							sessions.map((session) => (
								<div className="cdb-session" key={session.id}>
									<div className="cdb-session-mark">{session.host.slice(0, 1).toUpperCase()}</div>
									<div className="cdb-session-copy">
										<strong>{session.host}</strong>
										<span>
											{session.cookies.length} cookie{session.cookies.length === 1 ? '' : 's'} ·{' '}
											{timeAgo(session.capturedAt)}
										</span>
									</div>
									<button className="btn ghost small" onClick={() => navigate(session.url)}>
										Open
									</button>
									<button className="cdb-icon" onClick={() => void deleteSession(session.id)} title="Delete">
										<Trash2 size={14} />
									</button>
								</div>
							))
						)}
					</div>
					<div className="cdb-drawer-foot">
						<ShieldCheck size={14} />
						<span>Snapshots are local JSON files inside CloudDockData.</span>
					</div>
				</aside>
			) : null}

			{profilesOpen ? (
				<aside className="cdb-drawer">
					<div className="cdb-drawer-head">
						<div>
							<strong>Account profiles</strong>
							<span>Separate cookies for each account or provider.</span>
						</div>
						<button className="cdb-icon" onClick={() => setProfilesOpen(false)}><X size={16} /></button>
					</div>
					<div className="cdb-drawer-actions">
						<input
							className="search-input"
							value={newProfile}
							onChange={(event) => setNewProfile(event.target.value)}
							placeholder="New profile, e.g. Drive work"
							disabled={profileBusy}
						/>
						<button
							className="btn primary small"
							onClick={() => void createProfile()}
							disabled={profileBusy || !newProfile.trim()}
						>
							{profileBusy ? <Loader2 size={13} className="spin" /> : <Plus size={13} />} Add
						</button>
					</div>
					<div className="cdb-session-list">
						{profiles.length === 0 ? (
							<div className="cdb-empty"><Loader2 size={18} className="spin" /> Reading profiles…</div>
						) : (
							profiles.map((profile) => (
								<div
									className={`cdb-session ${profile.id === context?.profileId ? 'active' : ''}`}
									key={profile.id}
								>
									<div className="cdb-session-mark">
										{profile.name.slice(0, 1).toUpperCase()}
									</div>
									<div className="cdb-session-copy">
										<strong>{profile.name}</strong>
										<span>
											{profile.id === context?.profileId
												? 'In use'
												: profile.provider
													? profile.provider
													: 'Signed in separately'}
										</span>
									</div>
									<button
										className="btn ghost small"
										onClick={() => void switchProfile(profile.id)}
										disabled={profileBusy || profile.id === context?.profileId}
									>
										{profile.id === context?.profileId ? 'Current' : 'Use'}
									</button>
								</div>
							))
						)}
					</div>
					<div className="cdb-drawer-foot">
						<ShieldCheck size={14} />
						<span>Each profile is its own Chromium partition inside CloudDockData.</span>
					</div>
				</aside>
			) : null}

			{toast ? (
				<div className={`cdb-toast ${toast.type}`}>
					{toast.type === 'success' ? <Check size={15} /> : toast.type === 'error' ? <AlertTriangle size={15} /> : <Globe2 size={15} />}
					<span>{toast.message}</span>
				</div>
			) : null}
		</div>
	);
}

const root = document.getElementById('browser-root');
if (root) createRoot(root).render(<BrowserApp />);
