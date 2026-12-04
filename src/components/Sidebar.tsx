import { useMemo, useState } from 'react';
import {
	ArrowUpDown,
	Cloud,
	Copy,
	EyeOff,
	FolderOpen,
	HardDrive,
	LayoutDashboard,
	Palette,
	Pin,
	Plus,
	Search,
	Settings,
	SlidersHorizontal,
	Unplug
} from 'lucide-react';
import type { FileRef, Page } from '@shared/types';
import logoUrl from '../../logo.png';
import { useApp } from '../store';
import { formatBytes, formatNumber, providerLabel } from '../lib/format';
import { Spinner } from './ui';
import { SourceGlyph } from './visuals';
import { api, errorMessage } from '../lib/api';

const LIBRARY: { id: Page; label: string; icon: typeof LayoutDashboard }[] = [
	{ id: 'overview', label: 'Overview', icon: LayoutDashboard },
	{ id: 'files', label: 'Files', icon: FolderOpen },
	{ id: 'search', label: 'Search', icon: Search },
	{ id: 'duplicates', label: 'Duplicates', icon: Copy },
	{ id: 'mounts', label: 'Mounts', icon: HardDrive },
	{ id: 'transfers', label: 'Transfers', icon: ArrowUpDown }
];

const PERSONAL: { id: Page; label: string; icon: typeof LayoutDashboard }[] = [
	{ id: 'customize', label: 'Customize', icon: Palette },
	{ id: 'settings', label: 'Settings', icon: Settings }
];

function sourceItems(data: DataTransfer): FileRef[] | null {
	const raw = data.getData('application/x-clouddock-files');
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw) as FileRef[];
		return Array.isArray(parsed) ? parsed.filter((item) => item?.sourceId && item?.path) : null;
	} catch {
		return null;
	}
}

export function Sidebar() {
	const page = useApp((state) => state.page);
	const setPage = useApp((state) => state.setPage);
	const sources = useApp((state) => state.sources);
	const activeSourceId = useApp((state) => state.activeSourceId);
	const openSource = useApp((state) => state.openSource);
	const stats = useApp((state) => state.stats);
	const transfers = useApp((state) => state.transfers);
	const indexProgress = useApp((state) => state.indexProgress);
	const setAddSourceOpen = useApp((state) => state.setAddSourceOpen);
	const setSourceManagerId = useApp((state) => state.setSourceManagerId);
	const showHiddenSources = useApp((state) => state.showHiddenSources);
	const setShowHiddenSources = useApp((state) => state.setShowHiddenSources);
	const loadSources = useApp((state) => state.loadSources);
	const pushToast = useApp((state) => state.pushToast);
	const engine = useApp((state) => state.engine);
	const mounts = useApp((state) => state.mounts);
	const loadMounts = useApp((state) => state.loadMounts);
	const [dragSource, setDragSource] = useState<string | null>(null);
	const [dropTarget, setDropTarget] = useState<string | null>(null);
	const [unmountingAll, setUnmountingAll] = useState(false);

	const ordered = useMemo(
		() =>
			[...sources].sort((a, b) => {
				const pin = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
				if (pin !== 0) return pin;
				return Number(a.order ?? 0) - Number(b.order ?? 0);
			}),
		[sources]
	);
	const visible = ordered.filter((source) => showHiddenSources || !source.hidden);
	const hiddenCount = ordered.filter((source) => source.hidden).length;

	const activeTransfers = transfers.filter((job) => job.status === 'running' || job.status === 'queued').length;
	const indexedSources = sources.filter((source) => source.indexStatus === 'ready').length;
	const meter = sources.length ? Math.round((indexedSources / sources.length) * 100) : 0;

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

	const reorder = async (fromId: string, toId: string) => {
		if (fromId === toId) return;
		const list = [...visible];
		const from = list.findIndex((item) => item.id === fromId);
		const to = list.findIndex((item) => item.id === toId);
		if (from < 0 || to < 0) return;
		const [moved] = list.splice(from, 1);
		list.splice(to, 0, moved);
		try {
			await api.sources.reorder(list.map((item) => item.id));
			await loadSources();
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const handleDrop = async (event: React.DragEvent, targetId: string) => {
		event.preventDefault();
		event.stopPropagation();
		setDropTarget(null);
		const draggedSource = event.dataTransfer.getData('application/x-clouddock-source');
		if (draggedSource) {
			void reorder(draggedSource, targetId);
			return;
		}
		const items = sourceItems(event.dataTransfer);
		if (items && items.length) {
			const mode = items.every((item) => item.sourceId === targetId) ? 'move' : 'copy';
			try {
				await api.files.transfer({
					items,
					targetSourceId: targetId,
					targetPath: '',
					mode,
					conflict: 'rename'
				});
				pushToast('success', `${items.length} item${items.length === 1 ? '' : 's'} ${mode === 'move' ? 'moved' : 'copied'}.`);
			} catch (error) {
				pushToast('error', errorMessage(error));
			}
			return;
		}
		const paths = Array.from(event.dataTransfer.files)
			.map((file) => api.app.pathForFile(file))
			.filter(Boolean);
		if (paths.length) {
			try {
				await api.files.importPaths(targetId, '', paths);
				pushToast('success', `Importing ${paths.length} item${paths.length === 1 ? '' : 's'}…`);
			} catch (error) {
				pushToast('error', errorMessage(error));
			}
		}
	};

	return (
		<aside className="sidebar" data-tour="sidebar">
			<div className="sidebar-brand drag">
				<span className="brand-logo">
					<img src={logoUrl} alt="" draggable={false} />
				</span>
				<span className="wordmark">CloudDock</span>
				<span className="beta-pill">2.0</span>
			</div>

			<div className="sidebar-scroll">
				<div className="sidebar-section locations-section" data-tour="locations">
					<div className="sidebar-label">
						<span>Locations</span>
						<span className="sidebar-label-actions">
							{hiddenCount > 0 ? (
								<button
									className="icon-btn tiny no-drag"
									onClick={() => setShowHiddenSources(!showHiddenSources)}
									title={showHiddenSources ? 'Hide hidden locations' : `Show ${hiddenCount} hidden location${hiddenCount === 1 ? '' : 's'}`}
								>
									<EyeOff size={13} className={showHiddenSources ? 'active-eye' : ''} />
								</button>
							) : null}
							{mounts.length > 0 ? (
								<button
									className="icon-btn tiny no-drag sidebar-unmount-all"
									onClick={() => void unmountAllDrives()}
									disabled={unmountingAll}
									title={`Unmount all ${mounts.length} drive${mounts.length === 1 ? '' : 's'} now`}
									aria-label="Unmount all drives"
								>
									{unmountingAll ? <Spinner size={12} /> : <Unplug size={13} />}
								</button>
							) : null}
							<button
								className="icon-btn tiny no-drag"
								onClick={() => setSourceManagerId('all')}
								title="Manage locations"
								aria-label="Manage locations"
							>
								<SlidersHorizontal size={13} />
							</button>
							<button
								className="icon-btn tiny no-drag"
								onClick={() => setAddSourceOpen(true)}
								aria-label="Add a location"
								title="Add a location"
							>
								<Plus size={14} />
							</button>
						</span>
					</div>
					<div className="source-list">
						{visible.length === 0 ? (
							<button className="source-empty no-drag" onClick={() => setAddSourceOpen(true)}>
								<Plus size={14} />
								<span>Add your first location</span>
							</button>
						) : (
							visible.map((source) => {
								const progress = indexProgress[source.id];
								const scanning = source.indexStatus === 'scanning' || progress?.status === 'scanning';
								return (
									<button
										key={source.id}
										className={`source-row no-drag ${activeSourceId === source.id && page === 'files' ? 'active' : ''} ${
											source.hidden ? 'is-hidden' : ''
										} ${dropTarget === source.id ? 'drop-target' : ''}`}
										onClick={() => openSource(source.id)}
										onContextMenu={(event) => {
											event.preventDefault();
											setSourceManagerId(source.id);
										}}
										title={`${source.root}\nRight-click to manage`}
										draggable
										onDragStart={(event) => {
											event.dataTransfer.setData('application/x-clouddock-source', source.id);
											event.dataTransfer.effectAllowed = 'move';
											setDragSource(source.id);
										}}
										onDragEnd={() => {
											setDragSource(null);
											setDropTarget(null);
										}}
										onDragOver={(event) => {
											if (
												dragSource ||
												Array.from(event.dataTransfer.types).some((type) =>
													['application/x-clouddock-source', 'application/x-clouddock-files', 'Files'].includes(type)
												)
											) {
												event.preventDefault();
												event.dataTransfer.dropEffect = dragSource ? 'move' : 'copy';
												setDropTarget(source.id);
											}
										}}
										onDragLeave={() => setDropTarget((current) => (current === source.id ? null : current))}
										onDrop={(event) => void handleDrop(event, source.id)}
									>
										<SourceGlyph source={source} size="sm" />
										<span className="source-meta">
											<span className="source-name">
												{source.pinned ? <Pin size={10} className="pin-mark" /> : null}
												{source.name}
											</span>
											<span className="source-sub">
												{source.kind === 'cloud' ? providerLabel(source.provider) : 'Local disk'}
												{source.fileCount > 0 ? ` · ${formatNumber(source.fileCount)}` : ''}
											</span>
										</span>
										{scanning ? (
											<Spinner size={12} />
										) : (
											<span
												className={`status-dot ${
													source.indexStatus === 'ready'
														? 'ok'
														: source.indexStatus === 'error'
															? 'bad'
															: source.indexStatus === 'none'
																? ''
																: 'warn'
												}`}
											/>
										)}
									</button>
								);
							})
						)}
						{sources.length > 0 ? (
							<button className="source-manage-link no-drag" onClick={() => setSourceManagerId('all')}>
								<SlidersHorizontal size={12} />
								<span>Manage {sources.length} locations</span>
							</button>
						) : null}
					</div>
				</div>

				<div className="sidebar-section">
					<div className="sidebar-label">
						<span>Library</span>
					</div>
					<nav className="nav" data-tour="library-nav">
						{LIBRARY.map((item) => {
							const Icon = item.icon;
							return (
								<button
									key={item.id}
									className={`nav-item no-drag ${page === item.id ? 'active' : ''}`}
									onClick={() => setPage(item.id)}
								>
									<Icon size={16} />
									<span>{item.label}</span>
									{item.id === 'transfers' && activeTransfers > 0 ? (
										<span className="nav-badge">{activeTransfers}</span>
									) : null}
									{item.id === 'files' && sources.length > 0 ? (
										<span className="nav-hint">{sources.length}</span>
									) : null}
								</button>
							);
						})}
					</nav>
				</div>

				<div className="sidebar-section">
					<div className="sidebar-label">
						<span>Personal</span>
					</div>
					<nav className="nav">
						{PERSONAL.map((item) => {
							const Icon = item.icon;
							return (
								<button
									key={item.id}
									className={`nav-item no-drag ${page === item.id ? 'active' : ''}`}
									onClick={() => setPage(item.id)}
								>
									<Icon size={16} />
									<span>{item.label}</span>
								</button>
							);
						})}
					</nav>
				</div>
			</div>

			<div className="sidebar-footer">
				<button className="storage-card no-drag" onClick={() => setPage('overview')} title="Library overview">
					<div className="storage-top">
						<span className="storage-kicker">Indexed library</span>
						<span className="storage-files">{formatNumber(stats?.files ?? 0)} files</span>
					</div>
					<div className="storage-size">{formatBytes(stats?.size ?? 0)}</div>
					<div className="storage-meter">
						<div className="storage-meter-fill" style={{ width: `${Math.max(meter, sources.length ? 4 : 0)}%` }} />
					</div>
					<div className="storage-sub">
						{indexedSources}/{sources.length || 0} locations ready
					</div>
				</button>
				<button className="engine-chip no-drag" onClick={() => setPage('settings')}>
					<span className={`status-dot ${engine?.rclone.available ? 'ok' : 'warn'}`} />
					<span>{engine?.rclone.available ? 'Cloud engine ready' : 'Cloud engine setup'}</span>
					<Cloud size={13} />
				</button>
				<button className="add-source-btn no-drag" onClick={() => setAddSourceOpen(true)} data-tour="add-location">
					<Plus size={15} />
					<span>Add location</span>
				</button>
			</div>
		</aside>
	);
}
