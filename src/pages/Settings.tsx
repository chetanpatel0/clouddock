import { useEffect, useState } from 'react';
import {
	ArrowUpRight,
	ArchiveRestore,
	Bell,
	Bug,
	CheckCircle2,
	Cloud,
	Download,
	ExternalLink,
	FileText,
	FolderOpen,
	GitPullRequest,
	Globe,
	GraduationCap,
	HardDrive,
	Heart,
	Info,
	Keyboard,
	KeyRound,
	LockKeyhole,
	LockOpen,
	Monitor,
	Package,
	Palette,
	Plus,
	Power,
	RefreshCw,
	RotateCcw,
	Save,
	Shield,
	ShieldCheck,
	SlidersHorizontal,
	Sparkles,
	Star,
	Terminal,
	Trash2,
	Wrench,
	X
} from 'lucide-react';
import { PROVIDERS } from '@shared/providers';
import type {
	BackupInfo,
	BrowserInfo,
	BrowserProfile,
	MaintenanceAction,
	MaintenanceInfo,
	SecurityProgress,
	SecurityStatus,
	ShellIntegrationStatus
} from '@shared/types';
import { useApp } from '../store';
import { api, errorMessage } from '../lib/api';
import { formatBytes, timeAgo } from '../lib/format';
import { Badge, ConfirmDialog, Modal, Spinner, Toggle } from '../components/ui';
import { VaultManager } from '../components/VaultManager';
import {
	PROJECT_CONTRIBUTING,
	PROJECT_ISSUES,
	PROJECT_PROFILE,
	PROJECT_REPOSITORY
} from '../lib/links';
import logoUrl from '../../logo.png';

const ACCENTS = ['#2499ff', '#8b5cf6', '#22d3ee', '#34d399', '#f472b6', '#fb923c', '#eab308', '#f87171'];
const THEME_LABEL: Record<string, string> = {
	dark: 'Classic',
	light: 'Daylight',
	midnight: 'Midnight',
	noir: 'Noir',
	slate: 'Slate',
	nord: 'Nord',
	mocha: 'Mocha'
};

const INDEX_INTERVALS = [
	{ value: 0, label: 'Never (manual only)' },
	{ value: 15, label: 'Every 15 minutes' },
	{ value: 60, label: 'Every hour' },
	{ value: 360, label: 'Every 6 hours' },
	{ value: 1440, label: 'Once a day' },
	{ value: 10080, label: 'Once a week' }
];

const PAGE_SHORTCUTS: { keys: string[]; label: string }[] = [
	{ keys: ['Ctrl', 'K'], label: 'Focus the global search box' },
	{ keys: ['Ctrl', ','], label: 'Open Settings' },
	{ keys: ['Ctrl', 'Shift', 'N'], label: 'Add a location (or a new folder in Files)' },
	{ keys: ['Ctrl', 'Shift', 'M'], label: 'Manage locations' },
	{ keys: ['Ctrl', '1…8'], label: 'Jump to Overview through Settings' },
	{ keys: ['Alt', '1…8'], label: 'Same page jump with the other hand' },
	{ keys: ['Ctrl', 'A'], label: 'Select every file in the current folder' },
	{ keys: ['Ctrl', 'C'], label: 'Copy the selected files' },
	{ keys: ['Ctrl', 'X'], label: 'Cut the selected files' },
	{ keys: ['Ctrl', 'V'], label: 'Paste into the current folder' },
	{ keys: ['Ctrl', 'U'], label: 'Upload files to the current folder' },
	{ keys: ['F2'], label: 'Rename the single selected item' },
	{ keys: ['Enter'], label: 'Open the selected folder or preview' },
	{ keys: ['Backspace'], label: 'Go up one folder' },
	{ keys: ['Delete'], label: 'Delete the selection' },
	{ keys: ['Esc'], label: 'Close a dialog or clear the selection' },
	{ keys: ['Ctrl', 'Click'], label: 'Add or remove one item from the selection' },
	{ keys: ['Shift', 'Click'], label: 'Select a range of items' },
	{ keys: ['Ctrl', 'Drag'], label: 'Copy instead of move inside Files' },
	{ keys: ['Grip', 'Drag'], label: 'Export a copy to Explorer' },
	{ keys: ['Drop'], label: 'Import files or folders from Explorer' }
];

const MAINTENANCE_ACTIONS: {
	action: MaintenanceAction;
	label: string;
	description: string;
	sizeKey?: string;
	danger?: boolean;
	confirm?: string;
}[] = [
	{
		action: 'thumbnails',
		label: 'Thumbnail cache',
		description: 'Image, video and PDF previews. They rebuild as you browse.',
		sizeKey: 'thumbs'
	},
	{
		action: 'indexes',
		label: 'Search indexes',
		description: 'Names, sizes and dates for every location. Locations stay configured.',
		sizeKey: 'index',
		danger: true,
		confirm:
			'This empties the search index for every location. Global search and duplicate scans stay empty until you index again.'
	},
	{
		action: 'temp',
		label: 'Temporary workspace',
		description: 'Preview copies, editor drafts and files staged for drag and drop.',
		sizeKey: 'temp'
	},
	{
		action: 'rcloneCache',
		label: 'rclone VFS cache',
		description: 'Streamed chunks cached by mounts and transfers.',
		sizeKey: 'rclone'
	},
	{
		action: 'transfers',
		label: 'Transfer history',
		description: 'Finished and failed jobs in the Transfers page. Files are untouched.'
	},
	{
		action: 'session',
		label: 'Browser cache & crashes',
		description: 'Electron session cache, shader cache and crash reports.',
		danger: true,
		confirm: 'Clear the local Chromium cache and crash reports? Sign-in tokens live in rclone.conf and are not affected.'
	},
	{
		action: 'registry',
		label: 'Registry entries',
		description: 'Open-with verbs and the startup entry created by Windows integration.',
		danger: true,
		confirm: 'Remove every CloudDock registry key and the startup entry from HKCU? The Send To shortcut is removed separately.'
	},
	{
		action: 'shortcuts',
		label: 'Send To shortcut',
		description: 'The Windows Send To link used for right-click uploads.',
		danger: true,
		confirm: 'Remove the CloudDock Send To shortcut? Right-click “Send to” stops working until you enable it again.'
	},
	{
		action: 'recent',
		label: 'Jump-list recents',
		description: 'Files Windows listed under CloudDock on the taskbar.',
		danger: true,
		confirm: 'Clear the Windows recent-documents list for CloudDock? Nothing on disk is deleted.'
	},
	{
		action: 'windowState',
		label: 'Floating dock position',
		description: 'Reset the dock to the bottom-right corner and expand it.'
	}
];

function NumberSetting({
	label,
	hint,
	value,
	min,
	max,
	step = 1,
	suffix,
	onChange
}: {
	label: string;
	hint?: string;
	value: number;
	min: number;
	max: number;
	step?: number;
	suffix?: string;
	onChange: (value: number) => void;
}) {
	const [draft, setDraft] = useState(String(value));

	useEffect(() => {
		setDraft(String(value));
	}, [value]);

	const commit = () => {
		const parsed = Number(draft);
		if (!Number.isFinite(parsed)) {
			setDraft(String(value));
			return;
		}
		const next = Math.max(min, Math.min(max, parsed));
		setDraft(String(next));
		if (next !== value) onChange(next);
	};

	return (
		<label className="field compact">
			<span>{label}</span>
			<div className="number-with-suffix">
				<input
					type="number"
					min={min}
					max={max}
					step={step}
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					onBlur={commit}
					onKeyDown={(event) => {
						if (event.key === 'Enter') event.currentTarget.blur();
					}}
				/>
				{suffix ? <span className="number-suffix">{suffix}</span> : null}
			</div>
			{hint ? <small>{hint}</small> : null}
		</label>
	);
}

function TextSetting({
	label,
	hint,
	value,
	placeholder,
	maxLength = 80,
	onCommit
}: {
	label: string;
	hint?: string;
	value: string;
	placeholder?: string;
	maxLength?: number;
	onCommit: (value: string) => void;
}) {
	const [draft, setDraft] = useState(value);

	useEffect(() => {
		setDraft(value);
	}, [value]);

	const commit = () => {
		const next = draft.trim();
		if (!next) {
			setDraft(value);
			return;
		}
		if (next !== value) onCommit(next);
	};

	return (
		<label className="field compact">
			<span>{label}</span>
			<input
				value={draft}
				onChange={(event) => setDraft(event.target.value)}
				onBlur={commit}
				onKeyDown={(event) => {
					if (event.key === 'Enter') event.currentTarget.blur();
				}}
				placeholder={placeholder}
				maxLength={maxLength}
				spellCheck={false}
			/>
			{hint ? <small>{hint}</small> : null}
		</label>
	);
}

function RangeRow({
	label,
	hint,
	value,
	min,
	max,
	step = 1,
	suffix,
	onChange
}: {
	label: string;
	hint?: string;
	value: number;
	min: number;
	max: number;
	step?: number;
	suffix: string;
	onChange: (value: number) => void;
}) {
	return (
		<label className="slider-row">
			<span className="slider-copy">
				<strong>{label}</strong>
				{hint ? <small>{hint}</small> : null}
			</span>
			<span className="slider-control">
				<input
					type="range"
					min={min}
					max={max}
					step={step}
					value={value}
					onChange={(event) => onChange(Number(event.target.value))}
				/>
				<code>
					{value}
					{suffix}
				</code>
			</span>
		</label>
	);
}

export function SettingsPage() {
	const settings = useApp((state) => state.settings);
	const saveSettings = useApp((state) => state.saveSettings);
	const loadSettings = useApp((state) => state.loadSettings);
	const engine = useApp((state) => state.engine);
	const loadEngine = useApp((state) => state.loadEngine);
	const pushToast = useApp((state) => state.pushToast);
	const setPage = useApp((state) => state.setPage);
	const setTutorialOpen = useApp((state) => state.setTutorialOpen);
	const setSourceManagerId = useApp((state) => state.setSourceManagerId);
	const [newExclude, setNewExclude] = useState('');
	const [downloading, setDownloading] = useState(false);
	const [testing, setTesting] = useState(false);
	const [clearingCache, setClearingCache] = useState(false);
	const [confirmPurge, setConfirmPurge] = useState(false);
	const [purging, setPurging] = useState(false);
	const [timedOut, setTimedOut] = useState(false);
	const [backupInfo, setBackupInfo] = useState<BackupInfo | null>(null);
	const [backupBusy, setBackupBusy] = useState<'data' | 'full' | 'restore' | null>(null);
	const [confirmRestore, setConfirmRestore] = useState(false);
	const [lastBackup, setLastBackup] = useState<{ path: string; bytes: number } | null>(null);
	const [maintenanceInfo, setMaintenanceInfo] = useState<MaintenanceInfo | null>(null);
	const [busyAction, setBusyAction] = useState<MaintenanceAction | null>(null);
	const [pendingAction, setPendingAction] = useState<MaintenanceAction | null>(null);
	const [browsers, setBrowsers] = useState<BrowserInfo[]>([]);
	const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
	const [newProfileName, setNewProfileName] = useState('');
	const [security, setSecurity] = useState<SecurityStatus | null>(null);
	const [securityProgress, setSecurityProgress] = useState<SecurityProgress | null>(null);
	const [securityBusy, setSecurityBusy] = useState<'enable' | 'disable' | 'change' | 'lock' | null>(null);
	const [securityError, setSecurityError] = useState('');
	const [lockPassword, setLockPassword] = useState('');
	const [lockConfirm, setLockConfirm] = useState('');
	const [lockEncryptThumbs, setLockEncryptThumbs] = useState(true);
	const [oldPassword, setOldPassword] = useState('');
	const [newPassword, setNewPassword] = useState('');
	const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
	const [disablePassword, setDisablePassword] = useState('');
	const [shellStatus, setShellStatus] = useState<ShellIntegrationStatus | null>(null);
	const [shellBusy, setShellBusy] = useState(false);
	const [aboutOpen, setAboutOpen] = useState(false);

	useEffect(() => {
		if (!engine) void loadEngine();
		void refreshBackupInfo();
		void refreshMaintenanceInfo();
		void refreshBrowsers();
		void refreshProfiles();
		void refreshSecurity();
		void refreshShellStatus();
	}, []);

	useEffect(() => {
		const offSecurity = api.events.onSecurity((next) => setSecurity(next));
		const offProgress = api.events.onSecurityProgress((next) => {
			setSecurityProgress(next);
			if (next.done) void refreshSecurity();
		});
		return () => {
			offSecurity();
			offProgress();
		};
	}, []);

	useEffect(() => {
		const timer = setTimeout(() => setTimedOut(true), 10000);
		return () => clearTimeout(timer);
	}, []);

	async function refreshBackupInfo() {
		try {
			setBackupInfo(await api.backup.info());
		} catch {
			/* backup info is non-critical */
		}
	}

	async function refreshMaintenanceInfo() {
		try {
			setMaintenanceInfo(await api.maintenance.info());
		} catch {
			/* maintenance info is non-critical */
		}
	}

	async function refreshBrowsers(force = false) {
		try {
			setBrowsers(await api.app.browsers(force));
		} catch {
			setBrowsers([]);
		}
	}

	async function refreshProfiles() {
		try {
			setProfiles(await api.app.browserProfiles());
		} catch {
			setProfiles([]);
		}
	}

	async function refreshSecurity() {
		try {
			const status = await api.security.status();
			setSecurity(status);
			setLockEncryptThumbs(status.encryptThumbnails);
		} catch {
			setSecurity(null);
		}
	}

	const enableLock = async () => {
		setSecurityError('');
		if (lockPassword.length < 8) {
			setSecurityError('Use at least 8 characters for the master password.');
			return;
		}
		if (lockPassword !== lockConfirm) {
			setSecurityError('The two passwords do not match.');
			return;
		}
		setSecurityBusy('enable');
		try {
			const next = await api.security.enable(lockPassword, {
				encryptThumbnails: lockEncryptThumbs
			});
			setSecurity(next);
			setLockPassword('');
			setLockConfirm('');
			await loadSettings();
			pushToast('success', 'App lock is on. CloudDock data is now encrypted at rest.');
		} catch (error) {
			setSecurityError(errorMessage(error));
		} finally {
			setSecurityBusy(null);
		}
	};

	const disableLock = async () => {
		setSecurityError('');
		setSecurityBusy('disable');
		try {
			const next = await api.security.disable(disablePassword);
			setSecurity(next);
			setDisablePassword('');
			pushToast('success', 'App lock is off. Data is stored unencrypted again.');
		} catch (error) {
			setSecurityError(errorMessage(error));
		} finally {
			setSecurityBusy(null);
		}
	};

	const changeLockPassword = async () => {
		setSecurityError('');
		if (newPassword.length < 8) {
			setSecurityError('Use at least 8 characters for the new password.');
			return;
		}
		if (newPassword !== newPasswordConfirm) {
			setSecurityError('The new passwords do not match.');
			return;
		}
		setSecurityBusy('change');
		try {
			const next = await api.security.changePassword(oldPassword, newPassword);
			setSecurity(next);
			setOldPassword('');
			setNewPassword('');
			setNewPasswordConfirm('');
			pushToast('success', 'Master password changed.');
		} catch (error) {
			setSecurityError(errorMessage(error));
		} finally {
			setSecurityBusy(null);
		}
	};

	const lockNow = async () => {
		setSecurityError('');
		setSecurityBusy('lock');
		try {
			const next = await api.security.lockNow();
			setSecurity(next);
		} catch (error) {
			setSecurityError(errorMessage(error));
			setSecurityBusy(null);
		}
	};

	const addProfile = async () => {
		const name = newProfileName.trim();
		if (!name) return;
		try {
			const profile = await api.app.addBrowserProfile(name);
			await refreshProfiles();
			await saveSettings({ browserProfile: profile.id });
			setNewProfileName('');
			pushToast('success', `Browser profile “${profile.name}” created.`);
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const removeProfile = async (id: string) => {
		try {
			const list = await api.app.removeBrowserProfile(id);
			setProfiles(list);
			if (settings?.browserProfile === id) await saveSettings({ browserProfile: 'default' });
			pushToast('success', 'Browser profile removed.');
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	async function refreshShellStatus() {
		try {
			setShellStatus(await api.app.shellIntegration());
		} catch {
			setShellStatus(null);
		}
	}

	const download = async () => {
		setDownloading(true);
		try {
			await api.settings.downloadRclone();
			await loadEngine();
			pushToast('success', 'Cloud engine installed');
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setDownloading(false);
		}
	};

	const chooseBinary = async () => {
		try {
			const file = await api.settings.pickFile([{ name: 'Executables', extensions: ['exe'] }]);
			if (!file) return;
			await saveSettings({ rclonePath: file });
			await loadEngine();
			pushToast('success', 'Cloud engine path updated');
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const testEngine = async () => {
		setTesting(true);
		try {
			await loadEngine();
			pushToast('success', 'Engine check complete');
		} finally {
			setTesting(false);
		}
	};

	const installWinFsp = async () => {
		try {
			await api.mounts.installWinFsp();
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const addExclude = async () => {
		const value = newExclude.trim();
		if (!value || !settings) return;
		if (settings.excludes.includes(value)) {
			setNewExclude('');
			return;
		}
		await saveSettings({ excludes: [...settings.excludes, value] });
		setNewExclude('');
	};

	const removeExclude = async (value: string) => {
		if (!settings) return;
		await saveSettings({ excludes: settings.excludes.filter((item) => item !== value) });
	};

	const createBackup = async () => {
		setBackupBusy('data');
		try {
			const result = await api.backup.create();
			if (!result) return;
			setLastBackup({ path: result.path, bytes: result.bytes });
			pushToast('success', `Backup saved · ${formatBytes(result.bytes)} · ${result.entries} entries`);
			await refreshBackupInfo();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setBackupBusy(null);
		}
	};

	const createFullBackup = async () => {
		setBackupBusy('full');
		try {
			const result = await api.backup.createFull();
			if (!result) return;
			setLastBackup({ path: result.path, bytes: result.bytes });
			pushToast('success', `Transfer package saved · ${formatBytes(result.bytes)}`);
			await refreshBackupInfo();
		} catch (error) {
			pushToast(
				'error',
				`${errorMessage(error)} Full packages are created by the installed or portable build, not by the dev server.`
			);
		} finally {
			setBackupBusy(null);
		}
	};

	const restoreBackup = async () => {
		setBackupBusy('restore');
		try {
			const result = await api.backup.restore();
			if (!result) {
				setConfirmRestore(false);
				return;
			}
			setConfirmRestore(false);
			pushToast('success', 'Backup restored. CloudDock is restarting…');
		} catch (error) {
			pushToast('error', errorMessage(error));
			setConfirmRestore(false);
		} finally {
			setBackupBusy(null);
		}
	};

	const clearCache = async () => {
		setClearingCache(true);
		try {
			await api.maintenance.clearCache();
			pushToast('success', 'Caches cleared. Thumbnails rebuild automatically as you browse.');
			await refreshMaintenanceInfo();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setClearingCache(false);
		}
	};

	const runMaintenance = async (action: MaintenanceAction) => {
		setBusyAction(action);
		try {
			const result = await api.maintenance.run(action);
			pushToast(
				'success',
				result.freedBytes
					? `${result.message} Freed ${formatBytes(result.freedBytes)}.`
					: result.message
			);
			await refreshMaintenanceInfo();
			await refreshShellStatus();
			await loadSettings();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setBusyAction(null);
			setPendingAction(null);
		}
	};

	const purge = async () => {
		setPurging(true);
		try {
			await api.maintenance.purge();
			pushToast('info', 'All traces removed. CloudDock is restarting with a clean profile.');
		} catch (error) {
			pushToast('error', errorMessage(error));
			setPurging(false);
			setConfirmPurge(false);
		}
	};

	const chooseBrowser = async () => {
		try {
			const file = await api.app.pickBrowser();
			if (file) {
				await saveSettings({ oauthBrowser: file });
				await refreshBrowsers();
				pushToast('success', 'Browser saved for OAuth sign-in');
			}
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const updateShell = async (patch: { sendTo?: boolean; openWith?: boolean }) => {
		setShellBusy(true);
		try {
			const status = await api.app.setShellIntegration(patch);
			setShellStatus(status);
			await loadSettings();
		} catch (error) {
			pushToast('error', errorMessage(error));
			await refreshShellStatus();
		} finally {
			setShellBusy(false);
		}
	};

	if (!settings) {
		return (
			<div className="page">
				<div className="page-heading">
					<div>
						<h2>Settings</h2>
						<p>Loading configuration…</p>
					</div>
				</div>
				<div className="panel settings-loading">
					<Spinner size={20} />
					<span>Reading settings…</span>
				</div>
			</div>
		);
	}

	const pendingDefinition = pendingAction
		? MAINTENANCE_ACTIONS.find((item) => item.action === pendingAction)
		: null;
	const browserName = settings.oauthBrowser
		? browsers.find((browser) => browser.path === settings.oauthBrowser)?.name ?? 'Custom browser'
		: 'No browser chosen';
	const profileName =
		profiles.find((profile) => profile.id === settings.browserProfile)?.name ?? 'Default profile';
	const floatingColor = settings.floatingColor || settings.accent;

	return (
		<div className="page settings-page" data-tour="page-settings">
			<div className="page-heading">
				<div>
					<h2>Settings</h2>
					<p>Everything is stored on this machine. No account, no telemetry, no background service.</p>
				</div>
				<div className="heading-actions">
					<Badge tone="green">
						<Shield size={11} /> Local-first
					</Badge>
					<Badge tone="cloud">
						<Cloud size={11} /> {PROVIDERS.length} providers
					</Badge>
				</div>
			</div>

			<div className="settings-grid">
				<section className="panel settings-card">
					<div className="settings-head">
						<div className="settings-icon violet">
							<Cloud size={18} />
						</div>
						<div>
							<h3>Cloud engine</h3>
							<p>rclone-extra powers every cloud backend and drive mount.</p>
						</div>
						<Badge tone={engine?.rclone.available ? 'green' : 'amber'}>
							{engine?.rclone.available ? 'Ready' : 'Not installed'}
						</Badge>
					</div>
					<div className="settings-body">
						<div className="kv-row">
							<span>Status</span>
							<strong>{engine?.rclone.available ? engine.rclone.version : 'Not detected'}</strong>
						</div>
						<div className="kv-row">
							<span>Edition</span>
							<strong>rclone-extra 1.76.0 · 75 backends</strong>
						</div>
						{engine?.rclone.path ? (
							<div className="kv-row">
								<span>Binary</span>
								<code className="truncate" title={engine.rclone.path}>
									{engine.rclone.path}
								</code>
							</div>
						) : null}
						<div className="kv-row">
							<span>Config</span>
							<code className="truncate" title={engine?.dataDir ? `${engine.dataDir}\\rclone\\rclone.conf` : undefined}>
								{engine?.dataDir ? `${engine.dataDir}\\rclone\\rclone.conf` : 'CloudDockData\\rclone\\rclone.conf'}
							</code>
						</div>
						<div className="settings-actions">
							<button className="btn primary small" onClick={download} disabled={downloading}>
								{downloading ? <Spinner size={14} /> : <Download size={14} />}
								{downloading ? 'Downloading…' : engine?.rclone.available ? 'Reinstall / update' : 'Download engine'}
							</button>
							<button className="btn ghost small" onClick={chooseBinary}>
								<Terminal size={14} /> Use existing rclone.exe
							</button>
							<button className="btn ghost small" onClick={testEngine} disabled={testing}>
								{testing ? <Spinner size={14} /> : <RefreshCw size={14} />} Re-check
							</button>
						</div>
						{!engine?.rclone.available && timedOut ? (
							<p className="form-note">
								No cloud engine found. The bundled build ships with rclone-extra; a development build can download it
								once (~70 MB) and works offline afterwards.
							</p>
						) : null}
					</div>
				</section>

				<section className="panel settings-card">
					<div className="settings-head">
						<div className="settings-icon amber">
							<Palette size={18} />
						</div>
						<div>
							<h3>Appearance</h3>
							<p>Full control lives in Customize — theme, type, density and CSS.</p>
						</div>
						<span className="badge">{THEME_LABEL[settings.theme] ?? settings.theme}</span>
					</div>
					<div className="settings-body">
						<div className="appearance-summary">
							<div className="appearance-swatches">
								<span style={{ background: settings.accent }} />
								<span style={{ background: 'var(--app-box)' }} />
								<span style={{ background: 'var(--sidebar)' }} />
								<span style={{ background: 'var(--ink)' }} />
							</div>
							<div>
								<strong>
									{THEME_LABEL[settings.theme] ?? settings.theme} · {settings.density}
								</strong>
								<span>
									{settings.fontSize}px base · {settings.radius}px radius · {settings.cardStyle} panels
								</span>
							</div>
							<button className="btn ghost small" onClick={() => setPage('customize')}>
								<SlidersHorizontal size={14} /> Open Customize
							</button>
						</div>
						<div className="accent-row">
							{ACCENTS.map((color) => (
								<button
									key={color}
									className={`accent-swatch ${settings.accent === color ? 'active' : ''}`}
									style={{ background: color }}
									onClick={() => saveSettings({ accent: color })}
									aria-label={`Accent ${color}`}
								>
									{settings.accent === color ? <CheckCircle2 size={15} /> : null}
								</button>
							))}
							<label className="accent-picker inline">
								<input
									type="color"
									value={settings.accent}
									onChange={(event) => saveSettings({ accent: event.target.value })}
								/>
								<code>{settings.accent.toUpperCase()}</code>
							</label>
						</div>
					</div>
				</section>

				<section className="panel settings-card span-2 floating-settings-card">
					<div className="settings-head">
						<div className="settings-icon cyan">
							<Monitor size={18} />
						</div>
						<div>
							<h3>Floating transfers &amp; notifications</h3>
							<p>
								The dock follows you across every page and floats above other apps while CloudDock is
								minimized. Notifications mirror the same progress.
							</p>
						</div>
						<Badge tone={settings.floatingTransfers ? 'green' : 'default'}>
							{settings.floatingTransfers ? 'Dock on' : 'Dock off'}
						</Badge>
					</div>
					<div className="settings-body">
						<div className="settings-columns">
							<div className="settings-column">
								<div className="settings-subhead">
									<Monitor size={14} /> Floating transfer dock
								</div>
								<div className="setting-row">
									<div>
										<strong>Show the floating dock</strong>
										<span>Top-most progress panel while transfers run, even when CloudDock is minimized.</span>
									</div>
									<Toggle
										checked={settings.floatingTransfers}
										onChange={(value) => saveSettings({ floatingTransfers: value })}
									/>
								</div>
								<div className="setting-row">
									<div>
										<strong>Auto-hide when idle</strong>
										<span>Disappears after the queue finishes instead of showing "all done".</span>
									</div>
									<Toggle
										checked={settings.floatingAutoHide}
										onChange={(value) => saveSettings({ floatingAutoHide: value })}
									/>
								</div>
								<div className="setting-row">
									<div>
										<strong>Show Explorer drive activity</strong>
										<span>
											Live Windows-copy style progress for files copied, moved, pasted or uploaded
											through a mounted cloud drive.
										</span>
									</div>
									<Toggle
										checked={settings.mountActivityDock}
										onChange={(value) => saveSettings({ mountActivityDock: value })}
									/>
								</div>
								<div className="setting-row">
									<div>
										<strong>Keep running when the window closes</strong>
										<span>
											Closing the window leaves CloudDock in the notification area. Uploads, indexing and
											mounted drives keep working; use the tray icon to reopen or quit.
										</span>
									</div>
									<Toggle
										checked={settings.backgroundMode}
										onChange={(value) => saveSettings({ backgroundMode: value })}
									/>
								</div>
								<RangeRow
									label="Dock ball size"
									hint="Collapsed progress ball diameter. The default is deliberately readable."
									value={settings.floatingSize}
									min={88}
									max={190}
									suffix="px"
									onChange={(value) => saveSettings({ floatingSize: value })}
								/>
								<RangeRow
									label="Expanded panel width"
									hint="Set 0 to size the panel automatically from the ball."
									value={settings.floatingWidth}
									min={0}
									max={620}
									step={10}
									suffix="px"
									onChange={(value) => saveSettings({ floatingWidth: value })}
								/>
								<RangeRow
									label="Dock text size"
									hint="Scales every label, percentage and file row in the floating dock."
									value={settings.floatingFontScale}
									min={85}
									max={150}
									suffix="%"
									onChange={(value) => saveSettings({ floatingFontScale: value })}
								/>
								<RangeRow
									label="Corner radius"
									value={settings.floatingRadius}
									min={10}
									max={32}
									suffix="px"
									onChange={(value) => saveSettings({ floatingRadius: value })}
								/>
								<label className="field compact">
									<span>Dock spacing</span>
									<select
										value={settings.floatingDensity}
										onChange={(event) =>
											saveSettings({
												floatingDensity: event.target.value as typeof settings.floatingDensity
											})
										}
									>
										<option value="compact">Compact — more rows, less padding</option>
										<option value="cozy">Cozy — the default balance</option>
										<option value="roomy">Roomy — larger touch targets</option>
									</select>
								</label>
								<RangeRow
									label="Dock opacity"
									value={settings.floatingOpacity}
									min={40}
									max={100}
									suffix="%"
									onChange={(value) => saveSettings({ floatingOpacity: value })}
								/>
								<label className="field compact">
									<span>Dock accent</span>
									<div className="accent-picker inline">
										<input
											type="color"
											value={floatingColor}
											onChange={(event) => saveSettings({ floatingColor: event.target.value })}
										/>
										<code>{floatingColor.toUpperCase()}</code>
										{settings.floatingColor ? (
											<button className="link-btn" onClick={() => saveSettings({ floatingColor: '' })}>
												Use app accent
											</button>
										) : (
											<span className="muted tiny">Following the app accent</span>
										)}
									</div>
								</label>
								<div className="check-grid">
									<label className="check-row compact">
										<input
											type="checkbox"
											checked={settings.floatingShowSpeed}
											onChange={(event) => saveSettings({ floatingShowSpeed: event.target.checked })}
										/>
										<span>Show transfer speed</span>
									</label>
									<label className="check-row compact">
										<input
											type="checkbox"
											checked={settings.floatingShowEta}
											onChange={(event) => saveSettings({ floatingShowEta: event.target.checked })}
										/>
										<span>Show time remaining</span>
									</label>
									<label className="check-row compact">
										<input
											type="checkbox"
											checked={settings.floatingShowFiles}
											onChange={(event) => saveSettings({ floatingShowFiles: event.target.checked })}
										/>
										<span>Show file counts</span>
									</label>
								</div>
								<div className="settings-actions">
									<button
										className="btn ghost small"
										onClick={() =>
											saveSettings({
												floatingX: -1,
												floatingY: -1,
												floatingScreenX: -1,
												floatingScreenY: -1,
												floatingMinimized: false
											})
										}
									>
										<RotateCcw size={13} /> Reset dock position
									</button>
									<button
										className="btn ghost small"
										onClick={() => setPage('transfers')}
									>
										<ArrowUpRight size={13} /> Open Transfers
									</button>
								</div>
								<p className="form-note">
									Drag the dock from its header or the round ball; its position, size, spacing and
									colour persist in <code>config.json</code>. The detail view names each phase:
									writing to the local cache, queued for upload, uploading to the provider, then
									finishing.
								</p>
							</div>

							<div className="settings-column">
								<div className="settings-subhead">
									<Bell size={14} /> Windows notifications
								</div>
								<div className="setting-row">
									<div>
										<strong>Live transfer notifications</strong>
										<span>Native Windows toasts, even when CloudDock is minimized or behind other windows.</span>
									</div>
									<Toggle
										checked={settings.notifications}
										onChange={(value) => saveSettings({ notifications: value })}
									/>
								</div>
								<div className="check-grid">
									<label className="check-row compact">
										<input
											type="checkbox"
											checked={settings.notifyStart}
											onChange={(event) => saveSettings({ notifyStart: event.target.checked })}
										/>
										<span>When a transfer starts</span>
									</label>
									<label className="check-row compact">
										<input
											type="checkbox"
											checked={settings.notifyComplete}
											onChange={(event) => saveSettings({ notifyComplete: event.target.checked })}
										/>
										<span>When it completes</span>
									</label>
									<label className="check-row compact">
										<input
											type="checkbox"
											checked={settings.notifyErrors}
											onChange={(event) => saveSettings({ notifyErrors: event.target.checked })}
										/>
										<span>When it fails</span>
									</label>
									<label className="check-row compact">
										<input
											type="checkbox"
											checked={settings.notifyProgress}
											onChange={(event) => saveSettings({ notifyProgress: event.target.checked })}
										/>
										<span>Progress updates</span>
									</label>
									<label className="check-row compact">
										<input
											type="checkbox"
											checked={settings.notifySound}
											onChange={(event) => saveSettings({ notifySound: event.target.checked })}
										/>
										<span>Play the Windows notification sound</span>
									</label>
									<label className="check-row compact">
										<input
											type="checkbox"
											checked={settings.notifyFoldersOnly}
											onChange={(event) => saveSettings({ notifyFoldersOnly: event.target.checked })}
										/>
										<span>Only notify for folder jobs (quieter)</span>
									</label>
								</div>
								<NumberSetting
									label="Progress notification step"
									hint="Show a toast at every N percent. Lower is noisier."
									value={settings.notifyProgressStep}
									min={5}
									max={100}
									step={5}
									suffix="%"
									onChange={(value) => saveSettings({ notifyProgressStep: value })}
								/>
								<p className="form-note">
									Notifications never include credentials or provider tokens. Each toast lists the file name,
									provider and result; content can be limited to folders above.
								</p>
							</div>
						</div>
					</div>
				</section>

				<section className="panel settings-card span-2" data-tour="settings-browsers">
					<div className="settings-head">
						<div className="settings-icon green">
							<Globe size={18} />
						</div>
						<div>
							<h3>Browser sign-in</h3>
							<p>Choose CloudDock’s own browser or any installed PC browser. Google prefers an external one.</p>
						</div>
						<Badge tone="cloud">
							{settings.oauthBrowserMode === 'external' ? browserName : `Built-in · ${profileName}`}
						</Badge>
					</div>
					<div className="settings-body">
						<div className="callout">
							<Shield size={16} />
							<div>
								<strong>You choose the sign-in window</strong>
								<span>
									CloudDock starts a local rclone listener on <code>127.0.0.1</code> and waits. The built-in
									browser keeps its own profile per account; an installed Chrome or Edge avoids Google’s
									“this browser may not be secure” rejection. Nothing opens until you start a sign-in.
								</span>
							</div>
						</div>
						<div className="settings-columns">
							<div className="settings-column">
								<label className="field compact">
									<span>Open sign-in links in</span>
									<select
										value={settings.oauthBrowserMode}
										onChange={(event) =>
											saveSettings({
												oauthBrowserMode:
													event.target.value === 'external' ? 'external' : 'builtin'
											})
										}
									>
										<option value="builtin">CloudDock built-in browser</option>
										<option value="external">An installed PC browser</option>
									</select>
									<small>
										{settings.oauthBrowserMode === 'external'
											? 'Chrome, Edge and portable browsers work with every provider, including Google.'
											: 'Convenient and self-contained. Google Drive may still require an external browser.'}
									</small>
								</label>
								{settings.oauthBrowserMode === 'external' ? (
									<>
										<label className="field compact">
											<span>Preferred browser</span>
											<select
												value={settings.oauthBrowser}
												onChange={(event) => saveSettings({ oauthBrowser: event.target.value })}
											>
												<option value="" disabled>
													Choose a browser executable…
												</option>
												{browsers.map((browser) => (
													<option key={browser.path} value={browser.path}>
														{browser.name}
														{browser.portable ? ' (portable)' : ''}
													</option>
												))}
												{settings.oauthBrowser &&
												!browsers.some((browser) => browser.path === settings.oauthBrowser) ? (
													<option value={settings.oauthBrowser}>{settings.oauthBrowser}</option>
												) : null}
											</select>
											<small>
												{browsers.length} browser{browsers.length === 1 ? '' : 's'} detected, including
												portable builds.
											</small>
										</label>
										<div className="settings-actions">
											<button className="btn ghost small" onClick={() => void refreshBrowsers(true)}>
												<RefreshCw size={13} /> Re-scan browsers
											</button>
											<button className="btn ghost small" onClick={() => void chooseBrowser()}>
												<FolderOpen size={13} /> Choose an .exe…
											</button>
										</div>
									</>
								) : (
									<>
										<label className="field compact">
											<span>Browser profile</span>
											<select
												value={settings.browserProfile}
												onChange={(event) => saveSettings({ browserProfile: event.target.value })}
											>
												{profiles.map((profile) => (
													<option key={profile.id} value={profile.id}>
														{profile.name}
													</option>
												))}
											</select>
											<small>
												Each profile has separate cookies and sign-in state, so two accounts for the
												same provider never mix.
											</small>
										</label>
										<div className="settings-actions">
											<input
												className="search-input"
												value={newProfileName}
												onChange={(event) => setNewProfileName(event.target.value)}
												placeholder="New profile name"
											/>
											<button
												className="btn ghost small"
												onClick={() => void addProfile()}
												disabled={!newProfileName.trim()}
											>
												<Plus size={13} /> Add profile
											</button>
											{settings.browserProfile !== 'default' ? (
												<button
													className="btn ghost small"
													onClick={() => void removeProfile(settings.browserProfile)}
													title="Delete this profile and its stored cookies"
												>
													<Trash2 size={13} /> Remove
												</button>
											) : null}
										</div>
									</>
								)}
								<div className="setting-row">
									<div>
										<strong>Copy the authorization link automatically</strong>
										<span>Puts the URL on the clipboard as soon as the listener is ready.</span>
									</div>
									<Toggle
										checked={settings.oauthCopyLink}
										onChange={(value) => saveSettings({ oauthCopyLink: value })}
									/>
								</div>
							</div>
							<div className="settings-column">
								<NumberSetting
									label="Sign-in timeout"
									hint="Give up waiting for the redirect after this long. The link stays copyable."
									value={settings.oauthTimeoutMinutes}
									min={2}
									max={60}
									suffix=" min"
									onChange={(value) => saveSettings({ oauthTimeoutMinutes: value })}
								/>
								<NumberSetting
									label="Local callback port"
									hint="Must match the redirect URI registered with the provider. 53682 is the rclone default."
									value={settings.oauthPreferredPort}
									min={1024}
									max={65535}
									onChange={(value) => saveSettings({ oauthPreferredPort: value })}
								/>
								<p className="form-note">
									If the redirect shows “site can’t be reached”, paste the full address from the browser into the
									sign-in panel — CloudDock reads the code and state itself. External-provider conflicts are avoided
									because nothing else is listening on this port.
								</p>
							</div>
						</div>
					</div>
				</section>

				<section className="panel settings-card">
					<div className="settings-head">
						<div className="settings-icon pink">
							<Power size={18} />
						</div>
						<div>
							<h3>Windows integration</h3>
							<p>Explicit opt-in. Per-user HKCU keys and one Send To shortcut.</p>
						</div>
						<Badge tone={settings.shellSendTo || settings.shellOpenWith ? 'green' : 'default'}>
							{settings.shellSendTo || settings.shellOpenWith ? 'Enabled' : 'Off'}
						</Badge>
					</div>
					<div className="settings-body">
						<div className="setting-row">
							<div>
								<strong>“Send to” shortcut</strong>
								<span>Right-click any file or folder → Send to → CloudDock, then choose a drive.</span>
							</div>
							<Toggle
								checked={settings.shellSendTo}
								disabled={shellBusy}
								onChange={(value) => void updateShell({ sendTo: value })}
							/>
						</div>
						<div className="setting-row">
							<div>
								<strong>“Open with” / upload verbs</strong>
								<span>Adds HKCU file, folder and drive verbs. No machine-wide changes.</span>
							</div>
							<Toggle
								checked={settings.shellOpenWith}
								disabled={shellBusy}
								onChange={(value) => void updateShell({ openWith: value })}
							/>
						</div>
						<div className="setting-row">
							<div>
								<strong>Clipboard context menu</strong>
								<span>Right-click Cut / Copy / Paste inside every CloudDock field, including password fields.</span>
							</div>
							<Toggle
								checked={settings.clipboardContextMenu}
								onChange={(value) => saveSettings({ clipboardContextMenu: value })}
							/>
						</div>
						<div className="setting-row">
							<div>
								<strong>Start with Windows</strong>
								<span>Adds a per-user startup entry. Development builds ignore this.</span>
							</div>
							<Toggle
								checked={settings.launchAtStartup}
								onChange={(value) => saveSettings({ launchAtStartup: value })}
							/>
						</div>
						{shellStatus?.sendToPath ? (
							<div className="kv-row">
								<span>Send To file</span>
								<code className="truncate" title={shellStatus.sendToPath}>
									{shellStatus.sendToPath}
								</code>
							</div>
						) : null}
						{shellStatus?.openWithKey ? (
							<div className="kv-row">
								<span>Registry verb</span>
								<code className="truncate" title={shellStatus.openWithKey}>
									{shellStatus.openWithKey}
								</code>
							</div>
						) : null}
						{shellBusy ? (
							<div className="source-scanning">
								<Spinner size={13} /> Updating Windows integration…
							</div>
						) : null}
						<p className="form-note">
							Every entry created here appears under Data &amp; maintenance, so you can remove it without leaving
							registry or Send To traces. Shell integration stays off until you turn it on.
						</p>
					</div>
				</section>

				<section className="panel settings-card">
					<div className="settings-head">
						<div className="settings-icon violet">
							<ShieldCheck size={18} />
						</div>
						<div>
							<h3>Encryption defaults</h3>
							<p>Optional rclone crypt. Plain uploads stay plain unless you ask.</p>
						</div>
					</div>
					<div className="settings-body">
						<div className="setting-row">
							<div>
								<strong>Preselect the vault for uploads</strong>
								<span>
									Only preselects the vault choice in the upload confirmation for locations with a vault. It
									never moves files on its own.
								</span>
							</div>
							<Toggle
								checked={settings.encryptUploadsByDefault}
								onChange={(value) => saveSettings({ encryptUploadsByDefault: value })}
							/>
						</div>
						<TextSetting
							label="Default vault folder"
							hint="Created inside each location. Hidden from normal index scans."
							value={settings.encryptionVaultName}
							placeholder="CloudDockVault"
							onCommit={(value) => saveSettings({ encryptionVaultName: value })}
						/>
						<div className="callout">
							<ShieldCheck size={16} />
							<div>
								<strong>Recognizable markers on your cloud</strong>
								<span>
									New vaults are stored as <code>YourVault_clouddockenc</code> and every encrypted
									file ends in <code>.clouddockenc</code>, for example{' '}
									<code>report.pdf.clouddockenc</code>. Encrypted folders use the same{' '}
									<code>_clouddockenc</code> suffix. CloudDock hides both markers in Files and shows
									the original names. Vaults created by older versions keep rclone's fully encrypted
									names and still work.
								</span>
							</div>
						</div>
						<div className="setting-row">
							<div>
								<strong>Warm large-icon view with thumbnails</strong>
								<span>
									Builds image, video and PDF previews in the background after a folder opens, so
									scrolling never waits for the provider.
								</span>
							</div>
							<Toggle
								checked={settings.thumbnailPrefetch}
								onChange={(value) => saveSettings({ thumbnailPrefetch: value })}
							/>
						</div>
						<div className="setting-row">
							<div>
								<strong>Encrypt cached thumbnails</strong>
								<span>
									Only applies while the app lock is on. The cache stays unreadable on disk and is
									decrypted in the background after you unlock.
								</span>
							</div>
							<Toggle
								checked={settings.encryptThumbnails}
								onChange={(value) => saveSettings({ encryptThumbnails: value })}
							/>
						</div>
						<p className="form-note">
							Files are encrypted on this PC before they leave it; the provider only sees ciphertext. Decryption
							happens only when you open or download. CloudDock stores a salted verifier, never the password.
						</p>
					</div>
				</section>

				<section className="panel settings-card span-2">
					<div className="settings-head">
						<div className="settings-icon amber">
							<LockKeyhole size={18} />
						</div>
						<div>
							<h3>App lock</h3>
							<p>A master password gate, with CloudDock data encrypted at rest while it is on.</p>
						</div>
						<Badge tone={security?.enabled ? 'green' : 'default'}>
							{security === null ? 'Checking…' : security.enabled ? 'On' : 'Off'}
						</Badge>
					</div>
					<div className="settings-body">
						{security === null ? (
							<div className="source-scanning">
								<Spinner size={13} /> Reading security status…
							</div>
						) : !security.enabled ? (
							<>
								<div className="callout">
									<Shield size={16} />
									<div>
										<strong>Nothing is encrypted until you turn this on</strong>
										<span>
											Turning the lock on encrypts settings, cloud logins, search indexes, thumbnails
											and built-in browser sessions with a key derived from your password. Files inside
											your clouds are unaffected unless you use a vault.
										</span>
									</div>
								</div>
								<div className="settings-columns">
									<div className="settings-column">
										<label className="field compact">
											<span>Master password</span>
											<input
												type="password"
												value={lockPassword}
												onChange={(event) => setLockPassword(event.target.value)}
												placeholder="At least 8 characters"
												autoComplete="new-password"
												disabled={securityBusy !== null}
											/>
										</label>
										<label className="field compact">
											<span>Repeat the password</span>
											<input
												type="password"
												value={lockConfirm}
												onChange={(event) => setLockConfirm(event.target.value)}
												placeholder="Type it again"
												autoComplete="new-password"
												disabled={securityBusy !== null}
											/>
										</label>
										<label className="check-row compact">
											<input
												type="checkbox"
												checked={lockEncryptThumbs}
												onChange={(event) => setLockEncryptThumbs(event.target.checked)}
												disabled={securityBusy !== null}
											/>
											<span>Encrypt thumbnails and cached previews too</span>
										</label>
									</div>
									<div className="settings-column">
										<p className="form-note">
											CloudDock cannot recover a lost master password. The only reset is to erase
											CloudDock data and start clean; files in your clouds are never deleted by that
											reset. The window is encrypted again when you lock it or quit the app.
										</p>
										<button
											className="btn primary"
											onClick={() => void enableLock()}
											disabled={
												securityBusy !== null || !lockPassword || lockPassword !== lockConfirm
											}
										>
											{securityBusy === 'enable' ? (
												<Spinner size={14} />
											) : (
												<LockKeyhole size={14} />
											)}
											{securityBusy === 'enable' ? 'Encrypting…' : 'Turn on app lock'}
										</button>
									</div>
								</div>
							</>
						) : (
							<>
								<div className="setting-row">
									<div>
										<strong>{security.locked ? 'Locked' : 'Unlocked for this session'}</strong>
										<span>
											Data folder: <code>{security.dataDir}</code>
										</span>
									</div>
									<div className="settings-actions">
										<button
											className="btn ghost small"
											onClick={() => void lockNow()}
											disabled={securityBusy !== null || security.locked}
										>
											{securityBusy === 'lock' ? <Spinner size={13} /> : <LockKeyhole size={13} />}
											Lock now
										</button>
									</div>
								</div>
								{security.busy || (securityProgress && securityProgress.progress < 100) ? (
									<div className="lock-progress">
										<div className="lock-progress-track">
											<span
												style={{
													width: `${Math.max(
														3,
														Math.min(
															100,
															securityProgress?.progress ?? security.progress
														)
													)}%`
												}}
											/>
										</div>
										<span>
											{securityProgress?.message || security.message || 'Encrypting data…'}
										</span>
									</div>
								) : null}
								<div className="settings-columns">
									<div className="settings-column">
										<div className="source-editor-heading">Change master password</div>
										<label className="field compact">
											<span>Current password</span>
											<input
												type="password"
												value={oldPassword}
												onChange={(event) => setOldPassword(event.target.value)}
												autoComplete="current-password"
												disabled={securityBusy !== null}
											/>
										</label>
										<label className="field compact">
											<span>New password</span>
											<input
												type="password"
												value={newPassword}
												onChange={(event) => setNewPassword(event.target.value)}
												autoComplete="new-password"
												disabled={securityBusy !== null}
											/>
										</label>
										<label className="field compact">
											<span>Repeat the new password</span>
											<input
												type="password"
												value={newPasswordConfirm}
												onChange={(event) => setNewPasswordConfirm(event.target.value)}
												autoComplete="new-password"
												disabled={securityBusy !== null}
											/>
										</label>
										<button
											className="btn ghost small"
											onClick={() => void changeLockPassword()}
											disabled={
												securityBusy !== null ||
												!oldPassword ||
												!newPassword ||
												newPassword !== newPasswordConfirm
											}
										>
											{securityBusy === 'change' ? <Spinner size={13} /> : <KeyRound size={13} />}
											Change password
										</button>
									</div>
									<div className="settings-column">
										<div className="source-editor-heading">Turn off app lock</div>
										<label className="field compact">
											<span>Confirm with the master password</span>
											<input
												type="password"
												value={disablePassword}
												onChange={(event) => setDisablePassword(event.target.value)}
												autoComplete="current-password"
												disabled={securityBusy !== null}
											/>
										</label>
										<button
											className="btn danger-soft small"
											onClick={() => void disableLock()}
											disabled={securityBusy !== null || !disablePassword}
										>
											{securityBusy === 'disable' ? (
												<Spinner size={13} />
											) : (
												<LockOpen size={13} />
											)}
											Turn off and decrypt data
										</button>
										<p className="form-note">
											Turning the lock off decrypts CloudDock data on disk. The encryption key is
											destroyed, so the lock cannot be re-enabled with the old password.
										</p>
									</div>
								</div>
							</>
						)}
						{securityError ? <div className="form-error">{securityError}</div> : null}
					</div>
				</section>

				<VaultManager />

				<section className="panel settings-card span-2">
					<div className="settings-head">
						<div className="settings-icon cyan">
							<FileText size={18} />
						</div>
						<div>
							<h3>Text &amp; code editor</h3>
							<p>Built into the preview window, with background re-upload.</p>
						</div>
					</div>
					<div className="settings-body">
						<div className="settings-columns">
							<div className="settings-column">
								<RangeRow
									label="Editor font size"
									value={settings.editorFontSize}
									min={9}
									max={32}
									suffix="px"
									onChange={(value) => saveSettings({ editorFontSize: value })}
								/>
								<label className="check-row compact">
									<input
										type="checkbox"
										checked={settings.editorWordWrap}
										onChange={(event) => saveSettings({ editorWordWrap: event.target.checked })}
									/>
									<span>Wrap long lines</span>
								</label>
								<label className="check-row compact">
									<input
										type="checkbox"
										checked={settings.editorLineNumbers}
										onChange={(event) => saveSettings({ editorLineNumbers: event.target.checked })}
									/>
									<span>Show line numbers</span>
								</label>
							</div>
							<div className="settings-column">
								<label className="check-row compact">
									<input
										type="checkbox"
										checked={settings.editorAutoSave}
										onChange={(event) => saveSettings({ editorAutoSave: event.target.checked })}
									/>
									<span>Save after a short pause (still uploads in the background)</span>
								</label>
								<p className="form-note">
									Edits are written to a temp file inside <code>CloudDockData\temp</code>, then uploaded back to the
									provider. Markdown, JSON, code and plain text open directly in the editor. Nothing is kept after you
									close the preview.
								</p>
								<div className="settings-actions">
									<button className="btn ghost small" onClick={() => setPage('files')}>
										<FolderOpen size={13} /> Open Files
									</button>
									<button className="btn ghost small" onClick={() => void runMaintenance('temp')}>
										<Trash2 size={13} /> Clear editor temp files
									</button>
								</div>
							</div>
						</div>
					</div>
				</section>

				<section className="panel settings-card span-2">
					<div className="settings-head">
						<div className="settings-icon pink">
							<SlidersHorizontal size={18} />
						</div>
						<div>
							<h3>Indexing &amp; safety</h3>
							<p>How much CloudDock scans, remembers and asks before deleting.</p>
						</div>
					</div>
					<div className="settings-body indexing-body">
						<div className="settings-columns">
							<div className="settings-column">
								<div className="setting-row">
									<div>
										<strong>Index new sources automatically</strong>
										<span>Start scanning as soon as a location is added.</span>
									</div>
									<Toggle checked={settings.autoIndex} onChange={(value) => saveSettings({ autoIndex: value })} />
								</div>
								<div className="setting-row">
									<div>
										<strong>Index at startup</strong>
										<span>Refresh each location in the background when CloudDock opens.</span>
									</div>
									<Toggle
										checked={settings.autoIndexOnStartup}
										onChange={(value) => saveSettings({ autoIndexOnStartup: value })}
									/>
								</div>
								<div className="setting-row">
									<div>
										<strong>Re-index when files change</strong>
										<span>Watch local folders and poll cloud listings for changes.</span>
									</div>
									<Toggle
										checked={settings.autoIndexOnChange}
										onChange={(value) => saveSettings({ autoIndexOnChange: value })}
									/>
								</div>
								<label className="field compact">
									<span>Global auto-index interval</span>
									<select
										value={settings.autoIndexInterval}
										onChange={(event) => saveSettings({ autoIndexInterval: Number(event.target.value) })}
									>
										{INDEX_INTERVALS.map((item) => (
											<option key={item.value} value={item.value}>
												{item.label}
											</option>
										))}
									</select>
									<small>Locations can override this from Locations → Auto index.</small>
								</label>
							</div>
							<div className="settings-column">
								<NumberSetting
									label="Index concurrency"
									hint="How many locations scan at the same time. Higher is faster and heavier."
									value={settings.indexConcurrency}
									min={1}
									max={4}
									onChange={(value) => saveSettings({ indexConcurrency: value })}
								/>
								<NumberSetting
									label="Maximum indexed entries per source"
									hint="Stops runaway scans of very large volumes."
									value={settings.maxIndexEntries}
									min={1000}
									max={2_000_000}
									step={1000}
									onChange={(value) => saveSettings({ maxIndexEntries: value })}
								/>
								<div className="setting-row">
									<div>
										<strong>Confirm before deleting</strong>
										<span>Ask before sending files to the Recycle Bin or cloud trash.</span>
									</div>
									<Toggle
										checked={settings.confirmDelete}
										onChange={(value) => saveSettings({ confirmDelete: value })}
									/>
								</div>
								<div className="settings-actions">
									<button className="btn ghost small" onClick={() => setSourceManagerId('all')}>
										<SlidersHorizontal size={13} /> Manage per-location indexing
									</button>
								</div>
							</div>
						</div>
						<div className="exclude-block">
							<div className="customize-label">Exclusions</div>
							<div className="exclude-add">
								<input
									value={newExclude}
									onChange={(event) => setNewExclude(event.target.value)}
									onKeyDown={(event) => event.key === 'Enter' && addExclude()}
									placeholder="e.g. node_modules, *.iso, AppData/Local/Temp"
									spellCheck={false}
								/>
								<button className="btn ghost small" onClick={addExclude} disabled={!newExclude.trim()}>
									<Plus size={14} /> Add
								</button>
							</div>
							<div className="exclude-chips">
								{settings.excludes.map((value) => (
									<span key={value} className="exclude-chip">
										<code>{value}</code>
										<button onClick={() => removeExclude(value)} aria-label={`Remove ${value}`}>
											<X size={12} />
										</button>
									</span>
								))}
								{settings.excludes.length === 0 ? <span className="muted">No exclusions.</span> : null}
							</div>
						</div>
					</div>
				</section>

				<section className="panel settings-card">
					<div className="settings-head">
						<div className="settings-icon cyan">
							<HardDrive size={18} />
						</div>
						<div>
							<h3>Drive mounting</h3>
							<p>WinFsp is needed only for cloud drive letters.</p>
						</div>
						<Badge tone={engine?.winfsp.installed ? 'green' : 'amber'}>
							{engine?.winfsp.installed ? 'Installed' : 'Missing'}
						</Badge>
					</div>
					<div className="settings-body">
						<div className="kv-row">
							<span>WinFsp</span>
							<strong>{engine?.winfsp.installed ? engine.winfsp.path ?? 'Installed' : 'Not installed'}</strong>
						</div>
						<div className="kv-row">
							<span>Local folders</span>
							<strong className="ok-text">Works now · subst</strong>
						</div>
						<div className="kv-row">
							<span>Network shares</span>
							<strong className="ok-text">Works now · net use</strong>
						</div>
						<div className="settings-actions">
							{!engine?.winfsp.installed ? (
								<button className="btn primary small" onClick={installWinFsp}>
									<Download size={14} /> Install WinFsp
								</button>
							) : null}
							<button className="btn ghost small" onClick={() => setPage('mounts')}>
								<HardDrive size={14} /> Open Mounts
							</button>
						</div>
						<p className="form-note">
							The official WinFsp MSI is cached in <code>CloudDockData\bin</code> and installed silently. One Windows
							elevation prompt is required because it is a kernel driver.
						</p>
					</div>
				</section>

				<section className="panel settings-card">
					<div className="settings-head">
						<div className="settings-icon green">
							<Save size={18} />
						</div>
						<div>
							<h3>Backup &amp; transfer</h3>
							<p>Move settings, indexes and cloud logins as one file.</p>
						</div>
						{backupInfo ? <Badge tone="default">{formatBytes(backupInfo.bytes)}</Badge> : null}
					</div>
					<div className="settings-body">
						<div className="kv-row">
							<span>Data folder</span>
							<code className="truncate" title={backupInfo?.dataDir ?? engine?.dataDir}>
								{backupInfo?.dataDir ?? engine?.dataDir ?? 'CloudDockData'}
							</code>
						</div>
						<div className="kv-row">
							<span>Contents</span>
							<strong>
								{backupInfo ? `${backupInfo.files.toLocaleString()} files · ${backupInfo.entries.toLocaleString()} entries` : '—'}
							</strong>
						</div>
						<div className="kv-row">
							<span>Last backup</span>
							<strong>{backupInfo?.lastBackupAt ? timeAgo(backupInfo.lastBackupAt) : 'Never from this install'}</strong>
						</div>
						<div className="settings-actions wrap">
							<button className="btn primary small" onClick={createBackup} disabled={backupBusy !== null}>
								{backupBusy === 'data' ? <Spinner size={14} /> : <Save size={14} />}
								Save data backup
							</button>
							<button className="btn ghost small" onClick={createFullBackup} disabled={backupBusy !== null}>
								{backupBusy === 'full' ? <Spinner size={14} /> : <Package size={14} />}
								Full transfer package
							</button>
							<button className="btn ghost small" onClick={() => setConfirmRestore(true)} disabled={backupBusy !== null}>
								{backupBusy === 'restore' ? <Spinner size={14} /> : <ArchiveRestore size={14} />}
								Restore…
							</button>
						</div>
						<p className="form-note">
							The <code>.clouddock</code> backup includes settings, indexes, thumbnails, mounts and the rclone config with
							your cloud logins. The full <code>.zip</code> adds the application itself. Actual cloud files are never copied.
						</p>
						{lastBackup ? (
							<div className="backup-result">
								<CheckCircle2 size={14} />
								<span title={lastBackup.path}>
									{lastBackup.path} · {formatBytes(lastBackup.bytes)}
								</span>
							</div>
						) : null}
					</div>
				</section>

				<section className="panel settings-card span-2 maintenance-card">
					<div className="settings-head">
						<div className="settings-icon violet">
							<Wrench size={18} />
						</div>
						<div>
							<h3>Data &amp; maintenance</h3>
							<p>{engine?.portable ? 'Portable profile. No registry, no logs.' : 'Installed profile. Data stays in the folder shown below.'}</p>
						</div>
						<Badge tone="green">
							<Shield size={11} /> {engine?.portable ? 'Portable' : 'Local data'}
						</Badge>
					</div>
					<div className="settings-body">
						<div className="kv-row">
							<span>App data</span>
							<code className="truncate" title={engine?.dataDir}>
								{engine?.dataDir ?? 'CloudDockData (beside the app)'}
							</code>
						</div>
						<div className="kv-row">
							<span>Logs</span>
							<strong className="ok-text">None written</strong>
						</div>
						<div className="kv-row">
							<span>Last maintenance</span>
							<strong>{settings.lastMaintenanceAt ? timeAgo(settings.lastMaintenanceAt) : 'Never'}</strong>
						</div>

						<div className="maintenance-sizes">
							{[
								{ key: 'index', label: 'Indexes' },
								{ key: 'thumbs', label: 'Thumbnails' },
								{ key: 'temp', label: 'Temp workspace' },
								{ key: 'rclone', label: 'rclone data' }
							].map((item) => (
								<div key={item.key} className="maintenance-size">
									<span>{item.label}</span>
									<strong>{formatBytes(maintenanceInfo?.sizes?.[item.key] ?? 0)}</strong>
								</div>
							))}
						</div>

						<div className="maintenance-list">
							{MAINTENANCE_ACTIONS.map((item) => (
								<div key={item.action} className="maintenance-row">
									<div className="maintenance-copy">
										<strong>{item.label}</strong>
										<span>{item.description}</span>
									</div>
									{item.sizeKey ? (
										<code className="maintenance-size-tag">
											{formatBytes(maintenanceInfo?.sizes?.[item.sizeKey] ?? 0)}
										</code>
									) : null}
									<button
										className={`btn ${item.danger ? 'danger-soft' : 'ghost'} small`}
										disabled={busyAction !== null}
										onClick={() => {
											if (item.confirm) setPendingAction(item.action);
											else void runMaintenance(item.action);
										}}
									>
										{busyAction === item.action ? <Spinner size={13} /> : <Trash2 size={13} />}
										{item.action === 'windowState' ? 'Reset' : 'Clear'}
									</button>
								</div>
							))}
						</div>

						<div className="settings-actions wrap">
							<button className="btn ghost small" onClick={() => api.app.openDataDir()}>
								<FolderOpen size={14} /> Open data folder
							</button>
							<button className="btn ghost small" onClick={clearCache} disabled={clearingCache}>
								{clearingCache ? <Spinner size={14} /> : <Trash2 size={14} />} Clear all caches
							</button>
							<button
								className="btn danger-soft small"
								disabled={busyAction !== null}
								onClick={() => {
									void runMaintenance('everything');
								}}
							>
								{busyAction === 'everything' ? <Spinner size={14} /> : <Wrench size={14} />}
								Clear caches, indexes &amp; integration
							</button>
							<button className="btn danger-soft small" onClick={() => setConfirmPurge(true)}>
								<Trash2 size={14} /> Remove all traces
							</button>
						</div>
						<p className="form-note">
							“Clear caches, indexes &amp; integration” keeps your locations and settings. “Remove all traces” deletes the
							whole local profile — settings, indexes, thumbnails, cached files, cloud logins and any registry entries
							this app could have created — then restarts with a clean install. Your actual files are never touched.
						</p>
					</div>
				</section>

				<section className="panel settings-card span-2 providers-card">
					<div className="settings-head">
						<div className="settings-icon cyan">
							<Cloud size={18} />
						</div>
						<div>
							<h3>Supported providers</h3>
							<p>rclone-extra 1.76 · {PROVIDERS.length} setup cards, every backend addable.</p>
						</div>
						<Badge tone="default">{PROVIDERS.filter((provider) => provider.community).length} extra</Badge>
					</div>
					<div className="settings-body">
						<div className="provider-pill-scroll">
							<div className="provider-grid compact">
								{PROVIDERS.map((provider) => (
									<span key={provider.id} className="provider-pill" title={provider.blurb}>
										<span className="provider-short" style={{ background: `${provider.color}22`, color: provider.color }}>
											{provider.short}
										</span>
										{provider.name}
										{provider.community ? <span className="community-pill">extra</span> : null}
									</span>
								))}
							</div>
						</div>
						<p className="form-note">
							Community additions include Terabox, Teldrive, AList and AllDebrid. Custom backend accepts any rclone
							configuration block. Credentials live only in your local rclone.conf.
						</p>
					</div>
				</section>

				<section className="panel settings-card span-2 shortcuts-card">
					<div className="settings-head">
						<div className="settings-icon amber">
							<Keyboard size={18} />
						</div>
						<div>
							<h3>Keyboard shortcuts</h3>
							<p>Everything reachable without leaving the keyboard.</p>
						</div>
						<Badge tone="default">{PAGE_SHORTCUTS.length} shortcuts</Badge>
					</div>
					<div className="settings-body">
						<div className="shortcut-grid">
							{PAGE_SHORTCUTS.map((shortcut) => (
								<div key={shortcut.label} className="shortcut-row">
									<span>{shortcut.label}</span>
									<span className="shortcut-keys">
										{shortcut.keys.map((key) => (
											<kbd key={key}>{key}</kbd>
										))}
									</span>
								</div>
							))}
						</div>
					</div>
				</section>
			</div>

			<div className="about-card rich tutorial-card" data-tour="settings-tutorial">
				<div className="about-logo tutorial-logo">
					<GraduationCap size={24} />
				</div>
				<div className="about-copy">
					<strong>How to use CloudDock</strong>
					<span>
						New here, or want the full tour again? Learn every section, connect a cloud account
						with an installed browser or the built-in one, and use the floating progress dock.
					</span>
				</div>
				<div className="about-actions">
					<button className="btn primary small" onClick={() => setTutorialOpen(true)}>
						<GraduationCap size={14} /> Open tutorial
					</button>
				</div>
			</div>

			<div className="about-card rich">
				<div className="about-logo">
					<img src={logoUrl} alt="" />
				</div>
				<div className="about-copy">
					<strong>CloudDock {engine?.appVersion ?? '2.0.0'}</strong>
					<span>Local-first drive hub for Windows · Apache-2.0</span>
				</div>
				<div className="about-actions">
					<button className="btn ghost small" onClick={() => setAboutOpen(true)}>
						<Info size={14} /> About CloudDock
					</button>
				</div>
			</div>

			<p className="settings-footnote">
				CloudDock keeps every setting, index, cache and credential in one local data folder — beside the app for
				portable and per-user builds, or in your Windows profile for an all-users install. It does not collect
				analytics or telemetry, and cloud credentials never leave this PC except when talking directly to the
				provider you configured.
			</p>

			<Modal
				open={aboutOpen}
				onClose={() => setAboutOpen(false)}
				title="About CloudDock"
				subtitle={`Version ${engine?.appVersion ?? '2.0.0'} · local-first by design`}
				width={560}
				footer={
					<>
						<div className="modal-foot-spacer" />
						<button className="btn ghost" onClick={() => setAboutOpen(false)}>
							Close
						</button>
						<button
							className="btn primary"
							onClick={() => api.app.openExternal(PROJECT_REPOSITORY)}
						>
							<Heart size={14} /> Contribute
						</button>
					</>
				}
			>
				<div className="about-modal">
					<div className="about-modal-brand">
						<img src={logoUrl} alt="" />
						<div>
							<strong>CloudDock</strong>
							<span>Portable drive hub for Windows</span>
						</div>
					</div>
					<div className="kv-row">
						<span>Developer</span>
						<strong>ChetanPatel</strong>
					</div>
					<div className="kv-row">
						<span>GitHub</span>
						<button className="link-btn" onClick={() => api.app.openExternal('https://github.com/chetanpatel0')}>
							github.com/chetanpatel0
						</button>
					</div>
					<div className="kv-row">
						<span>License</span>
						<strong>Apache-2.0</strong>
					</div>
					<div className="kv-row">
						<span>Data folder</span>
						<code className="truncate" title={engine?.dataDir}>
							{engine?.dataDir ?? 'CloudDockData'}
						</code>
					</div>
					<div className="kv-row">
						<span>Cloud engine</span>
						<strong>{engine?.rclone.available ? engine.rclone.version : 'Not installed'}</strong>
					</div>
					<div className="kv-row">
						<span>WinFsp</span>
						<strong>{engine?.winfsp.installed ? 'Installed' : 'Optional, not installed'}</strong>
					</div>
					<p className="form-note">
						No account, telemetry, background service or external logs. Settings, indexes, thumbnails, temp files,
						crashes and rclone configuration all live inside the single CloudDock data folder and can be removed from
						Data &amp; maintenance.
					</p>
					<div className="contribute-panel">
						<div className="contribute-head">
							<span className="contribute-mark">
								<Heart size={17} />
							</span>
							<div>
								<strong>Help CloudDock grow</strong>
								<span>
									Report a bug, suggest a provider, improve the docs or share the app. Every report
									and pull request helps.
								</span>
							</div>
						</div>
						<div className="contribute-actions">
							<button className="btn ghost small" onClick={() => api.app.openExternal(PROJECT_ISSUES)}>
								<Bug size={13} /> Report an issue
							</button>
							<button className="btn ghost small" onClick={() => api.app.openExternal(PROJECT_CONTRIBUTING)}>
								<GitPullRequest size={13} /> Contribution guide
							</button>
							<button className="btn ghost small" onClick={() => api.app.openExternal(PROJECT_REPOSITORY)}>
								<Star size={13} /> Star or share
							</button>
						</div>
						{PROJECT_REPOSITORY === PROJECT_PROFILE ? (
							<p className="form-note">
								The public repository is being prepared. These links open the developer&apos;s GitHub
								profile until it is published.
							</p>
						) : null}
					</div>
					<p className="about-credit">Design language inspired by Spacedrive. CloudDock is not affiliated with it.</p>
				</div>
			</Modal>

			<ConfirmDialog
				open={Boolean(pendingAction)}
				title={`${pendingDefinition?.label ?? 'Clear'}?`}
				message={pendingDefinition?.confirm ?? pendingDefinition?.description ?? ''}
				confirmLabel={busyAction === pendingAction ? 'Clearing…' : 'Continue'}
				danger
				busy={busyAction === pendingAction}
				onConfirm={() => pendingAction && void runMaintenance(pendingAction)}
				onCancel={() => setPendingAction(null)}
			/>

			<ConfirmDialog
				open={confirmPurge}
				title="Remove every trace and reset CloudDock?"
				message="This permanently deletes the entire local profile: settings, sources, indexes, thumbnails, cached files, cloud logins, temporary files and any registry entries this app could have created. Your actual files are never touched. CloudDock will restart with a clean install."
				confirmLabel={purging ? 'Removing…' : 'Remove all traces'}
				danger
				busy={purging}
				onConfirm={purge}
				onCancel={() => setConfirmPurge(false)}
			/>

			<ConfirmDialog
				open={confirmRestore}
				title="Restore a CloudDock backup?"
				message="This replaces the current profile with the contents of a .clouddock file. CloudDock will restart automatically. Your current settings and indexes are overwritten."
				confirmLabel={backupBusy === 'restore' ? 'Restoring…' : 'Choose backup & restore'}
				busy={backupBusy === 'restore'}
				onConfirm={restoreBackup}
				onCancel={() => setConfirmRestore(false)}
			/>
		</div>
	);
}
