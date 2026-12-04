import { useEffect, useMemo, useRef, useState } from 'react';
import {
	ArrowLeft,
	Check,
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	Cloud,
	Cookie,
	Copy,
	ExternalLink,
	FolderOpen,
	Globe2,
	HardDrive,
	Info,
	KeyRound,
	Link2,
	Loader2,
	Lock,
	Plus,
	RefreshCw,
	Search,
	Shield,
	Sparkles,
	Usb,
	X
} from 'lucide-react';
import { PROVIDERS } from '@shared/providers';
import { buildBrowserGuide, PROVIDER_LOGIN_URLS } from '@shared/guides';
import type { BrowserGuide } from '@shared/browser';
import type {
	BrowserInfo,
	BrowserProfile,
	OAuthSession,
	ProviderAuthTag,
	ProviderCategory,
	ProviderDef,
	ProviderField,
	ProviderMetadataField,
	Volume
} from '@shared/types';
import { useApp } from '../store';
import { api, errorMessage } from '../lib/api';
import { formatBytes, providerLabel } from '../lib/format';
import { Modal, Spinner, Toggle } from './ui';

type Mode = 'local' | 'cloud';
type Category = 'all' | 'featured' | ProviderCategory;
type AuthFilter = 'all' | ProviderAuthTag;

const CATEGORIES: { id: Category; label: string }[] = [
	{ id: 'all', label: 'All' },
	{ id: 'featured', label: 'Popular' },
	{ id: 'cloud', label: 'Cloud drives' },
	{ id: 'community', label: 'Community' },
	{ id: 'protocol', label: 'Protocols' },
	{ id: 'tools', label: 'Tools' },
	{ id: 'other', label: 'More' }
];

const AUTH_FILTERS: { id: AuthFilter; label: string }[] = [
	{ id: 'all', label: 'Any setup' },
	{ id: 'browser-sign-in', label: 'Browser sign-in' },
	{ id: 'credentials', label: 'Username / password' },
	{ id: 'api-required', label: 'Needs API key' },
	{ id: 'developer-app', label: 'Developer app' },
	{ id: 'cookie', label: 'Cookie' },
	{ id: 'custom-config', label: 'Custom config' },
	{ id: 'local-network', label: 'Local network' },
	{ id: 'self-hosted', label: 'Self-hosted' }
];

const AUTH_TAG_LABEL: Record<ProviderAuthTag, string> = {
	'browser-sign-in': 'Browser sign-in',
	credentials: 'Credentials',
	'api-key': 'API key',
	'api-required': 'API required',
	cookie: 'Cookie',
	'custom-config': 'Custom config',
	'developer-app': 'Developer app',
	'public-link': 'Public link',
	'local-network': 'Local network',
	'self-hosted': 'Self-hosted'
};

const CATEGORY_LABELS: Record<ProviderCategory, string> = {
	cloud: 'Cloud drive',
	community: 'Community backend',
	protocol: 'Protocol / object storage',
	tools: 'rclone tool',
	other: 'Provider'
};

/** Sign-in pages for providers that authenticate with a browser cookie. */

const INTERVALS = [
	{ value: -1, label: 'Use global default' },
	{ value: 0, label: 'Manual only' },
	{ value: 60, label: 'Every hour' },
	{ value: 360, label: 'Every 6 hours' },
	{ value: 1440, label: 'Once a day' },
	{ value: 10080, label: 'Once a week' }
];

function tagsOf(provider: ProviderDef): ProviderAuthTag[] {
	if (provider.authTags?.length) return provider.authTags;
	const tags: ProviderAuthTag[] = [];
	if (provider.auth === 'oauth') tags.push('browser-sign-in');
	else if (provider.auth === 'config') tags.push('custom-config');
	else tags.push('credentials');
	if (provider.needsCookie) tags.push('cookie');
	return tags;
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

export function AddSourceModal() {
	const open = useApp((state) => state.addSourceOpen);
	const setOpen = useApp((state) => state.setAddSourceOpen);
	const pushToast = useApp((state) => state.pushToast);
	const loadSources = useApp((state) => state.loadSources);
	const loadStats = useApp((state) => state.loadStats);
	const settings = useApp((state) => state.settings);
	const saveSettings = useApp((state) => state.saveSettings);

	const [mode, setMode] = useState<Mode>('local');
	const [volumes, setVolumes] = useState<Volume[]>([]);
	const [folder, setFolder] = useState('');
	const [name, setName] = useState('');
	const [provider, setProvider] = useState<ProviderDef | null>(null);
	const [values, setValues] = useState<Record<string, string>>({});
	const [metadata, setMetadata] = useState<Record<string, string>>({});
	const [remotePath, setRemotePath] = useState('');
	const [query, setQuery] = useState('');
	const [category, setCategory] = useState<Category>('featured');
	const [authFilter, setAuthFilter] = useState<AuthFilter>('all');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [session, setSession] = useState<OAuthSession | null>(null);
	const [manualValue, setManualValue] = useState('');
	const [manualBusy, setManualBusy] = useState(false);
	const [cookieBusy, setCookieBusy] = useState(false);
	const [autoIndex, setAutoIndex] = useState(true);
	const [watchChanges, setWatchChanges] = useState(true);
	const [indexInterval, setIndexInterval] = useState(-1);
	const [browsers, setBrowsers] = useState<BrowserInfo[]>([]);
	const [browserScanning, setBrowserScanning] = useState(false);
	const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
	const [browserPath, setBrowserPath] = useState('');
	const [guideOpen, setGuideOpen] = useState(true);
	const [externalGuide, setExternalGuide] = useState<BrowserGuide | null>(null);
	const handled = useRef<string | null>(null);
	const opened = useRef<string | null>(null);
	const pendingAdd = useRef<{ autoIndex: boolean; watchChanges: boolean; indexInterval: number; metadata: Record<string, string> }>({
		autoIndex: true,
		watchChanges: true,
		indexInterval: -1,
		metadata: {}
	});

	/** Opens a sign-in link in whichever browser the user chose on the card. */
	const openSignInWindow = (id: string, providerId?: string) => {
		const current = useApp.getState().settings;
		const mode = current?.oauthBrowserMode ?? 'builtin';
		const path =
			current?.oauthBrowser ||
			browsers.find((browser) => /chrome|edge/i.test(browser.name))?.path ||
			'';
		if (mode === 'external' && path) {
			void api.oauth
				.open(id, path)
				.then(() => {
					setExternalGuide(buildBrowserGuide({ providerId, mode: 'external' }) ?? null);
				})
				.catch((err) => setError(errorMessage(err)));
		} else {
			setExternalGuide(null);
			void api.oauth.openBuiltin(id).catch((err) => setError(errorMessage(err)));
		}
	};

	/**
	 * Re-reads the installed browsers. `force` bypasses the main-process cache,
	 * which is what the Rescan button uses after installing a browser.
	 */
	const refreshBrowsers = async (force: boolean) => {
		setBrowserScanning(true);
		try {
			const list = await api.app.browsers(force);
			setBrowsers(list);
			const saved = useApp.getState().settings?.oauthBrowser ?? '';
			// Keep a portable/custom executable the user picked by hand; the scan
			// only reports installed products and cannot rediscover it.
			const preferred =
				saved ||
				list.find((browser) => /chrome|edge/i.test(browser.name))?.path ||
				list[0]?.path ||
				'';
			setBrowserPath(preferred);
			if (!saved && preferred) void saveSettings({ oauthBrowser: preferred });
		} catch {
			setBrowsers([]);
		} finally {
			setBrowserScanning(false);
		}
	};

	const pickExternalBrowser = async () => {
		try {
			const file = await api.app.pickBrowser();
			if (!file) return;
			setBrowserPath(file);
			await saveSettings({ oauthBrowser: file, oauthBrowserMode: 'external' });
			await refreshBrowsers(false);
		} catch (err) {
			setError(errorMessage(err));
		}
	};

	const signInMode: 'builtin' | 'external' =
		(settings?.oauthBrowserMode ?? 'builtin') === 'external' ? 'external' : 'builtin';
	const externalBrowser = browsers.find((browser) => browser.path === browserPath) ?? null;

	const chooseBuiltinBrowser = () => {
		setExternalGuide(null);
		void saveSettings({ oauthBrowserMode: 'builtin' });
	};

	const chooseExternalBrowser = (browser: BrowserInfo) => {
		setBrowserPath(browser.path);
		setExternalGuide(null);
		void saveSettings({ oauthBrowserMode: 'external', oauthBrowser: browser.path });
	};

	useEffect(() => {
		/**
		 * The guided tour drives the real Add Source dialog through a small
		 * custom event instead of fake screenshots. Nothing here starts a
		 * sign-in or connects a provider.
		 */
		const handler = (event: Event) => {
			const detail = (
				event as CustomEvent<{ mode?: Mode; providerId?: string | null }>
			).detail;
			if (!detail) return;
			if (detail.mode) setMode(detail.mode);
			if (detail.mode === 'cloud') {
				setCategory('all');
				setQuery('');
				setAuthFilter('all');
			}
			if (detail.providerId !== undefined) {
				if (detail.providerId) {
					const def = PROVIDERS.find((item) => item.id === detail.providerId) ?? null;
					if (def) {
						setMode('cloud');
						setProvider(def);
					}
				} else {
					setProvider(null);
				}
			}
		};
		window.addEventListener('clouddock:tour-setup', handler);
		return () => window.removeEventListener('clouddock:tour-setup', handler);
	}, []);

	useEffect(() => {
		if (!open) return;
		setError('');
		setBusy(false);
		setAutoIndex(true);
		setWatchChanges(true);
		setIndexInterval(0);
		setExternalGuide(null);
		api.mounts
			.volumes()
			.then(setVolumes)
			.catch(() => setVolumes([]));
		void refreshBrowsers(false);
		api.app
			.browserProfiles()
			.then(setProfiles)
			.catch(() => setProfiles([]));
	}, [open]);

	useEffect(() => {
		const off = api.events.onOAuth((next) => {
			setSession((current) => (current && current.id === next.id ? next : current));
			// The chosen sign-in window opens as soon as the local listener has a
			// link. Built-in stays the default; Settings can switch to Chrome/Edge.
			if (next.status === 'waiting' && next.url && opened.current !== next.id) {
				opened.current = next.id;
				openSignInWindow(next.id, next.provider);
			}
			if (next.status === 'success' && next.source) {
				if (handled.current === next.id) return;
				handled.current = next.id;
				const pending = pendingAdd.current;
				void api.sources
					.update(next.source.id, {
						indexEnabled: pending.autoIndex,
						indexInterval: pending.indexInterval,
						watchChanges: pending.watchChanges,
						metadata: pending.metadata
					})
					.catch(() => undefined)
					.finally(() => {
						pushToast('success', `${next.source!.name} connected`);
						void loadSources();
						setTimeout(() => void loadStats(), 800);
						setOpen(false);
						const source = next.source!;
						setTimeout(() => {
							resetForm();
							useApp.getState().openSource(source.id);
						}, 260);
					});
			}
			if (next.status === 'error') {
				setBusy(false);
				setError(next.error || next.message || 'Sign-in failed.');
			}
			if (next.status === 'cancelled') {
				setBusy(false);
			}
		});
		return off;
	}, [loadSources, loadStats, pushToast, setOpen]);

	useEffect(() => {
		if (!provider) return;
		const defaults: Record<string, string> = {};
		for (const field of [...provider.fields, ...(provider.advancedFields ?? [])]) {
			if (field.defaultValue) defaults[field.key] = field.defaultValue;
		}
		// Zoho refuses to create a remote without a region even though rclone
		// does not mark the option as required. Preselect the global service.
		if (provider.id === 'zoho' && !defaults.region) defaults.region = 'com';
		const initialMeta: Record<string, string> = {};
		for (const field of provider.metadataFields ?? []) {
			if (field.defaultValue) initialMeta[field.key] = field.defaultValue;
		}
		setValues(defaults);
		setMetadata(initialMeta);
		setName(provider.name === 'Custom rclone backend' ? '' : `CloudDock · ${provider.name}`);
		setRemotePath('');
		setError('');
		setSession(null);
		setManualValue('');
		setGuideOpen(true);
		setExternalGuide(null);
		handled.current = null;
		opened.current = null;
	}, [provider?.id]);

	const drives = useMemo(
		() => volumes.filter((volume) => volume.driveType !== 4 && volume.driveType !== 5),
		[volumes]
	);

	const filteredProviders = useMemo(() => {
		const needle = query.trim().toLowerCase();
		return PROVIDERS.filter((item) => {
			if (category === 'featured' && !item.featured) return false;
			if (category !== 'all' && category !== 'featured' && item.category !== category) return false;
			if (authFilter !== 'all' && !tagsOf(item).includes(authFilter)) return false;
			if (!needle) return true;
			return (
				item.name.toLowerCase().includes(needle) ||
				item.id.toLowerCase().includes(needle) ||
				item.blurb.toLowerCase().includes(needle) ||
				item.short.toLowerCase().includes(needle) ||
				tagsOf(item).some((tag) => AUTH_TAG_LABEL[tag].toLowerCase().includes(needle))
			);
		});
	}, [query, category, authFilter]);

	function resetForm() {
		setMode('local');
		setFolder('');
		setName('');
		setProvider(null);
		setValues({});
		setMetadata({});
		setRemotePath('');
		setError('');
		setBusy(false);
		setSession(null);
		setManualValue('');
		setManualBusy(false);
		setQuery('');
		setCategory('featured');
		setAuthFilter('all');
		setGuideOpen(true);
		setExternalGuide(null);
		handled.current = null;
		opened.current = null;
	}

	const cancelSession = () => {
		if (session && (session.status === 'starting' || session.status === 'waiting')) {
			void api.oauth.cancel(session.id).catch(() => undefined);
		}
	};

	const close = () => {
		if (busy && !session) return;
		cancelSession();
		setExternalGuide(null);
		setOpen(false);
		setTimeout(resetForm, 200);
	};

	const leaveProvider = () => {
		if (session && (session.status === 'starting' || session.status === 'waiting')) {
			cancelSession();
		}
		setProvider(null);
		setSession(null);
		setError('');
		setExternalGuide(null);
	};

	const pickFolder = async () => {
		try {
			const chosen = await api.settings.pickFolder();
			if (!chosen) return;
			setFolder(chosen);
			if (!name) {
				const parts = chosen.split(/[\\/]/).filter(Boolean);
				setName(parts[parts.length - 1] || chosen);
			}
		} catch (err) {
			setError(errorMessage(err));
		}
	};

	const addLocal = async () => {
		if (!folder) {
			setError('Choose a folder or drive first.');
			return;
		}
		setBusy(true);
		setError('');
		try {
			const source = await api.sources.addLocal({
				name: name.trim() || undefined,
				path: folder,
				autoIndex,
				indexInterval,
				watchChanges
			});
			pushToast('success', `${source.name} added`);
			await loadSources();
			setTimeout(() => void loadStats(), 800);
			setOpen(false);
			setTimeout(resetForm, 200);
			useApp.getState().openSource(source.id);
		} catch (err) {
			setError(errorMessage(err));
		} finally {
			setBusy(false);
		}
	};

	const validate = (): string | null => {
		if (!provider) return 'Choose a provider first.';
		if (!name.trim()) return 'Give this source a name.';
		const fields = [...provider.fields, ...(provider.advancedFields ?? [])];
		for (const field of fields) {
			if (field.required && !values[field.key]?.trim()) return `${field.label} is required.`;
		}
		for (const field of provider.metadataFields ?? []) {
			if (field.required && !metadata[field.key]?.trim()) return `${field.label} is required by ${provider.name}.`;
		}
		return null;
	};

	const connect = async () => {
		if (!provider) return;
		const problem = validate();
		if (problem) {
			setError(problem);
			return;
		}
		pendingAdd.current = { autoIndex, watchChanges, indexInterval, metadata };
		setBusy(true);
		setError('');
		try {
			if (provider.auth === 'oauth') {
				const started = await api.oauth.start({
					provider: provider.id,
					name: name.trim(),
					config: values,
					path: remotePath
				});
				setSession(started);
				setBusy(false);
				if (started.status === 'waiting' && started.url && opened.current !== started.id) {
					opened.current = started.id;
					openSignInWindow(started.id, started.provider);
				}
				if (started.status === 'error') {
					setError(started.error || started.message || 'Could not start sign-in.');
				}
			} else {
				const source = await api.sources.addCloud({
					provider: provider.id,
					name: name.trim(),
					config: values,
					path: remotePath,
					metadata,
					autoIndex,
					indexInterval,
					watchChanges
				});
				pushToast('success', `${source.name} connected`);
				await loadSources();
				setTimeout(() => void loadStats(), 800);
				setOpen(false);
				setTimeout(resetForm, 200);
				useApp.getState().openSource(source.id);
			}
		} catch (err) {
			setError(errorMessage(err));
		} finally {
			setBusy(false);
		}
	};

	const deliverManual = async () => {
		if (!session) return;
		if (!manualValue.trim()) {
			setError('Paste the full redirect URL or the verification code.');
			return;
		}
		setManualBusy(true);
		setError('');
		try {
			const next = await api.oauth.manual(session.id, manualValue.trim());
			setSession(next);
			setManualValue('');
		} catch (err) {
			setError(errorMessage(err));
		} finally {
			setManualBusy(false);
		}
	};

	const importBrowserCookies = async () => {
		if (!provider) return;
		const loginUrl = PROVIDER_LOGIN_URLS[provider.id];
		if (!loginUrl) return;
		setCookieBusy(true);
		setError('');
		try {
			const cookies = await api.app.browserCookies(loginUrl);
			if (!cookies.length) {
				setError(
					`No ${provider.name} cookies found yet. Sign in with the CloudDock browser first, then try again.`
				);
				return;
			}
			const header = cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');
			if (provider.id === 'terabox' && !/(?:^|;\s*)ndus=/.test(header)) {
				setError(
					'Terabox sign-in is incomplete: the ndus cookie is missing. Open the CloudDock browser, finish the Terabox login (including any verification), and import again.'
				);
				return;
			}
			setValues((current) => ({ ...current, cookie: header }));
			pushToast(
				'success',
				`Imported ${cookies.length} cookie${cookies.length === 1 ? '' : 's'} from the CloudDock browser`
			);
		} catch (err) {
			setError(errorMessage(err));
		} finally {
			setCookieBusy(false);
		}
	};

	/** Opens the cookie provider's sign-in page in the chosen browser. */
	const openCookieSignIn = (def: ProviderDef) => {
		const url = PROVIDER_LOGIN_URLS[def.id] ?? def.setupUrl;
		if (!url) {
			setError('This provider does not publish a browser sign-in page.');
			return;
		}
		setError('');
		if (signInMode === 'external') {
			if (!browserPath) {
				setError('Choose an installed browser first, or switch to the CloudDock browser.');
				return;
			}
			void api.app
				.openInBrowser(url, browserPath)
				.then(() =>
					setExternalGuide(
						buildBrowserGuide({
							providerId: def.id,
							providerName: def.name,
							mode: 'external',
							url
						}) ?? null
					)
				)
				.catch((err) => setError(errorMessage(err)));
			return;
		}
		setExternalGuide(null);
		void api.app
			.openBrowser(url, undefined, def.name, settings?.browserProfile, def.id)
			.catch((err) => setError(errorMessage(err)));
	};

	const cancelOAuth = async () => {		if (!session) return;
		try {
			await api.oauth.cancel(session.id);
		} catch {
			/* session may already be settled */
		}
		setSession(null);
		setManualValue('');
		setError('');
		setBusy(false);
	};

	const copyDocs = async (url: string) => {
		await copyText(url);
		pushToast('success', 'Provider documentation link copied');
	};

	const oauthActive = Boolean(
		session && (session.status === 'starting' || session.status === 'waiting')
	);
	const megaBlocked =
		Boolean(error) && (provider?.id === 'mega' || /user blocked|eblocked|\(-16\)/i.test(error));

	const title = provider
		? `Connect ${provider.name}`
		: mode === 'local'
			? 'Add a location'
			: 'Connect a cloud provider';

	const subtitle = provider
		? provider.blurb
		: mode === 'local'
			? 'Folders, whole disks and removable drives. CloudDock indexes them in place.'
			: `${PROVIDERS.length} providers through one auditable engine. Browser sign-in uses CloudDock's own Chromium window.`;

	/**
	 * Explicit sign-in browser chooser. It lists only browsers the main process
	 * detected as installed, plus the built-in Chromium option and a manually
	 * picked portable executable.
	 */
	const renderBrowserChooser = (def: ProviderDef) => (
		<div className="signin-browser" data-tour="browser-chooser">
			<div className="signin-browser-head">
				<div>
					<strong>Choose a browser for sign-in</strong>
					<span>
						Only browsers installed on this PC are listed. CloudDock never falls back to the
						Windows default.
					</span>
				</div>
				<div className="browser-scan-row">
					<span
						className={`browser-scan-count ${
							browsers.length === 0 && !browserScanning ? 'empty' : ''
						}`}
					>
						{browserScanning ? (
							<>
								<Spinner size={12} /> Scanning installed browsers…
							</>
						) : browsers.length ? (
							<>
								<Check size={12} /> {browsers.length} installed browser
								{browsers.length === 1 ? '' : 's'} detected
							</>
						) : (
							<>
								<Info size={12} /> No installed browsers detected
							</>
						)}
					</span>
					<button
						type="button"
						className="btn ghost small"
						onClick={() => void refreshBrowsers(true)}
						disabled={browserScanning}
						title="Scan install folders, registry App Paths and PATH again"
					>
						<RefreshCw size={13} className={browserScanning ? 'spin' : ''} /> Rescan
					</button>
					<button
						type="button"
						className="btn ghost small"
						onClick={() => void pickExternalBrowser()}
						title="Use a portable or custom browser executable"
					>
						<FolderOpen size={13} /> Choose .exe
					</button>
				</div>
			</div>

			<div className="signin-browser-grid">
				<button
					type="button"
					className={`signin-browser-tile ${signInMode === 'builtin' ? 'active' : ''}`}
					onClick={chooseBuiltinBrowser}
					data-browser="builtin"
				>
					<span className="signin-browser-mark builtin">
						<Cloud size={16} />
					</span>
					<span className="signin-browser-copy">
						<strong>CloudDock Browser</strong>
						<small>Built-in Chromium · private cookies, no default browser</small>
					</span>
					{signInMode === 'builtin' ? <Check size={14} /> : null}
				</button>
				{browsers.map((browser) => {
					const active = signInMode === 'external' && browser.path === browserPath;
					return (
						<button
							key={browser.path}
							type="button"
							className={`signin-browser-tile ${active ? 'active' : ''}`}
							onClick={() => chooseExternalBrowser(browser)}
							data-browser={browser.name}
						>
							<span className="signin-browser-mark">
								<Globe2 size={16} />
							</span>
							<span className="signin-browser-copy">
								<strong>{browser.name}</strong>
								<small>
									{browser.portable ? 'Portable install' : 'Installed'} · {browser.path}
								</small>
							</span>
							{active ? <Check size={14} /> : null}
						</button>
					);
				})}
				{signInMode === 'external' &&
				browserPath &&
				!browsers.some((browser) => browser.path === browserPath) ? (
					<button
						type="button"
						className="signin-browser-tile active"
						onClick={() => void pickExternalBrowser()}
						data-browser="custom"
					>
						<span className="signin-browser-mark">
							<FolderOpen size={16} />
						</span>
						<span className="signin-browser-copy">
							<strong>Custom browser executable</strong>
							<small>{browserPath}</small>
						</span>
						<Check size={14} />
					</button>
				) : null}
			</div>

			{!browserScanning && browsers.length === 0 ? (
				<p className="signin-browser-empty">
					<Info size={14} /> No installed browser found. Install one and press Rescan, choose a
					portable .exe, or use CloudDock’s built-in browser — it always works.
				</p>
			) : null}

			<div className="signin-browser-foot">
				{signInMode === 'builtin' ? (
					<label className="mini-field">
						<span>Browser profile</span>
						<select
							value={settings?.browserProfile ?? 'default'}
							onChange={(event) => void saveSettings({ browserProfile: event.target.value })}
						>
							{profiles.map((profile) => (
								<option key={profile.id} value={profile.id}>
									{profile.name}
								</option>
							))}
						</select>
					</label>
				) : (
					<span className={`signin-browser-selected ${browserPath ? '' : 'empty'}`}>
						{browserPath ? <Check size={13} /> : <Info size={13} />}
						{browserPath
							? `${externalBrowser?.name ?? browserPath.split(/[\\/]/).pop() ?? 'Browser'} opens the sign-in page. Cookies stay in that browser.`
							: 'No external browser selected yet.'}
					</span>
				)}
			</div>
			{def.id === 'drive' && signInMode === 'builtin' ? (
				<p className="signin-browser-warn">
					<Info size={13} /> Google often rejects the built-in browser. If you see “This browser or
					app may not be secure”, pick Chrome or Edge above — the token is captured the same way.
				</p>
			) : null}
		</div>
	);

	return (
		<>
			<Modal
			open={open}
			onClose={close}
			title={title}
			subtitle={subtitle}
			width={900}
			footer={
				provider ? (
					<>
						<button className="btn ghost" onClick={leaveProvider} disabled={busy || oauthActive}>
							<ArrowLeft size={15} /> Back
						</button>
						<div className="modal-foot-spacer" />
						{oauthActive ? (
							<>
								<span className="oauth-foot-status">
									<Loader2 size={14} className="spin" /> Waiting for authorization…
								</span>
								<button className="btn danger-soft" onClick={cancelOAuth}>
									<X size={15} /> Cancel sign-in
								</button>
							</>
						) : (
							<>
								<button className="btn ghost" onClick={close} disabled={busy}>
									Cancel
								</button>
								<button className="btn primary" onClick={connect} disabled={busy}>
									{busy ? (
										<Spinner />
									) : provider.auth === 'oauth' ? (
										<ExternalLink size={15} />
									) : (
										<Link2 size={15} />
									)}
									{busy
										? provider.auth === 'oauth'
											? 'Starting authorization…'
											: 'Connecting…'
										: provider.auth === 'oauth'
											? 'Start browser sign-in'
											: 'Connect source'}
								</button>
							</>
						)}
					</>
				) : mode === 'local' ? (
					<>
						<div className="modal-foot-spacer" />
						<button className="btn ghost" onClick={close} disabled={busy}>
							Cancel
						</button>
						<button className="btn primary" onClick={addLocal} disabled={busy || !folder}>
							{busy ? <Spinner /> : <Plus size={15} />} Add &amp; index
						</button>
					</>
				) : (
					<>
						<div className="modal-foot-spacer" />
						<button className="btn ghost" onClick={close}>
							Cancel
						</button>
					</>
				)
			}
		>
			{provider ? (
				<div className="provider-setup" data-tour="provider-setup">
					<div className="provider-setup-head">
						<span
							className="provider-logo large"
							style={{ background: `${provider.color}1f`, color: provider.color, borderColor: `${provider.color}44` }}
						>
							{provider.short}
						</span>
						<div className="provider-setup-title">
							<strong>{provider.name}</strong>
							<span>
								{CATEGORY_LABELS[provider.category]}
								{provider.community ? ' · rclone-extra' : ''}
							</span>
						</div>
						<span className={`badge ${provider.auth === 'oauth' ? 'cloud' : 'local'}`}>
							{provider.auth === 'oauth' ? <ExternalLink size={10} /> : <KeyRound size={10} />}
							{provider.auth === 'oauth' ? 'Browser sign-in' : provider.auth === 'config' ? 'Config block' : 'Credentials'}
						</span>
						{provider.docs ? (
							<span className="provider-docs-actions">
								<button
									className="link-btn"
									onClick={() => api.app.openExternal(provider.docs!)}
									title="Open documentation"
								>
									Docs <ExternalLink size={12} />
								</button>
								<button
									className="icon-btn tiny"
									onClick={() => void copyDocs(provider.docs!)}
									title="Copy documentation link"
								>
									<Copy size={12} />
								</button>
							</span>
						) : null}
					</div>

					<div className="provider-setup-grid">
						<div className="provider-fields">
							{provider.auth === 'oauth' ? (
								<>
									<div className="oauth-note">
										<Shield size={17} />
										<div>
											<strong>Browser sign-in</strong>
											<span>
												CloudDock starts a local rclone listener, then opens the browser you
												choose. The token is captured on this PC; you can also paste the redirect
												below.
											</span>
										</div>
									</div>
									{renderBrowserChooser(provider)}
								</>
							) : provider.needsCookie ? (
								<>
									<div className="oauth-note cookie">
										<Lock size={17} />
										<div>
											<strong>Cookie sign-in</strong>
											<span>
												{provider.name} does not offer an OAuth app for rclone. Pick where to
												sign in. CloudDock imports the session from its own browser; from Chrome
												or Edge you paste the cookie by hand. It stays in your local rclone
												config.
											</span>
										</div>
									</div>
									{renderBrowserChooser(provider)}
									<div className="cookie-signin-actions">
										<button
											className="btn primary small"
											onClick={() => openCookieSignIn(provider)}
											disabled={signInMode === 'external' && !browserPath}
										>
											{signInMode === 'external' ? (
												<ExternalLink size={14} />
											) : (
												<Globe2 size={14} />
											)}
											{signInMode === 'external'
												? `Open sign-in in ${
														externalBrowser?.name ??
														browserPath.split(/[\\/]/).pop() ??
														'the chosen browser'
													}`
												: `Open ${provider.name} sign-in in CloudDock Browser`}
										</button>
										<button
											className="btn ghost small"
											onClick={() => void importBrowserCookies()}
											disabled={cookieBusy}
										>
											{cookieBusy ? <Spinner size={13} /> : <Cookie size={13} />} Use browser
											cookies
										</button>
										{signInMode === 'external' ? (
											<span className="cookie-signin-hint">
												<Info size={13} /> External browsers cannot be read automatically.
												Paste the <code>ndus</code> value into Cookie below, or switch to the
												CloudDock browser.
											</span>
										) : null}
									</div>
								</>
							) : provider.auth === 'config' ? (
								<div className="oauth-note">
									<Info size={17} />
									<div>
										<strong>Raw rclone block</strong>
										<span>Paste a complete backend block. CloudDock rewrites the section name and keeps everything else.</span>
									</div>
								</div>
							) : null}
							{provider.id === 'drive' && !values.client_id?.trim() ? (
								<div className="oauth-note warning">
									<Info size={17} />
									<div>
										<strong>Google Drive needs your own OAuth client in 2026</strong>
										<span>
											rclone’s shared Google client ID is being retired during 2026. If sign-in fails with
											“invalid_client” or access is denied, create a Google OAuth client (Desktop app) and paste its
											client ID and secret below. The Docs link opens rclone’s guide.
										</span>
									</div>
								</div>
							) : null}

							<label className="field">
								<span>Source name</span>
								<input
									autoFocus
									value={name}
									onChange={(event) => setName(event.target.value)}
									placeholder={provider.name}
									disabled={Boolean(session)}
								/>
								<small>Shown everywhere in CloudDock. You can rename it any time from Locations.</small>
							</label>

							{session ? null : (
								<>
									{provider.fields.map((field) => (
										<ProviderInput
											key={field.key}
											field={field}
											value={values[field.key] ?? ''}
											onChange={(value) => setValues((current) => ({ ...current, [field.key]: value }))}
										/>
									))}

									{provider.advancedFields && provider.advancedFields.length > 0 ? (
										<details className="advanced-fields">
											<summary>
												Advanced options <span>{provider.advancedFields.length}</span>
											</summary>
											<div className="advanced-body">
												{provider.advancedFields.map((field) => (
													<ProviderInput
														key={field.key}
														field={field}
														value={values[field.key] ?? ''}
														onChange={(value) => setValues((current) => ({ ...current, [field.key]: value }))}
													/>
												))}
											</div>
										</details>
									) : null}

									<label className="field">
										<span>Start folder (optional)</span>
										<input
											value={remotePath}
											onChange={(event) => setRemotePath(event.target.value)}
											placeholder="e.g. Photos/2026 — leave blank for the whole drive"
											spellCheck={false}
										/>
										<small>Only this folder and its children become the location.</small>
									</label>
								</>
							)}

							{session ? (
								<OAuthPanel
									session={session}
									browsers={browsers}
									browserPath={browserPath}
									onBrowserPath={(value) => {
										setBrowserPath(value);
										void saveSettings({
											oauthBrowser: value,
											oauthBrowserMode: 'external'
										});
									}}
									onPickBrowser={() => void pickExternalBrowser()}
									manualValue={manualValue}
									setManualValue={setManualValue}
									manualBusy={manualBusy}
									onCopy={() => void copyText(session.url ?? '').then(() => pushToast('success', 'Authorization link copied'))}
									onOpen={() => {
										if (!browserPath) {
											setError('Choose a browser executable first. CloudDock never opens the Windows default.');
											return;
										}
										void api.oauth
											.open(session.id, browserPath)
											.then(() =>
												setExternalGuide(
													buildBrowserGuide({
														providerId: provider.id,
														providerName: provider.name,
														mode: 'external'
													}) ?? null
												)
											)
											.catch((err) => setError(errorMessage(err)));
									}}
									onManual={deliverManual}
									onBuiltin={() => {
										setExternalGuide(null);
										void saveSettings({ oauthBrowserMode: 'builtin' });
										void api.oauth
											.openBuiltin(session.id)
											.catch((err) => setError(errorMessage(err)));
									}}
									onCancel={cancelOAuth}
								/>
							) : null}

							{provider.metadataFields && provider.metadataFields.length > 0 ? (
								<div className="metadata-block">
									<div className="metadata-head">
										<Sparkles size={15} />
										<div>
											<strong>{provider.name} metadata</strong>
											<span>
												Required entries are sent with every upload so the provider accepts and organises the item.
											</span>
										</div>
									</div>
									<div className="metadata-grid">
										{provider.metadataFields.map((field) => (
											<MetadataInput
												key={field.key}
												field={field}
												value={metadata[field.key] ?? ''}
												onChange={(value) => setMetadata((current) => ({ ...current, [field.key]: value }))}
											/>
										))}
									</div>
								</div>
							) : null}

							<div className="index-options">
								<div className="index-options-head">
									<strong>Indexing</strong>
									<span>CloudDock scans names, sizes and dates only.</span>
								</div>
								<label className="check-row">
									<Toggle
										checked={autoIndex}
										onChange={(value) => {
											setAutoIndex(value);
											if (value && indexInterval === 0) setIndexInterval(60);
										}}
									/>
									<span>Index this location automatically</span>
								</label>
								{autoIndex ? (
									<>
										<label className="field compact">
											<span>Scan interval</span>
											<select
												value={indexInterval}
												onChange={(event) => setIndexInterval(Number(event.target.value))}
											>
												{INTERVALS.map((item) => (
													<option key={item.value} value={item.value}>
														{item.label}
													</option>
												))}
											</select>
										</label>
										<label className="check-row">
											<input
												type="checkbox"
												checked={watchChanges}
												onChange={(event) => setWatchChanges(event.target.checked)}
											/>
											<span>Re-index when files change (local folders and cloud listings)</span>
										</label>
									</>
								) : null}
							</div>
						</div>

						<aside className="provider-guide" data-tour="provider-guide">
							<button className="guide-toggle" onClick={() => setGuideOpen((value) => !value)}>
								<h4>How to connect</h4>
								<ChevronDown size={14} className={guideOpen ? 'open' : ''} />
							</button>

							{provider.requirements?.length ? (
								<div className="guide-requirements">
									<strong>Before you start</strong>
									<ul>
										{provider.requirements.map((item) => (
											<li key={item}>{item}</li>
										))}
									</ul>
								</div>
							) : null}

							{guideOpen ? (
								<>
									{provider.setupMethods?.length ? (
										<div className="setup-methods">
											{provider.setupMethods.map((method, index) => (
												<details key={`${method.title}-${index}`} open={index === 0}>
													<summary>
														<span className="method-title">
															{method.title}
															{method.recommended ? <span className="recommended-pill">Recommended</span> : null}
														</span>
														<span className="method-tag">{AUTH_TAG_LABEL[method.tag]}</span>
													</summary>
													{method.summary ? <p className="method-summary">{method.summary}</p> : null}
													<ol className="guide-steps">
														{method.steps.map((step, stepIndex) => (
															<li key={`${stepIndex}-${step}`}>
																<span>{stepIndex + 1}</span>
																<p>{step}</p>
															</li>
														))}
													</ol>
													{method.note ? <p className="method-note">{method.note}</p> : null}
													{method.url ? (
														<span className="method-actions">
															<button className="link-btn" onClick={() => api.app.openExternal(method.url!)}>
																Open guide <ExternalLink size={11} />
															</button>
															<button className="link-btn" onClick={() => void copyDocs(method.url!)}>
																Copy link <Copy size={11} />
															</button>
														</span>
													) : null}
												</details>
											))}
										</div>
									) : provider.guide?.length ? (
										<ol className="guide-steps">
											{provider.guide.map((step, index) => (
												<li key={step}>
													<span>{index + 1}</span>
													<p>{step}</p>
												</li>
											))}
										</ol>
									) : (
										<p className="muted">
											Fill in the credentials from your provider. rclone's documentation lists every option for this
											backend.
										</p>
									)}
								</>
							) : null}

							{provider.setupUrl ? (
								<button className="btn ghost small" onClick={() => api.app.openExternal(provider.setupUrl!)}>
									<ExternalLink size={13} /> Open provider setup
								</button>
							) : null}

							{provider.limitations?.length ? (
								<div className="provider-limits">
									<strong>Known limitations</strong>
									<ul>
										{provider.limitations.map((item) => (
											<li key={item}>{item}</li>
										))}
									</ul>
									{provider.supportsResume ? (
										<span className="resume-note">Resume is supported{provider.resumeNote ? ` · ${provider.resumeNote}` : ''}.</span>
									) : (
										<span className="resume-note warn">
											Resume is limited{provider.resumeNote ? ` · ${provider.resumeNote}` : ' — interrupted transfers restart.'}
										</span>
									)}
								</div>
							) : null}

							<div className="provider-guide-note">
								<Shield size={13} />
								<span>Credentials are stored only in your local rclone.conf.</span>
							</div>
						</aside>
					</div>
				</div>
			) : (
				<>
					<div className="source-mode-tabs" data-tour="source-tabs">
						<button
							className={mode === 'local' ? 'active' : ''}
							onClick={() => setMode('local')}
							data-tour="local-tab"
						>
							<HardDrive size={16} /> Local folder or disk
						</button>
						<button
							className={mode === 'cloud' ? 'active' : ''}
							onClick={() => setMode('cloud')}
							data-tour="cloud-tab"
						>
							<Cloud size={16} /> Cloud provider
						</button>
					</div>

					{mode === 'local' ? (
						<div className="local-add">
							<div className="drive-strip" data-tour="drive-grid">
								{drives.length === 0 ? (
									<div className="mini-empty">Reading drives…</div>
								) : (
									drives.map((volume) => (
										<button
											key={volume.letter}
											className={`drive-tile ${folder === `${volume.letter}\\` ? 'active' : ''}`}
											onClick={() => {
												setFolder(`${volume.letter}\\`);
												setName(volume.label || `Drive ${volume.letter}`);
											}}
										>
											<span className="drive-tile-icon">
												{volume.driveType === 2 ? <Usb size={17} /> : <HardDrive size={17} />}
											</span>
											<span className="drive-tile-copy">
												<strong>{volume.letter}</strong>
												<small>{volume.label}</small>
											</span>
											{volume.size > 0 ? <span className="drive-tile-size">{formatBytes(volume.free)} free</span> : null}
										</button>
									))
								)}
							</div>

							<label className="field">
								<span>Folder path</span>
								<div className="input-with-button">
									<input
										value={folder}
										onChange={(event) => setFolder(event.target.value)}
										placeholder="C:\\Users\\you\\Pictures"
										spellCheck={false}
									/>
									<button className="btn ghost small" onClick={pickFolder}>
										<FolderOpen size={14} /> Browse
									</button>
								</div>
							</label>
							<label className="field">
								<span>Source name</span>
								<input
									value={name}
									onChange={(event) => setName(event.target.value)}
									placeholder="Defaults to the folder name"
								/>
							</label>
							<div className="index-options inline">
								<label className="check-row">
									<Toggle
										checked={autoIndex}
										onChange={(value) => {
											setAutoIndex(value);
											if (value && indexInterval === 0) setIndexInterval(60);
										}}
									/>
									<span>Index automatically</span>
								</label>
								{autoIndex ? (
									<select
										className="select small"
										value={indexInterval}
										onChange={(event) => setIndexInterval(Number(event.target.value))}
									>
										{INTERVALS.map((item) => (
											<option key={item.value} value={item.value}>
												{item.label}
											</option>
										))}
									</select>
								) : null}
								<label className="check-row">
									<input
										type="checkbox"
										checked={watchChanges}
										onChange={(event) => setWatchChanges(event.target.checked)}
									/>
									<span>Re-index on changes</span>
								</label>
							</div>
							<div className="add-note">
								<Info size={15} />
								<span>
									CloudDock scans names, sizes and dates only — file contents are never uploaded. Indexing can be
									cancelled at any time.
								</span>
							</div>
						</div>
					) : (
						<div className="provider-picker">
							<div className="provider-search">
								<Search size={15} />
								<input
									value={query}
									onChange={(event) => setQuery(event.target.value)}
									placeholder={`Search ${PROVIDERS.length} providers — Terabox, S3, Drive, WebDAV…`}
									spellCheck={false}
								/>
								{query ? (
									<button className="icon-btn tiny" onClick={() => setQuery('')} aria-label="Clear search">
										<X size={13} />
									</button>
								) : null}
							</div>
							<div className="category-tabs">
								{CATEGORIES.map((item) => (
									<button
										key={item.id}
										className={category === item.id ? 'active' : ''}
										onClick={() => setCategory(item.id)}
									>
										{item.label}
										{item.id === 'all' ? <span>{PROVIDERS.length}</span> : null}
									</button>
								))}
							</div>
							<div className="auth-filter-row">
								<span className="auth-filter-label">Setup:</span>
								{AUTH_FILTERS.map((item) => (
									<button
										key={item.id}
										className={`auth-chip ${authFilter === item.id ? 'active' : ''}`}
										onClick={() => setAuthFilter(item.id)}
									>
										{item.label}
									</button>
								))}
							</div>
							<div className="provider-results">
								{filteredProviders.length === 0 ? (
									<div className="mini-empty tall">
										<Search size={18} />
										<span>
											No provider matches “{query}”{authFilter !== 'all' ? ` with ${AUTH_FILTERS.find((f) => f.id === authFilter)?.label}` : ''}. Try the rclone name, such as “s3” or “terabox”.
										</span>
									</div>
								) : (
									<div className="provider-grid" data-tour="provider-grid">
										{filteredProviders.map((item) => (
											<div
												key={item.id}
												className="provider-card"
												role="button"
												tabIndex={0}
												data-tour="provider-card"
												data-provider={item.id}
												onClick={() => setProvider(item)}
												onKeyDown={(event) => {
													if (event.key === 'Enter' || event.key === ' ') {
														event.preventDefault();
														setProvider(item);
													}
												}}
											>
												<span
													className="provider-logo"
													style={{ background: `${item.color}1f`, color: item.color, borderColor: `${item.color}44` }}
												>
													{item.short}
												</span>
												<span className="provider-copy">
													<strong>
														{item.name}
														{item.community ? <span className="community-pill">extra</span> : null}
													</strong>
													<small>{item.blurb}</small>
													<span className="provider-tags">
														{tagsOf(item)
															.slice(0, 3)
															.map((tag) => (
																<span key={tag} className="provider-tag">
																	{AUTH_TAG_LABEL[tag]}
																</span>
															))}
													</span>
												</span>
												{item.docs ? (
													<span className="provider-card-actions">
														<button
															className="icon-btn tiny"
															title="Copy documentation link"
															onClick={(event) => {
																event.stopPropagation();
																void copyDocs(item.docs!);
															}}
														>
															<Copy size={12} />
														</button>
														<ExternalLink size={13} className="provider-open" />
													</span>
												) : item.auth === 'config' ? (
													<KeyRound size={13} className="provider-open" />
												) : (
													<KeyRound size={13} className="provider-open" />
												)}
											</div>
										))}
									</div>
								)}
							</div>
							<div className="add-note">
								<Info size={15} />
								<span>
									Powered by rclone-extra 1.76, including Terabox, Teldrive, AList and AllDebrid. Any other rclone
									backend works through <strong>Custom rclone backend</strong>.
								</span>
							</div>
						</div>
					)}
				</>
			)}

			{error ? (
				<div className={`form-error ${megaBlocked ? 'with-help' : ''}`}>
					<X size={13} />
					<div>
						<span>{error}</span>
						{megaBlocked ? (
							<div className="error-actions">
								<button
									className="btn ghost small"
									onClick={() =>
										void api.app.openBrowser(
											'https://mega.nz/login',
											undefined,
											'MEGA'
										)
									}
								>
									<Globe2 size={13} /> Open MEGA in CloudDock browser
								</button>
								<button
									className="btn ghost small"
									onClick={() => void api.app.openExternal('https://mega.nz/recovery')}
								>
									<ExternalLink size={13} /> Account recovery
								</button>
							</div>
						) : null}
					</div>
				</div>
			) : null}
		</Modal>
			{externalGuide ? (
				<ExternalSignInGuide guide={externalGuide} onClose={() => setExternalGuide(null)} />
			) : null}
		</>
	);
}

function ExternalSignInGuide({ guide, onClose }: { guide: BrowserGuide; onClose: () => void }) {
	const [step, setStep] = useState(0);

	useEffect(() => {
		setStep(0);
	}, [guide.providerId, guide.mode]);

	const current = guide.steps[Math.min(step, guide.steps.length - 1)];
	if (!current) return null;
	const last = step >= guide.steps.length - 1;

	return (
		<aside
			className="signin-guide-strip"
			role="dialog"
			aria-label={`${guide.providerName} sign-in guide`}
		>
			<header className="signin-guide-head">
				<span className="signin-guide-mark">
					<ExternalLink size={15} />
				</span>
				<div className="signin-guide-copy">
					<strong>{guide.title}</strong>
					<span>{guide.summary}</span>
				</div>
				<button className="icon-btn tiny" onClick={onClose} title="Close guide">
					<X size={14} />
				</button>
			</header>
			<div className="signin-guide-step">
				<span className="signin-guide-count">
					Step {step + 1} of {guide.steps.length}
				</span>
				<strong>{current.title}</strong>
				<p>{current.detail}</p>
				{last && guide.cookie && guide.cookieName ? (
					<p className="signin-guide-cookie">
						Cookie name: <code>{guide.cookieName}</code>
					</p>
				) : null}
				{last && guide.note ? <p className="signin-guide-note">{guide.note}</p> : null}
			</div>
			<footer className="signin-guide-foot">
				<button
					className="btn ghost small"
					onClick={() => setStep((value) => Math.max(0, value - 1))}
					disabled={step === 0}
				>
					<ChevronLeft size={13} /> Back
				</button>
				<span className="signin-guide-dots" aria-hidden>
					{guide.steps.map((_, index) => (
						<i key={index} className={index === step ? 'active' : ''} />
					))}
				</span>
				{last ? (
					<button className="btn primary small" onClick={onClose}>
						<Check size={13} /> Done
					</button>
				) : (
					<button
						className="btn primary small"
						onClick={() => setStep((value) => Math.min(guide.steps.length - 1, value + 1))}
					>
						Next <ChevronRight size={13} />
					</button>
				)}
			</footer>
		</aside>
	);
}

export function MetadataInput({
	field,
	value,
	onChange
}: {
	field: ProviderMetadataField;
	value: string;
	onChange: (value: string) => void;
}) {
	const label = (
		<span>
			{field.label}
			{field.required ? ' *' : field.recommended ? <span className="meta-rec"> recommended</span> : null}
		</span>
	);

	if (field.type === 'textarea') {
		return (
			<label className="field">
				{label}
				<textarea rows={2} value={value} onChange={(event) => onChange(event.target.value)} placeholder={field.placeholder} />
				{field.help ? <small>{field.help}</small> : null}
			</label>
		);
	}
	if (field.type === 'select') {
		return (
			<label className="field">
				{label}
				<select value={value} onChange={(event) => onChange(event.target.value)}>
					<option value="">Choose…</option>
					{field.options?.map((option) => (
						<option key={option} value={option}>
							{option}
						</option>
					))}
				</select>
				{field.help ? <small>{field.help}</small> : null}
			</label>
		);
	}
	return (
		<label className="field">
			{label}
			<input
				type={field.type === 'date' ? 'text' : 'text'}
				value={value}
				onChange={(event) => onChange(event.target.value)}
				placeholder={field.placeholder}
				spellCheck={false}
			/>
			{field.help ? <small>{field.help}</small> : null}
		</label>
	);
}

function OAuthPanel({
	session,
	browsers,
	browserPath,
	onBrowserPath,
	onPickBrowser,
	manualValue,
	setManualValue,
	manualBusy,
	onCopy,
	onOpen,
	onBuiltin,
	onManual,
	onCancel
}: {
	session: OAuthSession;
	browsers: BrowserInfo[];
	browserPath: string;
	onBrowserPath: (value: string) => void;
	onPickBrowser: () => void;
	manualValue: string;
	setManualValue: (value: string) => void;
	manualBusy: boolean;
	onCopy: () => void;
	onOpen: () => void;
	onBuiltin: () => void;
	onManual: () => void;
	onCancel: () => void;
}) {
	const [analysis, setAnalysis] = useState<{ valid: boolean; message: string; code?: string; state?: string } | null>(null);

	if (session.status === 'success') {
		return (
			<div className="oauth-success">
				<Check size={18} />
				<div>
					<strong>{session.source?.name ?? session.name} connected</strong>
					<span>The location is being added to CloudDock.</span>
				</div>
			</div>
		);
	}
	if (session.status === 'error' || session.status === 'cancelled') {
		return (
			<div className="oauth-failed">
				<X size={18} />
				<div>
					<strong>{session.status === 'cancelled' ? 'Sign-in cancelled' : 'Sign-in did not finish'}</strong>
					<span>{session.error || session.message || 'Start again to get a fresh link.'}</span>
				</div>
				<button className="btn ghost small" onClick={onCancel}>
					Clear
				</button>
			</div>
		);
	}

	const analyze = async () => {
		try {
			const result = await api.oauth.analyze(session.id, manualValue.trim());
			setAnalysis(result);
		} catch (error) {
			setAnalysis({ valid: false, message: errorMessage(error) });
		}
	};

	return (
		<div className="oauth-panel">
			<div className="oauth-panel-head">
				<Loader2 size={15} className="spin" />
				<div>
					<strong>{session.status === 'starting' ? 'Preparing the authorization link…' : 'Waiting for approval'}</strong>
					<span>{session.message ?? 'Approve access in the CloudDock browser or the link below.'}</span>
				</div>
			</div>

			{session.url ? (
				<>
					<div className="oauth-url">
						<code>{session.url}</code>
					</div>
					<div className="oauth-builtin">
						<div className="oauth-builtin-copy">
							<Globe2 size={18} />
							<div>
								<strong>CloudDock browser</strong>
								<span>Sign in without leaving the app. Cookies stay inside CloudDockData.</span>
							</div>
						</div>
						<button className="btn primary small" onClick={onBuiltin}>
							<Globe2 size={14} /> Open CloudDock browser
						</button>
					</div>
					<div className="browser-picker">
						<label className="mini-field">
							<span>Open with</span>
							<select value={browserPath} onChange={(event) => onBrowserPath(event.target.value)}>
								<option value="" disabled>
									Choose a browser…
								</option>
								{browsers.map((browser) => (
									<option key={browser.path} value={browser.path}>
										{browser.name}
										{browser.portable ? ' (portable)' : ''}
									</option>
								))}
								{browserPath && !browsers.some((browser) => browser.path === browserPath) ? (
									<option value={browserPath}>{browserPath}</option>
								) : null}
							</select>
						</label>
						<div className="browser-picker-row">
							<button className="btn ghost small" onClick={onPickBrowser}>
								<FolderOpen size={13} /> Choose an .exe…
							</button>
							<span className="tiny muted">
								{browserPath ? browserPath : 'No browser is opened until you choose one and click Open.'}
							</span>
						</div>
					</div>
					<div className="oauth-actions">
						<button className="btn ghost small" onClick={onOpen} disabled={!browserPath}>
							<ExternalLink size={14} /> Open in chosen browser
						</button>
						<button className="btn ghost small" onClick={onCopy}>
							<Copy size={14} /> Copy link
						</button>
					</div>
					<p className="form-note">
						The browser returns to <code>127.0.0.1</code> and may show a connection error. That is normal — the
						authorization is already caught by CloudDock. If the tab hangs, copy its final address below.
					</p>
				</>
			) : (
				<p className="form-note">The local authorization listener is starting. This usually takes a few seconds.</p>
			)}

			<details className="oauth-manual" open>
				<summary>Browser on another device, or the redirect did not finish?</summary>
				<label className="field">
					<span>Paste the full redirect URL or verification code</span>
					<input
						value={manualValue}
						onChange={(event) => {
							setManualValue(event.target.value);
							setAnalysis(null);
						}}
						onKeyDown={(event) => event.key === 'Enter' && onManual()}
						placeholder="http://127.0.0.1:53682/auth?state=…&code=… or the code"
						spellCheck={false}
					/>
				</label>
				<div className="oauth-actions">
					<button className="btn ghost small" onClick={() => void analyze()} disabled={!manualValue.trim()}>
						<Search size={13} /> Analyze
					</button>
					<button className="btn ghost small" onClick={onManual} disabled={manualBusy || !manualValue.trim()}>
						{manualBusy ? <Spinner size={13} /> : <Link2 size={13} />} Deliver code
					</button>
				</div>
				{analysis ? (
					<div className={`analysis-result ${analysis.valid ? 'ok' : 'bad'}`}>
						<strong>{analysis.valid ? 'Recognised authorization response' : 'Could not use this value'}</strong>
						<span>{analysis.message}</span>
						{analysis.code ? (
							<code>
								code: {analysis.code.slice(0, 12)}… {analysis.state ? `· state: ${analysis.state.slice(0, 8)}…` : ''}
							</code>
						) : null}
					</div>
				) : null}
			</details>

			<div className="oauth-panel-foot">
				<button className="link-btn" onClick={onCancel}>
					Cancel this sign-in
				</button>
			</div>
		</div>
	);
}

export function ProviderInput({
	field,
	value,
	onChange
}: {
	field: ProviderField;
	value: string;
	onChange: (value: string) => void;
}) {
	const [show, setShow] = useState(false);
	const label = (
		<span>
			{field.label}
			{field.required ? ' *' : ''}
			{field.password ? (
				<button
					type="button"
					className="field-reveal"
					onClick={() => setShow((current) => !current)}
					title={show ? 'Hide value' : 'Show value'}
				>
					{show ? 'hide' : 'show'}
				</button>
			) : null}
		</span>
	);

	if (field.type === 'select') {
		return (
			<label className="field">
				{label}
				<select className="select" value={value} onChange={(event) => onChange(event.target.value)}>
					{!field.options?.some((option) => option.value === value) && value === '' ? (
						<option value="">Choose…</option>
					) : null}
					{field.options?.map((option) => (
						<option key={option.value} value={option.value}>
							{option.label}
						</option>
					))}
				</select>
				{field.help ? <small>{field.help}</small> : null}
			</label>
		);
	}
	if (field.type === 'checkbox') {
		return (
			<label className="checkbox-field">
				<input
					type="checkbox"
					checked={value === 'true'}
					onChange={(event) => onChange(event.target.checked ? 'true' : '')}
				/>
				<span>{field.label}</span>
			</label>
		);
	}
	if (field.type === 'textarea' || field.key === 'cookie' || field.key === 'block') {
		return (
			<label className="field">
				{label}
				<textarea
					rows={field.key === 'block' ? 8 : 4}
					value={value}
					onChange={(event) => onChange(event.target.value)}
					placeholder={field.placeholder}
					spellCheck={false}
				/>
				{field.help ? <small>{field.help}</small> : null}
			</label>
		);
	}
	if (field.type === 'file') {
		return (
			<label className="field">
				{label}
				<div className="input-with-button">
					<input value={value} onChange={(event) => onChange(event.target.value)} placeholder="No file selected" />
					<button
						className="btn ghost small"
						onClick={async () => {
							const chosen = await api.settings.pickFile();
							if (chosen) onChange(chosen);
						}}
					>
						<FolderOpen size={14} /> Choose
					</button>
				</div>
				{field.help ? <small>{field.help}</small> : null}
			</label>
		);
	}
	return (
		<label className="field">
			{label}
			<input
				type={field.type === 'password' && !show ? 'password' : field.type === 'number' ? 'number' : 'text'}
				value={value}
				onChange={(event) => onChange(event.target.value)}
				placeholder={field.placeholder}
				spellCheck={false}
				autoComplete="off"
			/>
			{field.help ? <small>{field.help}</small> : null}
		</label>
	);
}

