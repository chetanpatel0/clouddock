import { useEffect, useMemo, useState } from 'react';
import {
	ArrowDown,
	ArrowUp,
	Check,
	Download,
	ExternalLink,
	Eye,
	EyeOff,
	FolderOpen,
	HardDrive,
	HardDriveDownload,
	Lock,
	LockOpen,
	Pencil,
	Pin,
	PinOff,
	Plus,
	RefreshCw,
	Settings2,
	Shield,
	Trash2,
	Unplug,
	Wifi
} from 'lucide-react';
import { providerFor } from '@shared/providers';
import type { Source, SourceIndexRules } from '@shared/types';
import { useApp } from '../store';
import { api, errorMessage } from '../lib/api';
import { formatNumber, providerLabel, timeAgo } from '../lib/format';
import { Modal, Spinner, Toggle } from './ui';
import { SourceGlyph } from './visuals';
import { MetadataInput, ProviderInput } from './AddSourceModal';

const INTERVALS = [
	{ value: -1, label: 'Use global default' },
	{ value: 0, label: 'Never (manual only)' },
	{ value: 15, label: 'Every 15 minutes' },
	{ value: 60, label: 'Every hour' },
	{ value: 360, label: 'Every 6 hours' },
	{ value: 1440, label: 'Once a day' },
	{ value: 10080, label: 'Once a week' }
];

interface EditDraft {
	name: string;
	root: string;
	remotePath: string;
	indexEnabled: boolean;
	indexInterval: number;
	watchChanges: boolean;
	skipHidden: boolean;
	maxFileSizeMB: string;
	includeExtensions: string;
	excludePatterns: string;
	excludeFolders: string;
	notes: string;
	metadata: Record<string, string>;
	config: Record<string, string>;
	configBlock: string;
}

function csvToList(value: string): string[] {
	return value
		.split(',')
		.map((item) => item.trim().replace(/^\./, ''))
		.filter(Boolean);
}

export function SourceManager() {
	const openId = useApp((state) => state.sourceManagerId);
	const setOpenId = useApp((state) => state.setSourceManagerId);
	const sources = useApp((state) => state.sources);
	const loadSources = useApp((state) => state.loadSources);
	const openSource = useApp((state) => state.openSource);
	const setPage = useApp((state) => state.setPage);
	const setAddSourceOpen = useApp((state) => state.setAddSourceOpen);
	const setPreview = useApp((state) => state.setPreview);
	const pushToast = useApp((state) => state.pushToast);
	const indexProgress = useApp((state) => state.indexProgress);

	const [editing, setEditing] = useState<string | null>(null);
	const [draft, setDraft] = useState('');
	const [busy, setBusy] = useState<string | null>(null);
	const [testResult, setTestResult] = useState<Record<string, { ok: boolean; message: string }>>({});
	const [confirmDelete, setConfirmDelete] = useState<Source | null>(null);
	const [deleteRemoteFiles, setDeleteRemoteFiles] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const [testingAll, setTestingAll] = useState(false);
	const [mounting, setMounting] = useState(false);
	const [unmounting, setUnmounting] = useState<string | null>(null);
	const [unmountingAll, setUnmountingAll] = useState(false);
	const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
	const [winfsp, setWinfsp] = useState<{ installed: boolean; version?: string } | null>(null);
	const loadMounts = useApp((state) => state.loadMounts);
	const mounts = useApp((state) => state.mounts);
	const [query, setQuery] = useState('');
	const [editorSource, setEditorSource] = useState<Source | null>(null);
	const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
	const [editBusy, setEditBusy] = useState(false);
	const [configLoading, setConfigLoading] = useState(false);
	const [configTouched, setConfigTouched] = useState(false);

	const ordered = useMemo(
		() =>
			[...sources].sort((a, b) => {
				const pin = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
				if (pin !== 0) return pin;
				return Number(a.order ?? 0) - Number(b.order ?? 0);
			}),
		[sources]
	);

	const filtered = useMemo(() => {
		const needle = query.trim().toLowerCase();
		if (!needle) return ordered;
		return ordered.filter(
			(source) =>
				source.name.toLowerCase().includes(needle) ||
				source.root.toLowerCase().includes(needle) ||
				source.provider.toLowerCase().includes(needle)
		);
	}, [ordered, query]);

	useEffect(() => {
		if (openId !== null) {
			setEditing(null);
			setQuery('');
			setSelectedIds(new Set());
			void loadSources();
			void api.mounts
				.winfspStatus()
				.then((status) => setWinfsp({ installed: status.installed, version: status.version }))
				.catch(() => setWinfsp(null));
		}
	}, [openId]);

	const patch = async (source: Source, changes: Partial<Source>, message?: string) => {
		setBusy(source.id);
		try {
			await api.sources.update(source.id, changes);
			await loadSources();
			if (message) pushToast('success', message);
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setBusy(null);
		}
	};

	const move = async (source: Source, direction: -1 | 1) => {
		const list = [...ordered];
		const index = list.findIndex((item) => item.id === source.id);
		const target = index + direction;
		if (index < 0 || target < 0 || target >= list.length) return;
		[list[index], list[target]] = [list[target], list[index]];
		try {
			await api.sources.reorder(list.map((item) => item.id));
			await loadSources();
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const test = async (source: Source) => {
		setBusy(source.id);
		try {
			const result = await api.sources.test(source.id);
			setTestResult((current) => ({ ...current, [source.id]: result }));
		} catch (error) {
			setTestResult((current) => ({
				...current,
				[source.id]: { ok: false, message: errorMessage(error) }
			}));
		} finally {
			setBusy(null);
		}
	};

	const testAll = async () => {
		setTestingAll(true);
		try {
			const results = await api.sources.testAll();
			setTestResult(
				Object.fromEntries(
					results.map((result) => [
						result.sourceId,
						{ ok: result.ok, message: result.message }
					])
				)
			);
			await loadSources();
			const healthy = results.filter((result) => result.ok).length;
			pushToast(
				healthy === results.length ? 'success' : 'info',
				`${healthy} of ${results.length} location${results.length === 1 ? '' : 's'} responded.`
			);
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setTestingAll(false);
		}
	};

	const mountSources = async (ids?: string[]) => {
		setMounting(true);
		try {
			const result = await api.mounts.mountAll(ids);
			await loadMounts();
			if (result.mounted.length > 0) {
				pushToast(
					'success',
					`Mounted ${result.mounted.map((mount) => mount.letter).join(', ')}.`
				);
			}
			if (result.failed.length > 0) {
				pushToast(
					'error',
					`${result.failed.length} cloud${result.failed.length === 1 ? '' : 's'} could not be mounted: ${result.failed[0].error}`
				);
			}
			if (result.mounted.length === 0 && result.failed.length === 0) {
				pushToast('info', 'Every visible cloud location is already mounted.');
			}
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setMounting(false);
		}
	};

	const mountedFor = (sourceId: string) =>
		mounts.find((mount) => mount.sourceId === sourceId && mount.status !== 'error');

	const unmountSource = async (source: Source) => {
		const mount = mountedFor(source.id);
		if (!mount) return;
		setUnmounting(source.id);
		try {
			await api.mounts.unmount(mount.id);
			await loadMounts();
			pushToast('success', `${mount.letter} unmounted · ${source.name}`);
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setUnmounting(null);
		}
	};

	const unmountAllDrives = async () => {
		if (unmountingAll || mounts.length === 0) return;
		setUnmountingAll(true);
		try {
			await api.mounts.unmountAll();
			await loadMounts();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setUnmountingAll(false);
		}
	};

	const toggleSelected = (id: string) => {
		setSelectedIds((current) => {
			const next = new Set(current);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	};

	const commitName = async (source: Source) => {
		const name = draft.trim();
		setEditing(null);
		if (!name || name === source.name) return;
		await patch(source, { name }, 'Location renamed.');
	};

	const openEditor = async (source: Source) => {
		setEditorSource(source);
		setConfigTouched(false);
		setEditDraft({
			name: source.name,
			root: source.kind === 'local' ? source.root : '',
			remotePath: source.remotePath ?? '',
			indexEnabled: source.indexEnabled !== false,
			indexInterval: source.indexInterval ?? -1,
			watchChanges: Boolean(source.watchChanges),
			skipHidden: source.indexRules?.skipHidden !== false,
			maxFileSizeMB: String(source.indexRules?.maxFileSizeMB ?? 0),
			includeExtensions: (source.indexRules?.includeExtensions ?? []).join(', '),
			excludePatterns: (source.indexRules?.excludePatterns ?? []).join(', '),
			excludeFolders: (source.indexRules?.excludeFolders ?? []).join(', '),
			notes: source.notes ?? '',
			metadata: { ...(source.metadata ?? {}) },
			config: {},
			configBlock: ''
		});
		if (source.kind !== 'cloud') return;
		setConfigLoading(true);
		try {
			const config = await api.sources.config(source.id);
			setEditDraft((current) => (current ? { ...current, config } : current));
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setConfigLoading(false);
		}
	};

	const closeEditor = () => {
		if (editBusy) return;
		setEditorSource(null);
		setEditDraft(null);
	};

	const updateDraft = (changes: Partial<EditDraft>) =>
		setEditDraft((current) => (current ? { ...current, ...changes } : current));

	const setConfigValue = (key: string, value: string) => {
		setConfigTouched(true);
		setEditDraft((current) =>
			current ? { ...current, config: { ...current.config, [key]: value } } : current
		);
	};

	const setMetadataValue = (key: string, value: string) => {
		setEditDraft((current) =>
			current ? { ...current, metadata: { ...current.metadata, [key]: value } } : current
		);
	};

	const saveEditor = async () => {
		if (!editorSource || !editDraft) return;
		const name = editDraft.name.trim();
		if (!name) {
			pushToast('error', 'Give this location a name.');
			return;
		}
		if (editorSource.kind === 'local' && !editDraft.root.trim()) {
			pushToast('error', 'Choose a folder for this location.');
			return;
		}
		const provider = editorSource.kind === 'cloud' ? providerFor(editorSource.provider) : undefined;
		const indexRules: SourceIndexRules = {
			skipHidden: editDraft.skipHidden,
			maxFileSizeMB: Math.max(0, Number(editDraft.maxFileSizeMB) || 0),
			includeExtensions: csvToList(editDraft.includeExtensions),
			excludePatterns: csvToList(editDraft.excludePatterns),
			excludeFolders: csvToList(editDraft.excludeFolders)
		};
		const changes: Partial<Source> = {
			name,
			indexEnabled: editDraft.indexEnabled,
			indexInterval: editDraft.indexInterval,
			watchChanges: editDraft.watchChanges,
			indexRules,
			notes: editDraft.notes,
			metadata: editDraft.metadata
		};
		if (editorSource.kind === 'local') changes.root = editDraft.root.trim();
		else changes.remotePath = editDraft.remotePath.trim().replace(/^\/+|\/+$/g, '');

		setEditBusy(true);
		try {
			await api.sources.update(editorSource.id, changes);
			if (editorSource.kind === 'cloud' && provider && provider.auth !== 'oauth' && configTouched) {
				const block = editDraft.configBlock.trim();
				if (provider.auth !== 'config' || block) {
					const result = await api.sources.updateConfig(
						editorSource.id,
						provider.auth === 'config' ? { block } : editDraft.config
					);
					await loadSources();
					if (!result.ok) {
						pushToast('error', `Saved, but the connection test failed: ${result.message}`);
						return;
					}
				}
			}
			await loadSources();
			pushToast('success', `${name} updated.`);
			setEditorSource(null);
			setEditDraft(null);
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setEditBusy(false);
		}
	};

	const remove = async () => {
		if (!confirmDelete) return;
		setDeleting(true);
		try {
			await api.sources.remove(confirmDelete.id, true, {
				deleteRemoteFiles: confirmDelete.kind === 'cloud' && deleteRemoteFiles
			});
			await loadSources();
			await loadMounts();
			setConfirmDelete(null);
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setDeleting(false);
		}
	};

	const vaultSources = sources.filter((source) => source.encryption?.enabled);
	const editorProvider = editorSource ? providerFor(editorSource.provider) : undefined;
	const credentialFields =
		editorProvider?.auth === 'static'
			? [...editorProvider.fields, ...(editorProvider.advancedFields ?? [])]
			: [];
	const metadataFields = editorProvider?.metadataFields ?? [];
	const selectedClouds = sources.filter(
		(source) => selectedIds.has(source.id) && source.kind === 'cloud' && !source.hidden
	);
	const allVisibleSelected =
		filtered.length > 0 && filtered.every((source) => selectedIds.has(source.id));

	return (
		<>
			<Modal
				open={openId !== null}
				onClose={() => setOpenId(null)}
				title="Locations"
				subtitle="Everything CloudDock can read: order, visibility, indexing and protection."
				width={820}
				footer={
					<>
						<div className="source-manager-foot-left">
							<button
								className="btn ghost"
								onClick={() => void mountSources()}
								disabled={mounting}
								title="Mount every visible cloud on the next free drive letters. Hidden locations are skipped."
							>
								{mounting ? <Spinner size={14} /> : <HardDriveDownload size={14} />} Mount all drives
							</button>
							<button
								className="btn ghost"
								onClick={() => void mountSources([...selectedIds])}
								disabled={mounting || selectedClouds.length === 0}
								title="Mount the selected cloud locations as drive letters"
							>
								<HardDrive size={14} /> Mount selected clouds as drive
								{selectedClouds.length > 0 ? ` (${selectedClouds.length})` : ''}
							</button>
							<button
								className="btn danger-soft"
								onClick={() => void unmountAllDrives()}
								disabled={unmountingAll || mounts.length === 0}
								title="Unmount every drive letter immediately"
							>
								{unmountingAll ? <Spinner size={14} /> : <Unplug size={14} />} Unmount all drives
								{mounts.length > 0 ? ` (${mounts.length})` : ''}
							</button>
						</div>
						<button
							className="btn ghost"
							onClick={() => {
								setOpenId(null);
								setAddSourceOpen(true);
							}}
						>
							<Plus size={14} /> Add location
						</button>
						<button className="btn primary" onClick={() => setOpenId(null)}>
							<Check size={14} /> Done
						</button>
					</>
				}
			>
				<div className="source-manager">
					<div className="source-manager-toolbar">
						<input
							className="search-input"
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							placeholder="Filter locations…"
						/>
						<label className="check-row compact source-select-all">
							<input
								type="checkbox"
								checked={allVisibleSelected}
								onChange={(event) =>
									setSelectedIds(
										event.target.checked
											? new Set(filtered.map((source) => source.id))
											: new Set()
									)
								}
							/>
							<span>Select all</span>
						</label>
						<button
							className="btn ghost small"
							onClick={() => void testAll()}
							disabled={testingAll || sources.length === 0}
							title="Test every connected location now"
						>
							{testingAll ? <Spinner size={14} /> : <Wifi size={14} />}
							{testingAll ? 'Testing all…' : 'Test all'}
						</button>
						<span className="muted small">
							{sources.length} location{sources.length === 1 ? '' : 's'} · {vaultSources.length} encrypted
						</span>
						<button
							className={`source-winfsp ${winfsp?.installed ? 'ok' : 'warn'}`}
							onClick={() => void api.app.openExternal('https://winfsp.dev/rel/')}
							title="Open the official WinFsp download page"
						>
							{winfsp?.installed ? <Check size={12} /> : <Download size={12} />}
							{winfsp === null
								? 'WinFsp status…'
								: winfsp.installed
									? `WinFsp ${winfsp.version ?? 'installed'}`
									: 'WinFsp not installed'}
							{winfsp?.installed ? null : <ExternalLink size={11} />}
						</button>
					</div>

					{filtered.length === 0 ? (
						<div className="empty-inline">No locations match that filter.</div>
					) : (
						<div className="source-manager-list">
							{filtered.map((source, index) => {
								const scanning =
									source.indexStatus === 'scanning' ||
									indexProgress[source.id]?.status === 'scanning';
								const isEditing = editing === source.id;
								const interval = source.indexInterval ?? -1;
								const testInfo = testResult[source.id];
								const mounted = mountedFor(source.id);
								return (
									<div
										key={source.id}
										className={`source-manager-row ${source.hidden ? 'is-hidden' : ''} ${
											openId === source.id ? 'highlight' : ''
										} ${selectedIds.has(source.id) ? 'is-selected' : ''}`}
									>
										<label className="source-select" title="Select this location">
											<input
												type="checkbox"
												checked={selectedIds.has(source.id)}
												onChange={() => toggleSelected(source.id)}
												aria-label={`Select ${source.name}`}
											/>
										</label>
										<div className="source-manager-order">
											<button
												className="icon-btn tiny"
												title="Move up"
												disabled={index === 0}
												onClick={() => void move(source, -1)}
											>
												<ArrowUp size={13} />
											</button>
											<button
												className="icon-btn tiny"
												title="Move down"
												disabled={index === filtered.length - 1}
												onClick={() => void move(source, 1)}
											>
												<ArrowDown size={13} />
											</button>
										</div>

										<SourceGlyph source={source} size="md" />

										<div className="source-manager-main">
											<div className="source-manager-title">
												{isEditing ? (
													<input
														className="inline-edit"
														autoFocus
														value={draft}
														onChange={(event) => setDraft(event.target.value)}
														onBlur={() => void commitName(source)}
														onKeyDown={(event) => {
															if (event.key === 'Enter') void commitName(source);
															if (event.key === 'Escape') setEditing(null);
														}}
														maxLength={80}
													/>
												) : (
													<button
														className="source-manager-name"
														onClick={() => {
															setEditing(source.id);
															setDraft(source.name);
														}}
														title="Rename"
													>
														{source.name}
														<Pencil size={11} className="edit-hint" />
													</button>
												)}
												{source.pinned ? (
													<span className="source-mark" title="Pinned">
														<Pin size={12} className="pin-mark" />
													</span>
												) : null}
												{source.locked ? (
													<span className="source-mark" title="Locked">
														<Lock size={12} className="lock-mark" />
													</span>
												) : null}
												{source.encryption?.enabled ? (
													<span className="source-mark" title="Encrypted vault">
														<Shield size={12} className="vault-mark" />
													</span>
												) : null}
												{source.hidden ? (
													<span className="source-mark" title="Hidden">
														<EyeOff size={12} className="muted-icon" />
													</span>
												) : null}
												{mounted ? (
													<span
														className="source-mark mounted-mark"
														title={`Mounted as ${mounted.letter} — open it in Explorer`}
													>
														<HardDriveDownload size={12} />
														{mounted.letter}
													</span>
												) : null}
											</div>
											<div className="source-manager-sub">
												<span>{source.kind === 'cloud' ? providerLabel(source.provider) : 'Local disk'}</span>
												<span className="dot-sep">·</span>
												<span className="mono tiny" title={source.root}>
													{source.root}
												</span>
												<span className="dot-sep">·</span>
												<span>{formatNumber(source.fileCount)} files</span>
												{source.lastIndexedAt ? (
													<>
														<span className="dot-sep">·</span>
														<span>indexed {timeAgo(source.lastIndexedAt)}</span>
													</>
												) : null}
											</div>
											{testInfo ? (
												<div className={`source-test ${testInfo.ok ? 'ok' : 'bad'}`}>
													{testInfo.ok ? <Check size={12} /> : <Wifi size={12} />} {testInfo.message}
												</div>
											) : null}
											{scanning ? (
												<div className="source-scanning">
													<Spinner size={12} /> Indexing {formatNumber(indexProgress[source.id]?.scanned ?? 0)} items…
												</div>
											) : null}
										</div>

										<div className="source-manager-toggles">
											<label className="mini-toggle" title="Pin to the top of the sidebar">
												<span>{source.pinned ? <Pin size={12} /> : <PinOff size={12} />}</span>
												<Toggle
													checked={Boolean(source.pinned)}
													onChange={(value) => void patch(source, { pinned: value })}
													disabled={busy === source.id}
												/>
											</label>
											<label className="mini-toggle" title="Hide from the sidebar">
												<span>{source.hidden ? <EyeOff size={12} /> : <Eye size={12} />}</span>
												<Toggle
													checked={Boolean(source.hidden)}
													onChange={(value) => void patch(source, { hidden: value })}
													disabled={busy === source.id}
												/>
											</label>
											<label className="mini-toggle" title="Lock this location against accidental changes">
												<span>{source.locked ? <Lock size={12} /> : <LockOpen size={12} />}</span>
												<Toggle
													checked={Boolean(source.locked)}
													onChange={(value) => void patch(source, { locked: value })}
													disabled={busy === source.id}
												/>
											</label>
										</div>

										<div className="source-manager-controls">
											<label className="mini-field">
												<span>Auto index</span>
												<select
													value={interval}
													disabled={busy === source.id}
													onChange={(event) =>
														void patch(source, { indexInterval: Number(event.target.value) })
													}
												>
													{INTERVALS.map((item) => (
														<option key={item.value} value={item.value}>
															{item.label}
														</option>
													))}
												</select>
											</label>
											<label className="check-row compact">
												<input
													type="checkbox"
													checked={Boolean(source.watchChanges)}
													disabled={busy === source.id}
													onChange={(event) => void patch(source, { watchChanges: event.target.checked })}
												/>
												<span>Re-index on changes</span>
											</label>
											<div className="source-manager-actions">
												<button
													className="icon-btn"
													title="Open in Files"
													onClick={() => {
														setOpenId(null);
														openSource(source.id);
													}}
												>
													<FolderOpen size={15} />
												</button>
												<button
													className="icon-btn"
													title="Re-index now"
													disabled={busy === source.id}
													onClick={() => {
														void api.sources
															.index(source.id)
															.catch((error) => pushToast('error', errorMessage(error)));
													}}
												>
													{busy === source.id ? <Spinner size={14} /> : <RefreshCw size={15} />}
												</button>
												<button
													className="icon-btn"
													title="Test connection"
													disabled={busy === source.id}
													onClick={() => void test(source)}
												>
													<Wifi size={15} />
												</button>
												<button
													className="icon-btn"
													title="Edit all settings"
													onClick={() => void openEditor(source)}
												>
													<Settings2 size={15} />
												</button>
												{mounted ? (
													<button
														className="icon-btn"
														title={`Unmount ${mounted.letter}`}
														disabled={unmounting === source.id}
														onClick={() => void unmountSource(source)}
													>
														{unmounting === source.id ? (
															<Spinner size={14} />
														) : (
															<Unplug size={15} />
														)}
													</button>
												) : source.kind === 'cloud' ? (
													<button
														className="icon-btn"
														title="Mount this cloud as a drive"
														disabled={mounting || busy === source.id}
														onClick={() => void mountSources([source.id])}
													>
														<HardDriveDownload size={15} />
													</button>
												) : null}
												<button
													className="icon-btn"
													title="Vault options"
													onClick={() => {
														setOpenId(null);
														setPage('settings');
													}}
												>
													<HardDrive size={15} />
												</button>
												<button
													className="icon-btn danger"
													title="Remove location"
													disabled={busy === source.id}
													onClick={() => {
														if (source.locked) {
															pushToast('info', 'Unlock this location before removing it.');
															return;
														}
														setDeleteRemoteFiles(false);
														setConfirmDelete(source);
													}}
												>
													<Trash2 size={15} />
												</button>
											</div>
										</div>
									</div>
								);
							})}
						</div>
					)}
				</div>
			</Modal>

			<Modal
				open={Boolean(editorSource && editDraft)}
				onClose={closeEditor}
				title={`Edit ${editorSource?.name ?? 'location'}`}
				subtitle="Every setting applies immediately after saving. Passwords stay blank unless you replace them."
				width={760}
				footer={
					<>
						<button className="btn ghost" onClick={closeEditor} disabled={editBusy}>
							Cancel
						</button>
						<button className="btn primary" onClick={() => void saveEditor()} disabled={editBusy}>
							{editBusy ? <Spinner size={14} /> : <Check size={14} />} Save changes
						</button>
					</>
				}
			>
				{editorSource && editDraft ? (
					<div className="stack source-editor">
						<div className="settings-grid">
							<label className="field">
								<span>Name</span>
								<input
									autoFocus
									value={editDraft.name}
									onChange={(event) => updateDraft({ name: event.target.value })}
									maxLength={80}
									spellCheck={false}
								/>
							</label>
							{editorSource.kind === 'local' ? (
								<label className="field">
									<span>Folder on this PC</span>
									<div className="input-with-button">
										<input
											value={editDraft.root}
											onChange={(event) => updateDraft({ root: event.target.value })}
											spellCheck={false}
										/>
										<button
											className="btn ghost small"
											onClick={async () => {
												const chosen = await api.settings.pickFolder();
												if (chosen) updateDraft({ root: chosen });
											}}
										>
											<FolderOpen size={14} /> Browse
										</button>
									</div>
									<small>Changing this clears the old index and rescans the new folder.</small>
								</label>
							) : (
								<label className="field">
									<span>Folder inside the remote</span>
									<input
										value={editDraft.remotePath}
										onChange={(event) => updateDraft({ remotePath: event.target.value })}
										placeholder="Empty = the whole drive"
										spellCheck={false}
									/>
									<small>Changing this clears the old index for the new folder.</small>
								</label>
							)}
							<label className="field">
								<span>Location type</span>
								<input value={editorSource.kind === 'local' ? 'Local disk' : 'Cloud drive'} disabled />
							</label>
							<label className="field">
								<span>Provider</span>
								<input
									value={
										editorSource.kind === 'local'
											? 'This PC'
											: providerLabel(editorSource.provider)
									}
									disabled
								/>
							</label>
						</div>

						<div className="source-editor-heading">Indexing</div>
						<div className="settings-grid">
							<label className="mini-toggle source-editor-toggle">
								<span>Index this location</span>
								<Toggle
									checked={editDraft.indexEnabled}
									onChange={(value) => updateDraft({ indexEnabled: value })}
								/>
							</label>
							<label className="field">
								<span>Automatic scan</span>
								<select
									value={editDraft.indexInterval}
									onChange={(event) =>
										updateDraft({ indexInterval: Number(event.target.value) })
									}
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
									checked={editDraft.watchChanges}
									onChange={(event) => updateDraft({ watchChanges: event.target.checked })}
								/>
								<span>Re-index when files change</span>
							</label>
							<label className="check-row">
								<input
									type="checkbox"
									checked={editDraft.skipHidden}
									onChange={(event) => updateDraft({ skipHidden: event.target.checked })}
								/>
								<span>Skip hidden and system files</span>
							</label>
							<label className="field">
								<span>Largest file to index (MB, 0 = no limit)</span>
								<input
									type="number"
									min={0}
									value={editDraft.maxFileSizeMB}
									onChange={(event) => updateDraft({ maxFileSizeMB: event.target.value })}
								/>
							</label>
							<label className="field">
								<span>Only these extensions</span>
								<input
									value={editDraft.includeExtensions}
									onChange={(event) => updateDraft({ includeExtensions: event.target.value })}
									placeholder="jpg, png, pdf (empty = all)"
									spellCheck={false}
								/>
							</label>
							<label className="field">
								<span>Exclude patterns</span>
								<input
									value={editDraft.excludePatterns}
									onChange={(event) => updateDraft({ excludePatterns: event.target.value })}
									placeholder="*.tmp, node_modules"
									spellCheck={false}
								/>
							</label>
							<label className="field">
								<span>Skip folders named</span>
								<input
									value={editDraft.excludeFolders}
									onChange={(event) => updateDraft({ excludeFolders: event.target.value })}
									placeholder=".git, cache"
									spellCheck={false}
								/>
							</label>
						</div>

						{metadataFields.length > 0 ? (
							<>
								<div className="source-editor-heading">Provider details</div>
								<div className="settings-grid">
									{metadataFields.map((field) => (
										<MetadataInput
											key={field.key}
											field={field}
											value={editDraft.metadata[field.key] ?? ''}
											onChange={(value) => setMetadataValue(field.key, value)}
										/>
									))}
								</div>
							</>
						) : null}

						{editorSource.kind === 'cloud' ? (
							<>
								<div className="source-editor-heading">Provider credentials</div>
								{editorProvider?.auth === 'oauth' ? (
									<div className="callout">
										<Shield size={15} />
										<div>
											This location signs in through a browser, so there is no password to edit here.
											Remove it and add it again to re-authorize the account.
										</div>
									</div>
								) : configLoading ? (
									<div className="source-editor-loading">
										<Spinner size={14} /> Loading the saved provider settings…
									</div>
								) : editorProvider?.auth === 'config' ? (
									<label className="field">
										<span>rclone config block</span>
										<textarea
											rows={8}
											value={editDraft.configBlock}
											onChange={(event) => {
												setConfigTouched(true);
												updateDraft({ configBlock: event.target.value });
											}}
											placeholder="Leave blank to keep the current credentials"
											spellCheck={false}
										/>
										<small>Paste a complete [remote] block to replace the saved credentials.</small>
									</label>
								) : credentialFields.length > 0 ? (
									<>
										<div className="settings-grid">
											{credentialFields.map((field) => (
												<ProviderInput
													key={field.key}
													field={field}
													value={editDraft.config[field.key] ?? ''}
													onChange={(value) => setConfigValue(field.key, value)}
												/>
											))}
										</div>
										<p className="form-note">
											Password fields are blank because the saved secret is never shown. Leave them
											blank to keep it, or type a new value to replace it.
										</p>
									</>
								) : (
									<p className="form-note">This provider has no editable credentials.</p>
								)}
							</>
						) : null}

						<div className="source-editor-heading">Notes</div>
						<label className="field">
							<span>Private notes about this location</span>
							<textarea
								rows={3}
								value={editDraft.notes}
								onChange={(event) => updateDraft({ notes: event.target.value })}
								placeholder="Optional. Stored in the portable data folder."
							/>
						</label>
					</div>
				) : null}
			</Modal>

			<Modal
				open={Boolean(confirmDelete)}
				onClose={() => {
					if (!deleting) setConfirmDelete(null);
				}}
				title={`Remove ${confirmDelete?.name ?? 'location'}?`}
				width={520}
				footer={
					<>
						<button
							className="btn ghost"
							onClick={() => setConfirmDelete(null)}
							disabled={deleting}
						>
							Cancel
						</button>
						<button
							className="btn danger"
							onClick={() => void remove()}
							disabled={deleting}
						>
							{deleting ? <Spinner size={14} /> : <Trash2 size={14} />}
							Remove location
						</button>
					</>
				}
			>
				<div className="stack">
					<p className="muted" style={{ lineHeight: 1.6 }}>
						This removes the location from CloudDock: its search index, thumbnails, transfer
						records, mounts, rclone remote and browser sessions for the provider are cleaned up
						too.
						{confirmDelete?.kind === 'local'
							? ' Your files on disk are never touched.'
							: ' Files inside the cloud folder are kept unless you opt in below.'}
						{confirmDelete?.encryption?.enabled
							? ' The local encryption key for this vault is removed as well.'
							: ''}
					</p>
					{confirmDelete?.kind === 'cloud' ? (
						<label className="check-row danger-check">
							<input
								type="checkbox"
								checked={deleteRemoteFiles}
								onChange={(event) => setDeleteRemoteFiles(event.target.checked)}
								disabled={deleting}
							/>
							<span>
								<strong>Also delete every file inside this cloud folder</strong>
								<small>
									Permanently purges the provider-side folder with rclone before the remote is
									removed. This cannot be undone and is never applied to local folders.
								</small>
							</span>
						</label>
					) : null}
					<p className="form-note">
						The master password, other locations and app settings are not affected.
					</p>
				</div>
			</Modal>
		</>
	);
}
