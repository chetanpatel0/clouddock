import { useEffect, useMemo, useRef, useState } from 'react';
import {
	FolderInput,
	HardDriveDownload,
	LockKeyhole,
	Shield,
	ShieldCheck,
	Upload
} from 'lucide-react';
import type { Page, SecurityStatus, UploadOptions } from '@shared/types';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { ToastHost } from './components/ToastHost';
import { AddSourceModal } from './components/AddSourceModal';
import { FolderPicker } from './components/FolderPicker';
import { LockScreen } from './components/LockScreen';
import { PreviewModal } from './components/PreviewModal';
import { TransferDock } from './components/TransferDock';
import { SourceManager } from './components/SourceManager';
import { Tutorial } from './components/Tutorial';
import { Overview } from './pages/Overview';
import { FilesPage } from './pages/Files';
import { SearchPage } from './pages/Search';
import { DuplicatesPage } from './pages/Duplicates';
import { MountsPage } from './pages/Mounts';
import { TransfersPage } from './pages/Transfers';
import { CustomizePage } from './pages/Customize';
import { SettingsPage } from './pages/Settings';
import { useApp } from './store';
import { api, errorMessage } from './lib/api';
import { Modal, Spinner } from './components/ui';
import { providerLabel } from './lib/format';
import { isEncryptedDestination, vaultPathOf, type UploadChoice } from './lib/vault';

const PAGES: Page[] = [
	'overview',
	'files',
	'search',
	'duplicates',
	'mounts',
	'transfers',
	'customize',
	'settings'
];

function hexToRgb(hex: string): string {
	const clean = hex.replace('#', '');
	if (clean.length === 3) {
		return `${parseInt(clean[0] + clean[0], 16)}, ${parseInt(clean[1] + clean[1], 16)}, ${parseInt(clean[2] + clean[2], 16)}`;
	}
	if (clean.length === 6) {
		return `${parseInt(clean.slice(0, 2), 16)}, ${parseInt(clean.slice(2, 4), 16)}, ${parseInt(clean.slice(4, 6), 16)}`;
	}
	return '36, 153, 255';
}

/**
 * Explorer hands us paths through the shell integration. Ask where they
 * should land before moving any bytes.
 */
function ImportChooser() {
	const pending = useApp((state) => state.pendingImport);
	const setPending = useApp((state) => state.setPendingImport);
	const sources = useApp((state) => state.sources);
	const openSource = useApp((state) => state.openSource);
	const setPage = useApp((state) => state.setPage);
	const pushToast = useApp((state) => state.pushToast);
	const settings = useApp((state) => state.settings);
	const [sourceId, setSourceId] = useState('');
	const [folder, setFolder] = useState('');
	const [choice, setChoice] = useState<UploadChoice>('plain');
	const [busy, setBusy] = useState(false);
	const [browseOpen, setBrowseOpen] = useState(false);

	const available = useMemo(() => sources.filter((source) => !source.locked), [sources]);

	useEffect(() => {
		if (!pending) return;
		const first =
			available.find((source) => source.id === useApp.getState().activeSourceId) ?? available[0];
		setSourceId(first?.id ?? '');
		setFolder('');
	}, [pending]);

	const target = sources.find((source) => source.id === sourceId);
	const targetPath = folder.replace(/^\/+|\/+$/g, '');
	const encryptedDestination = target ? isEncryptedDestination(target, targetPath) : false;
	const needsChoice = Boolean(target?.encryption?.enabled) && !encryptedDestination;

	useEffect(() => {
		if (!target) {
			setChoice('plain');
			return;
		}
		if (!target.encryption?.enabled || isEncryptedDestination(target, folder)) {
			setChoice('plain');
			return;
		}
		setChoice(settings?.encryptUploadsByDefault ? 'vault' : 'plain');
	}, [sourceId, pending]);

	if (!pending || pending.length === 0) return null;

	const submit = async () => {
		if (!sourceId) {
			pushToast('error', 'Choose where these files should go first.');
			return;
		}
		setBusy(true);
		try {
			const options: UploadOptions = {};
			if (needsChoice && choice === 'vault') options.encrypt = true;
			if (needsChoice && choice === 'here') options.encryptHere = true;
			await api.files.importPaths(sourceId, targetPath, pending, options);
			pushToast('success', `Sending ${pending.length} item${pending.length === 1 ? '' : 's'} to ${target?.name ?? 'CloudDock'}.`);
			openSource(sourceId);
			setPending(null);
		} catch (error) {
			pushToast('error', errorMessage(error));
			setBusy(false);
		}
	};

	return (
		<Modal
			open
			onClose={() => setPending(null)}
			title="Send to CloudDock"
			subtitle={`${pending.length} item${pending.length === 1 ? '' : 's'} from Windows`}
			width={580}
			footer={
				<>
					<button className="btn" onClick={() => setPending(null)} disabled={busy}>
						Cancel
					</button>
					<button className="btn primary" onClick={() => void submit()} disabled={busy || !sourceId}>
						{busy ? <Spinner size={14} /> : <Upload size={14} />} Upload
					</button>
				</>
			}
		>
			<div className="import-chooser">
				<div className="import-paths">
					{pending.slice(0, 4).map((item) => (
						<div key={item} className="import-path" title={item}>
							<FolderInput size={13} /> {item}
						</div>
					))}
					{pending.length > 4 ? <div className="import-more">+{pending.length - 4} more</div> : null}
				</div>

				<label className="field">
					<span>Destination</span>
					<select
						value={sourceId}
						onChange={(event) => {
							setSourceId(event.target.value);
							setFolder('');
						}}
					>
						<option value="">Choose a location…</option>
						{available.map((source) => (
							<option key={source.id} value={source.id}>
								{source.name} · {source.kind === 'local' ? 'This PC' : providerLabel(source.provider)}
							</option>
						))}
					</select>
				</label>

				<label className="field">
					<span>Folder inside the location</span>
					<div className="input-with-button">
						<input
							value={folder}
							onChange={(event) => setFolder(event.target.value)}
							placeholder="Empty = the location root"
							spellCheck={false}
						/>
						<button
							type="button"
							className="btn ghost small"
							onClick={() => setBrowseOpen(true)}
							disabled={!sourceId}
							title="Browse folders in this location"
						>
							<FolderInput size={14} /> Browse…
						</button>
					</div>
					<small>Pick a folder or type a path. Leave empty to use the location root.</small>
				</label>

				{target ? (
					<FolderPicker
						open={browseOpen}
						sourceId={sourceId}
						sourceName={target.name}
						initialPath={folder}
						title="Choose destination folder"
						onClose={() => setBrowseOpen(false)}
						onPick={(next) => setFolder(next)}
					/>
				) : null}

				{encryptedDestination ? (
					<div className="callout">
						<HardDriveDownload size={15} />
						<div>
							<strong>{target?.name}</strong> already encrypts this folder. Files uploaded here are
							encrypted before they leave this PC.
						</div>
					</div>
				) : needsChoice ? (
					<div className="choice-list" role="radiogroup" aria-label="Encryption choice">
						<button
							type="button"
							role="radio"
							aria-checked={choice === 'plain'}
							className={`choice-card ${choice === 'plain' ? 'selected' : ''}`}
							onClick={() => setChoice('plain')}
						>
							<span className="choice-icon"><Shield size={17} /></span>
							<span>
								<strong>Keep files unencrypted</strong>
								<small>Store them exactly where they are. Anyone with access to the location can read them.</small>
							</span>
						</button>
						<button
							type="button"
							role="radio"
							aria-checked={choice === 'here'}
							className={`choice-card ${choice === 'here' ? 'selected' : ''}`}
							disabled={!targetPath}
							onClick={() => setChoice('here')}
						>
							<span className="choice-icon"><LockKeyhole size={17} /></span>
							<span>
								<strong>Encrypt in this folder</strong>
								<small>
									Files stay here. Names and content are encrypted in place using this location's
									vault password.
								</small>
							</span>
							{!targetPath ? <em className="choice-note">Open a subfolder to use this option.</em> : null}
						</button>
						<button
							type="button"
							role="radio"
							aria-checked={choice === 'vault'}
							className={`choice-card ${choice === 'vault' ? 'selected' : ''}`}
							onClick={() => setChoice('vault')}
						>
							<span className="choice-icon"><ShieldCheck size={17} /></span>
							<span>
								<strong>Use the encryption vault</strong>
								<small>
									Move files into <code>{target ? vaultPathOf(target) : 'CloudDockVault'}</code> at the
									same folder path. Everything inside the vault is encrypted.
								</small>
							</span>
						</button>
					</div>
				) : null}

				<button className="link-btn" onClick={() => { setPending(null); setPage('files'); }}>
					I only want to open the app — drop the files instead
				</button>
			</div>
		</Modal>
	);
}

export function App() {
	const page = useApp((state) => state.page);
	const setPage = useApp((state) => state.setPage);
	const loadSources = useApp((state) => state.loadSources);
	const loadStats = useApp((state) => state.loadStats);
	const loadEngine = useApp((state) => state.loadEngine);
	const loadSettings = useApp((state) => state.loadSettings);
	const loadMounts = useApp((state) => state.loadMounts);
	const loadMountActivity = useApp((state) => state.loadMountActivity);
	const setMountActivity = useApp((state) => state.setMountActivity);
	const loadTransfers = useApp((state) => state.loadTransfers);
	const applyIndexProgress = useApp((state) => state.applyIndexProgress);
	const applyTransfer = useApp((state) => state.applyTransfer);
	const setMounts = useApp((state) => state.setMounts);
	const pushToast = useApp((state) => state.pushToast);
	const setPendingImport = useApp((state) => state.setPendingImport);
	const loadAll = useApp((state) => state.refreshAll);
	const setSourceManagerId = useApp((state) => state.setSourceManagerId);
	const setAddSourceOpen = useApp((state) => state.setAddSourceOpen);
	const setTutorialOpen = useApp((state) => state.setTutorialOpen);
	const settings = useApp((state) => state.settings);
	const [security, setSecurity] = useState<SecurityStatus | null>(null);
	const firstRunChecked = useRef(false);

	useEffect(() => {
		void api.security
			.status()
			.then(setSecurity)
			.catch(() => setSecurity(null));
		const off = api.events.onSecurity((next) => setSecurity(next));
		return () => off();
	}, []);

	const locked = Boolean(security?.enabled && security.locked);
	const ready = security !== null;

	useEffect(() => {
		if (!ready || locked) return;
		void Promise.all([
			loadSources(),
			loadStats(),
			loadEngine(),
			loadSettings(),
			loadMounts(),
			loadMountActivity(),
			loadTransfers()
		]);
	}, [ready, locked]);

	// The tour opens once the saved settings are available. The ref keeps a
	// settings update (or the finished tour itself) from reopening it.
	useEffect(() => {
		if (!settings || firstRunChecked.current) return;
		firstRunChecked.current = true;
		if (!settings.tutorialSeen) setTutorialOpen(true);
	}, [settings, setTutorialOpen]);

	// Design tokens are owned by settings so every control in Customize can
	// change the running window without a reload.
	useEffect(() => {
		if (!settings) return;
		const root = document.documentElement;
		root.style.setProperty('--accent', settings.accent);
		root.style.setProperty('--accent-rgb', hexToRgb(settings.accent));
		root.style.setProperty('--font', settings.fontFamily);
		root.style.setProperty('--mono-font', settings.monoFont);
		root.style.setProperty('--font-size', `${settings.fontSize}px`);
		root.style.setProperty('--font-size-sm', `${settings.fontSizeSmall}px`);
		root.style.setProperty('--font-size-heading', `${settings.fontSizeHeading}px`);
		root.style.setProperty('--font-size-display', `${settings.fontSizeDisplay}px`);
		root.style.setProperty('--line-height', String(settings.lineHeight));
		root.style.setProperty('--letter-spacing', `${settings.letterSpacing}px`);
		root.style.setProperty('--font-weight', String(settings.fontWeight));
		root.style.setProperty('--sidebar-font-size', `${settings.sidebarFontSize}px`);
		root.style.setProperty('--file-font-size', `${settings.fileFontSize}px`);
		root.style.setProperty('--radius', `${settings.radius}px`);
		root.style.setProperty('--radius-sm', `${Math.max(0, settings.radius - 2)}px`);
		root.style.setProperty('--radius-lg', `${settings.radius + 4}px`);
		root.style.setProperty('--sidebar-w', `${settings.sidebarWidth}px`);
		root.style.setProperty('--inspector-w', `${settings.inspectorWidth}px`);
		root.style.setProperty('--grid-size', `${settings.gridSize}px`);
		root.style.setProperty('--topbar-h', `${settings.topbarHeight}px`);
		root.style.setProperty('--content-w', settings.contentWidth > 0 ? `${settings.contentWidth}px` : '100%');
		root.style.setProperty('--panel-pad', `${settings.panelPadding}px`);
		// 0 means "follow the active density" for these two sliders.
		if (settings.rowHeight > 0) root.style.setProperty('--row-h', `${settings.rowHeight}px`);
		else root.style.removeProperty('--row-h');
		if (settings.controlHeight > 0) root.style.setProperty('--control-h', `${settings.controlHeight}px`);
		else root.style.removeProperty('--control-h');
		root.style.setProperty('--border-width', `${settings.borderWidth}px`);
		root.style.setProperty('--icon-scale', String(settings.iconScale / 100));
		root.style.setProperty('--motion-speed', `${settings.motionSpeed}ms`);
		root.style.setProperty('--hover-lift', `${settings.hoverLift}px`);
		root.style.setProperty('--panel-opacity', String(settings.panelOpacity / 100));
		root.style.setProperty('--panel-blur', `${settings.panelBlur}px`);
		root.style.setProperty('--bg-blur', `${settings.backgroundBlur}px`);
		root.style.setProperty('--bg-opacity', String(settings.backgroundOpacity / 100));
		root.style.setProperty('--bg-dim', String(settings.backgroundDim / 100));
		root.style.setProperty('--custom-bg', settings.background || '');
		root.style.setProperty('--bg-position', settings.backgroundPosition || 'center');
		root.style.setProperty('--bg-attachment', settings.backgroundFixed ? 'fixed' : 'scroll');
		root.style.setProperty(
			'--bg-size',
			settings.backgroundSizeMode === 'tile'
				? 'auto'
				: settings.backgroundSizeMode === 'contain'
					? 'contain'
					: settings.backgroundSizeMode === 'auto'
						? 'auto'
						: 'cover'
		);
		root.style.setProperty('--bg-repeat', settings.backgroundSizeMode === 'tile' ? 'repeat' : 'no-repeat');
		root.dataset.theme = settings.theme;
		root.dataset.density = settings.density;
		root.dataset.cards = settings.cardStyle;
		root.dataset.motion = settings.reduceMotion ? 'reduce' : 'full';
		root.dataset.glow = settings.glowEffects ? 'on' : 'off';
		root.dataset.background = settings.backgroundFixed ? 'fixed' : 'scroll';
		root.dataset.tile = settings.backgroundSizeMode === 'tile' ? 'on' : 'off';
		document.body.classList.toggle('custom-background', Boolean(settings.background));
	}, [settings]);

	useEffect(() => {
		document.title = 'CloudDock';
	}, []);

	useEffect(() => {
		const offs = [
			api.events.onIndexProgress(applyIndexProgress),
			api.events.onTransfer(applyTransfer),
			api.events.onMounts(setMounts),
			api.events.onMountActivity(setMountActivity),
			api.events.onToast((toast) => pushToast(toast.type, toast.message)),
			api.events.onNotifications((payload) => {
				if (!payload) return;
				pushToast(payload.level === 'error' ? 'error' : payload.level === 'success' ? 'success' : 'info', payload.body ? `${payload.title} — ${payload.body}` : payload.title);
			}),
			api.events.onOpenWith((paths) => {
				if (paths.length) setPendingImport(paths);
			}),
			api.events.onNavigate((target) => {
				if (PAGES.includes(target)) setPage(target);
			}),
			api.events.onSettings((next) => useApp.setState({ settings: next }))
		];
		return () => offs.forEach((off) => off());
	}, []);

	useEffect(() => {
		const onHash = () => {
			const hash = window.location.hash.replace('#', '') as Page;
			if (PAGES.includes(hash)) setPage(hash, false);
		};
		window.addEventListener('hashchange', onHash);
		return () => window.removeEventListener('hashchange', onHash);
	}, []);

	// Global shortcuts. Text fields keep their native Cut/Copy/Paste behavior;
	// only navigation chords fire while typing.
	useEffect(() => {
		const handler = (event: KeyboardEvent) => {
			const mod = event.ctrlKey || event.metaKey;
			if (!mod) return;
			const key = event.key.toLowerCase();
			const typing =
				event.target instanceof HTMLInputElement ||
				event.target instanceof HTMLTextAreaElement ||
				(event.target instanceof HTMLElement && event.target.isContentEditable);

			if (key === ',' && !event.shiftKey) {
				event.preventDefault();
				setPage('settings');
				return;
			}
			if (key === 'n' && event.shiftKey) {
				event.preventDefault();
				setAddSourceOpen(true);
				return;
			}
			if (key === 'm' && event.shiftKey) {
				event.preventDefault();
				setSourceManagerId('all');
				return;
			}
			if (typing) return;
			if (event.altKey) {
				const digit = Number(event.key);
				if (digit >= 1 && digit <= PAGES.length) {
					event.preventDefault();
					setPage(PAGES[digit - 1]);
				}
				return;
			}
			if (!event.shiftKey) {
				const map: Record<string, Page> = {
					'1': 'overview',
					'2': 'files',
					'3': 'search',
					'4': 'duplicates',
					'5': 'mounts',
					'6': 'transfers',
					'7': 'customize',
					'8': 'settings'
				};
				const target = map[event.key];
				if (target) {
					event.preventDefault();
					setPage(target);
				}
			}
		};
		window.addEventListener('keydown', handler);
		return () => window.removeEventListener('keydown', handler);
	}, []);

	// Refresh after a transfer settles so counts stay honest. Skip the sweep
	// while the window is hidden or a previous sweep is still running; hidden
	// Windows apps otherwise wake every two minutes for no visible benefit.
	useEffect(() => {
		let lastRun = Date.now();
		let inFlight = false;
		const tick = async () => {
			if (document.visibilityState !== 'visible' || inFlight) return;
			if (Date.now() - lastRun < 120_000) return;
			inFlight = true;
			lastRun = Date.now();
			try {
				await loadAll();
			} finally {
				inFlight = false;
			}
		};
		const timer = window.setInterval(() => void tick(), 120_000);
		const onVisibility = () => {
			if (document.visibilityState === 'visible') void tick();
		};
		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener('visibilitychange', onVisibility);
		};
	}, [loadAll]);

	if (!ready) {
		return (
			<div className="app-boot">
				<div className="app-boot-mark">
					<ShieldCheck size={28} />
				</div>
				<span>Starting CloudDock…</span>
			</div>
		);
	}

	if (locked && security) {
		return <LockScreen status={security} onStatus={setSecurity} />;
	}

	return (
		<div className="app-shell">
			<Sidebar />
			<div className="app-main">
				<Topbar />
				<main className="app-content">
					<div className="app-content-inner">
						{page === 'overview' ? <Overview /> : null}
						{page === 'files' ? <FilesPage /> : null}
						{page === 'search' ? <SearchPage /> : null}
						{page === 'duplicates' ? <DuplicatesPage /> : null}
						{page === 'mounts' ? <MountsPage /> : null}
						{page === 'transfers' ? <TransfersPage /> : null}
						{page === 'customize' ? <CustomizePage /> : null}
						{page === 'settings' ? <SettingsPage /> : null}
					</div>
				</main>
			</div>
			<AddSourceModal />
			<Tutorial />
			<PreviewModal />
			<SourceManager />
			<ImportChooser />
			<TransferDock />
			<ToastHost />
			{settings?.customCss ? <style>{settings.customCss}</style> : null}
		</div>
	);
}
