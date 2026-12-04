import { useEffect, useMemo, useRef, useState } from 'react';
import {
	ArrowRightLeft,
	CheckSquare,
	ChevronRight,
	ClipboardPaste,
	Copy,
	Download,
	ExternalLink,
	FolderInput,
	FolderOpen,
	FolderPlus,
	FolderUp,
	Grid2X2,
	GripVertical,
	Info,
	List,
	Lock,
	LockKeyhole,
	MoreHorizontal,
	PanelRight,
	Pencil,
	Plus,
	RefreshCw,
	Scissors,
	Search,
	Shield,
	ShieldCheck,
	Table2,
	Trash2,
	Unlock,
	Upload,
	X
} from 'lucide-react';
import type { FileEntry, FileRef, Source, UploadOptions, VaultInfo } from '@shared/types';
import { useApp } from '../store';
import { api, errorMessage } from '../lib/api';
import { formatBytes, formatDate, providerLabel, timeAgo } from '../lib/format';
import {
	encryptedFolderFor,
	isEncryptedDestination,
	isInVault,
	vaultPathOf,
	type UploadChoice
} from '../lib/vault';
import { ConfirmDialog, EmptyState, Modal, ProgressBar, Spinner } from '../components/ui';
import { FileGlyph, FileVisual, kindOf } from '../components/visuals';
import { Inspector } from '../components/Inspector';

interface MenuState {
	x: number;
	y: number;
	entry: FileEntry | null;
	background?: boolean;
}

interface ClipboardState {
	mode: 'copy' | 'cut';
	items: FileRef[];
}

/** Read internal drag items from a DataTransfer. */
function dragItems(data: DataTransfer): FileRef[] | null {
	const raw = data.getData('application/x-clouddock-files');
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw) as FileRef[];
		return Array.isArray(parsed) ? parsed.filter((item) => item?.sourceId && item.path) : null;
	} catch {
		return null;
	}
}

function refOf(entry: FileEntry): FileRef {
	return { sourceId: entry.sourceId, path: entry.path, isDir: entry.isDir };
}

/** Keep folder contents between visits so the browser feels instant. */
const folderCache = new Map<string, { at: number; entries: FileEntry[] }>();

interface PendingAction {
	targetPath: string;
	paths?: string[];
	folder?: boolean;
	transfer?: { items: FileRef[]; mode: 'copy' | 'move'; targetSourceId: string };
}

export function FilesPage() {
	const sources = useApp((state) => state.sources);
	const activeSourceId = useApp((state) => state.activeSourceId);
	const path = useApp((state) => state.path);
	const setPath = useApp((state) => state.setPath);
	const setActiveSource = useApp((state) => state.setActiveSource);
	const view = useApp((state) => state.view);
	const setView = useApp((state) => state.setView);
	const sort = useApp((state) => state.sort);
	const setSort = useApp((state) => state.setSort);
	const setPreview = useApp((state) => state.setPreview);
	const pushToast = useApp((state) => state.pushToast);
	const loadStats = useApp((state) => state.loadStats);
	const loadSources = useApp((state) => state.loadSources);
	const indexProgress = useApp((state) => state.indexProgress);
	const setAddSourceOpen = useApp((state) => state.setAddSourceOpen);
	const setSourceManagerId = useApp((state) => state.setSourceManagerId);
	const settings = useApp((state) => state.settings);
	const saveSettings = useApp((state) => state.saveSettings);
	const inspectorOpen = settings?.inspectorOpen ?? true;

	const [rawEntries, setRawEntries] = useState<FileEntry[]>([]);
	const [loadedKey, setLoadedKey] = useState('');
	const [loading, setLoading] = useState(false);
	const [filter, setFilter] = useState('');
	const [sortAsc, setSortAsc] = useState(true);
	const [selected, setSelected] = useState<Set<string>>(new Set());
	const [anchor, setAnchor] = useState<string | null>(null);
	const [menu, setMenu] = useState<MenuState | null>(null);
	const [renaming, setRenaming] = useState<FileEntry | null>(null);
	const [renameValue, setRenameValue] = useState('');
	const [creating, setCreating] = useState(false);
	const [folderName, setFolderName] = useState('');
	const [deleting, setDeleting] = useState(false);
	const [busy, setBusy] = useState(false);
	const [refreshKey, setRefreshKey] = useState(0);
	const [clipboard, setClipboard] = useState<ClipboardState | null>(null);
	const [dropTarget, setDropTarget] = useState<string | null>(null);
	const [transferMode, setTransferMode] = useState<'copy' | 'move' | null>(null);
	const [transferSourceId, setTransferSourceId] = useState('');
	const [transferPath, setTransferPath] = useState('');
	const [vaultInfo, setVaultInfo] = useState<VaultInfo | null>(null);
	const [vaultPrompt, setVaultPrompt] = useState(false);
	const [vaultPassword, setVaultPassword] = useState('');
	const [uploadPrompt, setUploadPrompt] = useState<PendingAction | null>(null);
	const [uploadChoice, setUploadChoice] = useState<UploadChoice>('plain');
	const [marquee, setMarquee] = useState<{
		left: number;
		top: number;
		width: number;
		height: number;
	} | null>(null);
	const dragPayload = useRef<FileRef[] | null>(null);
	const areaRef = useRef<HTMLDivElement | null>(null);
	const marqueeStart = useRef<{
		x: number;
		y: number;
		additive: boolean;
		moved: boolean;
	} | null>(null);
	const suppressAreaClick = useRef(false);

	const source = sources.find((item) => item.id === activeSourceId);
	const scanning = source ? source.indexStatus === 'scanning' : false;
	const progress = source ? indexProgress[source.id] : undefined;
	const vaultEnabled = Boolean(source?.encryption?.enabled);
	const listKey = source ? `${source.id}:${path}` : '';
	const cachedEntries = listKey ? folderCache.get(listKey)?.entries : undefined;
	const entries = loadedKey === listKey ? rawEntries : cachedEntries ?? [];
	const inVaultHere = source ? isInVault(source, path) : false;
	const encryptedFolderHere = source ? encryptedFolderFor(source, path) : null;
	const currentEncrypted = inVaultHere || Boolean(encryptedFolderHere);
	const uploadTarget = uploadPrompt?.transfer
		? sources.find((item) => item.id === uploadPrompt.transfer!.targetSourceId)
		: source;

	useEffect(() => {
		if (!source) return;
		const key = `${source.id}:${path}`;
		let alive = true;
		const cached = folderCache.get(key);
		setLoading(!cached);
		api.files
			.list(source.id, path)
			.then((items) => {
				folderCache.set(key, { at: Date.now(), entries: items });
				if (!alive) return;
				setRawEntries(items);
				setLoadedKey(key);
			})
			.catch((error) => {
				if (alive) pushToast('error', errorMessage(error));
			})
			.finally(() => {
				if (alive) setLoading(false);
			});
		return () => {
			alive = false;
		};
	}, [source?.id, path, refreshKey]);

	useEffect(() => {
		setSelected(new Set());
		setAnchor(null);
	}, [listKey]);

	// Warm the large-icon view with thumbnails in the background so scrolling
	// never waits for the provider. The backend caches each result on disk.
	useEffect(() => {
		if (view !== 'grid' || !source || settings?.thumbnailPrefetch === false) return;
		const media = entries.filter(
			(entry) =>
				!entry.isDir && (kindOf(entry.ext) === 'image' || kindOf(entry.ext) === 'video')
		);
		if (media.length === 0) return;
		let cancelled = false;
		void (async () => {
			for (let index = 0; index < media.length && !cancelled; index += 4) {
				await Promise.allSettled(
					media
						.slice(index, index + 4)
						.map((entry) => api.files.thumb(entry.sourceId, entry.path))
				);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [view, loadedKey, settings?.thumbnailPrefetch, refreshKey]);

	// Mutations made by CloudDock (and finished transfers) refresh the visible
	// folder immediately instead of waiting for the periodic poll.
	useEffect(() => {
		const off = api.events.onFilesChanged((event) => {
			for (const key of [...folderCache.keys()]) {
				if (!key.startsWith(`${event.sourceId}:`)) continue;
				const keyPath = key.slice(event.sourceId.length + 1);
				if (!event.path || keyPath === event.path || keyPath === path) folderCache.delete(key);
			}
			if (!source || event.sourceId !== source.id) return;
			if (!event.path || event.path === path || path.startsWith(`${event.path}/`)) {
				setRefreshKey((value) => value + 1);
			}
		});
		return () => off();
	}, [source?.id, path]);

	// Rubber-band selection: drag from an empty part of the file area.
	useEffect(() => {
		const point = (event: MouseEvent) => {
			const area = areaRef.current;
			if (!area) return null;
			const rect = area.getBoundingClientRect();
			return {
				x: event.clientX - rect.left + area.scrollLeft,
				y: event.clientY - rect.top + area.scrollTop
			};
		};
		const move = (event: MouseEvent) => {
			const start = marqueeStart.current;
			const current = point(event);
			if (!start || !current) return;
			if (Math.abs(current.x - start.x) > 3 || Math.abs(current.y - start.y) > 3) {
				start.moved = true;
			}
			setMarquee({
				left: Math.min(start.x, current.x),
				top: Math.min(start.y, current.y),
				width: Math.abs(current.x - start.x),
				height: Math.abs(current.y - start.y)
			});
			if (start.moved) {
				event.preventDefault();
				window.getSelection()?.removeAllRanges();
			}
		};
		const up = (event: MouseEvent) => {
			const start = marqueeStart.current;
			const area = areaRef.current;
			if (!start || !area) return;
			marqueeStart.current = null;
			setMarquee(null);
			if (!start.moved) return;
			suppressAreaClick.current = true;
			const current = point(event);
			if (!current) return;
			const box = {
				left: Math.min(start.x, current.x),
				top: Math.min(start.y, current.y),
				width: Math.abs(current.x - start.x),
				height: Math.abs(current.y - start.y)
			};
			const hits: string[] = [];
			const areaRect = area.getBoundingClientRect();
			area.querySelectorAll<HTMLElement>('[data-file-path]').forEach((element) => {
				const rect = element.getBoundingClientRect();
				const left = rect.left - areaRect.left + area.scrollLeft;
				const top = rect.top - areaRect.top + area.scrollTop;
				const intersects =
					left < box.left + box.width &&
					left + rect.width > box.left &&
					top < box.top + box.height &&
					top + rect.height > box.top;
				const filePath = element.dataset.filePath;
				if (intersects && filePath) hits.push(filePath);
			});
			setSelected((currentSelection) => {
				if (!start.additive) return new Set(hits);
				const next = new Set(currentSelection);
				for (const hit of hits) next.add(hit);
				return next;
			});
			if (hits.length > 0) setAnchor(hits[hits.length - 1]);
		};
		window.addEventListener('mousemove', move);
		window.addEventListener('mouseup', up);
		return () => {
			window.removeEventListener('mousemove', move);
			window.removeEventListener('mouseup', up);
		};
	}, []);

	useEffect(() => {
		if (!source || !vaultEnabled) {
			setVaultInfo(null);
			return;
		}
		let alive = true;
		api.sources
			.vault(source.id)
			.then((info) => {
				if (alive) setVaultInfo(info);
			})
			.catch(() => undefined);
		return () => {
			alive = false;
		};
	}, [source?.id, vaultEnabled, refreshKey]);

	const refresh = () => setRefreshKey((value) => value + 1);

	const sorted = useMemo(() => {
		const filtered = entries.filter((entry) =>
			filter ? entry.name.toLowerCase().includes(filter.toLowerCase()) : true
		);
		const direction = sortAsc ? 1 : -1;
		return [...filtered].sort((a, b) => {
			if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
			if (sort === 'modified') return (a.modified - b.modified) * direction;
			if (sort === 'size') return (a.size - b.size) * direction;
			if (sort === 'type')
				return a.ext.localeCompare(b.ext) * direction || a.name.localeCompare(b.name);
			return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) * direction;
		});
	}, [entries, filter, sort, sortAsc]);

	const chooseSort = (key: typeof sort) => {
		if (sort === key) {
			setSortAsc((value) => !value);
			return;
		}
		setSort(key);
		setSortAsc(key === 'name' || key === 'type');
	};

	const breadcrumbs = path ? path.split('/').filter(Boolean) : [];
	const selectedEntries = entries.filter((entry) => selected.has(entry.path));
	const selectedBytes = selectedEntries.reduce((sum, entry) => sum + (entry.isDir ? 0 : entry.size), 0);
	const vaultLocked = vaultInfo ? vaultInfo.locked : false;

	const selectEntry = (entry: FileEntry, event: React.MouseEvent) => {
		const additive = event.ctrlKey || event.metaKey;
		const range = event.shiftKey;
		if (range && anchor) {
			const from = sorted.findIndex((item) => item.path === anchor);
			const to = sorted.findIndex((item) => item.path === entry.path);
			if (from >= 0 && to >= 0) {
				const [start, end] = from < to ? [from, to] : [to, from];
				setSelected(new Set(sorted.slice(start, end + 1).map((item) => item.path)));
				return;
			}
		}
		if (additive) {
			setSelected((current) => {
				const next = new Set(current);
				if (next.has(entry.path)) next.delete(entry.path);
				else next.add(entry.path);
				return next;
			});
			setAnchor(entry.path);
			return;
		}
		setSelected(new Set([entry.path]));
		setAnchor(entry.path);
	};

	const openEntry = (entry: FileEntry) => {
		if (entry.encrypted && vaultLocked) {
			setVaultPrompt(true);
			return;
		}
		if (entry.isDir) {
			setPath(entry.path);
		} else {
			setPreview({ sourceId: entry.sourceId, path: entry.path, name: entry.name });
		}
	};

	const goUp = () => {
		if (!path) return;
		const parts = path.split('/').filter(Boolean);
		parts.pop();
		setPath(parts.join('/'));
	};

	const indexSource = async () => {
		if (!source) return;
		try {
			await api.sources.index(source.id);
			pushToast('info', `Indexing ${source.name}…`);
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const doRename = async () => {
		if (!renaming || !source) return;
		setBusy(true);
		try {
			const next = await api.files.rename(source.id, renaming.path, renameValue);
			pushToast('success', `Renamed to ${next.split('/').pop()}`);
			setRenaming(null);
			refresh();
			void loadStats();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setBusy(false);
		}
	};

	const doCreateFolder = async () => {
		if (!source) return;
		setBusy(true);
		try {
			await api.files.mkdir(source.id, path, folderName);
			pushToast('success', 'Folder created');
			setCreating(false);
			setFolderName('');
			refresh();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setBusy(false);
		}
	};

	const doDelete = async () => {
		if (!source) return;
		setBusy(true);
		try {
			const result = await api.files.remove(
				selectedEntries.map((entry) => ({ sourceId: source.id, path: entry.path, isDir: entry.isDir }))
			);
			if (result.errors.length) {
				pushToast('error', `${result.deleted} deleted, ${result.errors.length} failed: ${result.errors[0]}`);
			} else {
				pushToast(
					'success',
					`${result.deleted} item${result.deleted === 1 ? '' : 's'} ${
						source.kind === 'local' ? 'moved to the Recycle Bin' : 'deleted'
					}`
				);
			}
			setDeleting(false);
			setSelected(new Set());
			refresh();
			void loadStats();
			void loadSources();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setBusy(false);
		}
	};

	const download = async (entry: FileEntry) => {
		try {
			const job = await api.files.download(entry.sourceId, entry.path);
			if (job) pushToast('info', `Downloading ${entry.name}…`);
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const executePending = async (pending: PendingAction, choice: UploadChoice) => {
		if (!source) return;
		try {
			if (pending.transfer) {
				const count = pending.transfer.items.length;
				await api.files.transfer({
					items: pending.transfer.items,
					targetSourceId: pending.transfer.targetSourceId,
					targetPath: pending.targetPath,
					mode: pending.transfer.mode,
					conflict: 'rename',
					encrypt: choice === 'vault' ? true : undefined,
					encryptHere: choice === 'here' ? true : undefined
				});
				pushToast(
					'success',
					`${count} item${count === 1 ? '' : 's'} ${pending.transfer.mode === 'move' ? 'moved' : 'copied'}.`
				);
			} else {
				const options: UploadOptions = { folder: pending.folder };
				if (choice === 'vault') options.encrypt = true;
				if (choice === 'here') options.encryptHere = true;
				const jobs = pending.paths
					? await api.files.importPaths(source.id, pending.targetPath, pending.paths, options)
					: await api.files.upload(source.id, pending.targetPath, options);
				if (jobs.length) {
					pushToast('info', `Uploading ${jobs.length} item${jobs.length === 1 ? '' : 's'}…`);
				}
			}
			window.setTimeout(() => {
				refresh();
				void loadStats();
			}, 1200);
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const requestUpload = (targetPath: string, paths?: string[], folder?: boolean) => {
		if (!source) return;
		const encryptedDestination =
			isInVault(source, targetPath) || Boolean(encryptedFolderFor(source, targetPath));
		if (!vaultEnabled || encryptedDestination) {
			void executePending({ targetPath, paths, folder }, 'auto');
			return;
		}
		setUploadChoice(settings?.encryptUploadsByDefault ? 'vault' : 'plain');
		setUploadPrompt({ targetPath, paths, folder });
	};

	const requestTransfer = (
		target: Source,
		targetPath: string,
		items: FileRef[],
		mode: 'copy' | 'move'
	) => {
		const encryptedDestination =
			isInVault(target, targetPath) || Boolean(encryptedFolderFor(target, targetPath));
		if (!target.encryption?.enabled || encryptedDestination) {
			void executePending(
				{ targetPath, transfer: { items, mode, targetSourceId: target.id } },
				'auto'
			);
			return;
		}
		setUploadChoice(settings?.encryptUploadsByDefault ? 'vault' : 'plain');
		setUploadPrompt({ targetPath, transfer: { items, mode, targetSourceId: target.id } });
	};

	const upload = async (folder = false) => {
		requestUpload(path, undefined, folder);
	};

	const copyPath = async (entry: FileEntry) => {
		if (!source) return;
		const full =
			source.kind === 'local'
				? `${source.root}\\${entry.path.replace(/\//g, '\\')}`
				: `${source.root}/${entry.path}`;
		await navigator.clipboard.writeText(full);
		pushToast('success', 'Path copied');
	};

	const markClipboard = (mode: 'copy' | 'cut') => {
		if (selectedEntries.length === 0) return;
		setClipboard({ mode, items: selectedEntries.map(refOf) });
		pushToast('info', `${selectedEntries.length} item${selectedEntries.length === 1 ? '' : 's'} ${mode === 'cut' ? 'cut' : 'copied'}. Ctrl+V to paste.`);
	};

	const pasteInto = (targetPath: string) => {
		if (!clipboard || !source) return;
		const mode = clipboard.mode === 'cut' ? 'move' : 'copy';
		requestTransfer(source, targetPath, clipboard.items, mode);
		if (mode === 'move') setClipboard(null);
	};

	const runTransfer = async () => {
		if (!transferMode || selectedEntries.length === 0) return;
		if (!transferSourceId) {
			pushToast('error', 'Choose a destination location.');
			return;
		}
		const target = sources.find((item) => item.id === transferSourceId);
		if (!target) {
			pushToast('error', 'Choose a destination location.');
			return;
		}
		requestTransfer(
			target,
			transferPath.trim().replace(/^\/+|\/+$/g, ''),
			selectedEntries.map(refOf),
			transferMode
		);
		setTransferMode(null);
		setSelected(new Set());
	};

	const doDrop = async (event: React.DragEvent, targetPath: string) => {
		event.preventDefault();
		event.stopPropagation();
		setDropTarget(null);
		if (!source) return;
		const internal = dragItems(event.dataTransfer) ?? dragPayload.current;
		dragPayload.current = null;
		if (internal && internal.length) {
			const same = internal.every((item) => item.sourceId === source.id);
			const parentOf = (value: string) => value.split('/').slice(0, -1).join('/');
			const noop = internal.some(
				(item) => item.sourceId === source.id && parentOf(item.path) === targetPath
			);
			if (same && noop) return;
			const insideOwnPath = internal.some(
				(item) => item.sourceId === source.id && (item.path === targetPath || targetPath.startsWith(`${item.path}/`))
			);
			if (same && insideOwnPath && targetPath !== '') {
				pushToast('error', 'A folder cannot be pasted inside itself.');
				return;
			}
			requestTransfer(source, targetPath, internal, event.ctrlKey || !same ? 'copy' : 'move');
			return;
		}
		const paths = Array.from(event.dataTransfer.files)
			.map((file) => {
				try {
					return api.app.pathForFile(file);
				} catch {
					return '';
				}
			})
			.filter(Boolean);
		if (paths.length) {
			requestUpload(targetPath, paths);
		}
	};

	const unlockVault = async () => {
		if (!source) return;
		setBusy(true);
		try {
			await api.sources.unlockVault(source.id, vaultPassword);
			pushToast('success', 'Vault unlocked for this session.');
			setVaultPrompt(false);
			setVaultPassword('');
			await loadSources();
			refresh();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setBusy(false);
		}
	};

	const lockVault = async () => {
		if (!source) return;
		try {
			await api.sources.lockVault(source.id);
			pushToast('info', 'Vault locked. Encrypted files stay ciphertext on the provider.');
			await loadSources();
			if (currentEncrypted) setPath('');
			refresh();
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	useEffect(() => {
		const close = () => setMenu(null);
		const key = (event: KeyboardEvent) => {
			const typing =
				event.target instanceof HTMLInputElement ||
				event.target instanceof HTMLTextAreaElement ||
				(event.target instanceof HTMLElement && event.target.isContentEditable);
			if (event.key === 'Escape') {
				setMenu(null);
				setSelected(new Set());
				return;
			}
			if (typing) return;
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
				event.preventDefault();
				setSelected(new Set(sorted.map((entry) => entry.path)));
				return;
			}
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && selected.size > 0) {
				event.preventDefault();
				markClipboard('copy');
				return;
			}
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'x' && selected.size > 0) {
				event.preventDefault();
				markClipboard('cut');
				return;
			}
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v' && clipboard) {
				event.preventDefault();
				void pasteInto(path);
				return;
			}
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'u') {
				event.preventDefault();
				void upload();
				return;
			}
			if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'n') {
				event.preventDefault();
				setCreating(true);
				return;
			}
			if (event.key === 'F2' && selectedEntries.length === 1) {
				event.preventDefault();
				setRenaming(selectedEntries[0]);
				setRenameValue(selectedEntries[0].name);
				return;
			}
			if (event.key === 'Enter' && selectedEntries.length > 0) {
				event.preventDefault();
				openEntry(selectedEntries[0]);
				return;
			}
			if (event.key === 'Backspace') {
				event.preventDefault();
				goUp();
				return;
			}
			if (event.key === 'Delete' && selected.size > 0) {
				event.preventDefault();
				setDeleting(true);
			}
		};
		window.addEventListener('click', close);
		window.addEventListener('keydown', key);
		return () => {
			window.removeEventListener('click', close);
			window.removeEventListener('keydown', key);
		};
	}, [selected, sorted, clipboard, path]);

	if (!source) {
		return (
			<div className="page" data-tour="page-files">
				<div className="page-heading">
					<div>
						<h2>Files</h2>
						<p>Browse local and cloud sources without copying anything.</p>
					</div>
				</div>
				{sources.length === 0 ? (
					<EmptyState
						icon={<FolderOpen size={30} />}
						title="No sources yet"
						description="Add a local folder, an entire drive, or a cloud account to start browsing."
						action={
							<button className="btn primary" onClick={() => setAddSourceOpen(true)}>
								<Plus size={16} /> Add source
							</button>
						}
					/>
				) : (
					<div className="panel">
						<div className="panel-head">
							<div>
								<h3>Choose a source</h3>
								<p>Pick where you want to browse.</p>
							</div>
						</div>
						<div className="source-picker">
							{sources.map((item) => (
								<button key={item.id} className="source-picker-row" onClick={() => setActiveSource(item.id)}>
									<span className="picker-dot" style={{ background: item.color }} />
									<span>
										<strong>{item.name}</strong>
										<small>
											{providerLabel(item.provider)} · {formatBytes(item.totalSize)}
										</small>
									</span>
									<ChevronRight size={15} />
								</button>
							))}
						</div>
					</div>
				)}
			</div>
		);
	}

	const renderDragProps = (entry: FileEntry) => ({
		draggable: true,
		onDragStart: (event: React.DragEvent) => {
			const items = selected.has(entry.path) && selectedEntries.length > 0 ? selectedEntries.map(refOf) : [refOf(entry)];
			dragPayload.current = items;
			event.dataTransfer.setData('application/x-clouddock-files', JSON.stringify(items));
			event.dataTransfer.setData('text/plain', items.map((item) => item.path).join('\n'));
			event.dataTransfer.effectAllowed = 'copyMove';
		},
		onDragEnd: () => {
			dragPayload.current = null;
			setDropTarget(null);
		}
	});

	return (
		<div className="page files-page" data-tour="page-files">
			<div className={`files-workspace ${inspectorOpen ? 'with-inspector' : ''}`}>
				<div className="files-main">
					<div className="files-commandbar">
						<button className="cmd" onClick={() => setCreating(true)} title="New folder (Ctrl+Shift+N)">
							<FolderPlus size={17} />
							<span>New folder</span>
						</button>
						<button className="cmd" onClick={() => void upload()} title="Upload files (Ctrl+U)">
							<Upload size={17} />
							<span>Upload</span>
						</button>
						<span className="cmd-sep" />
						<button
							className="cmd"
							onClick={() => markClipboard('copy')}
							disabled={selected.size === 0}
							title="Copy (Ctrl+C)"
						>
							<Copy size={16} />
							<span>Copy</span>
						</button>
						<button
							className="cmd"
							onClick={() => markClipboard('cut')}
							disabled={selected.size === 0}
							title="Cut (Ctrl+X)"
						>
							<Scissors size={16} />
							<span>Cut</span>
						</button>
						<button
							className="cmd"
							onClick={() => void pasteInto(path)}
							disabled={!clipboard}
							title="Paste (Ctrl+V)"
						>
							<ClipboardPaste size={16} />
							<span>Paste</span>
						</button>
						<button
							className="cmd"
							onClick={() => {
								const entry = selectedEntries[0];
								if (!entry) return;
								setRenaming(entry);
								setRenameValue(entry.name);
							}}
							disabled={selectedEntries.length !== 1}
							title="Rename (F2)"
						>
							<Pencil size={16} />
							<span>Rename</span>
						</button>
						<button
							className="cmd danger"
							onClick={() => setDeleting(true)}
							disabled={selected.size === 0}
							title="Delete"
						>
							<Trash2 size={16} />
							<span>Delete</span>
						</button>
						<span className="cmd-sep" />
						<button
							className="cmd"
							onClick={() => setSelected(new Set(sorted.map((entry) => entry.path)))}
							disabled={sorted.length === 0}
							title="Select all (Ctrl+A)"
						>
							<CheckSquare size={16} />
							<span>Select all</span>
						</button>
						{selected.size > 0 ? (
							<button
								className="cmd"
								onClick={() =>
									setSelected(
										(current) =>
											new Set(
												sorted
													.filter((entry) => !current.has(entry.path))
													.map((entry) => entry.path)
											)
									)
								}
								title="Invert selection"
							>
								<ArrowRightLeft size={16} />
								<span>Invert</span>
							</button>
						) : null}
						<span className="cmd-sep" />
						<button className="cmd" onClick={refresh} title="Refresh">
							{loading ? <Spinner size={16} /> : <RefreshCw size={16} />}
							<span>Refresh</span>
						</button>
						<div className="cmd-spacer" />
						<div className="segmented view-switch" title="Change view">
							<button
								className={view === 'details' ? 'active' : ''}
								onClick={() => setView('details')}
								title="Details"
							>
								<Table2 size={15} />
							</button>
							<button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')} title="List">
								<List size={15} />
							</button>
							<button className={view === 'grid' ? 'active' : ''} onClick={() => setView('grid')} title="Large icons">
								<Grid2X2 size={15} />
							</button>
						</div>
					</div>
					<div className="files-toolbar">
						<div className="crumbs">
							<button className="icon-btn tiny" onClick={goUp} disabled={!path} title="Up one folder">
								<FolderUp size={14} />
							</button>
							<button
								className={`crumb root ${dropTarget === 'crumb:' ? 'drop-target' : ''}`}
								onClick={() => setPath('')}
								onDragOver={(event) => {
									event.preventDefault();
									setDropTarget('crumb:');
								}}
								onDragLeave={() => setDropTarget(null)}
								onDrop={(event) => void doDrop(event, '')}
							>
								{source.name}
							</button>
							{breadcrumbs.map((segment, index) => {
								const target = breadcrumbs.slice(0, index + 1).join('/');
								return (
									<span key={target} className="crumb-wrap">
										<ChevronRight size={13} />
										<button
											className={`crumb ${dropTarget === `crumb:${target}` ? 'drop-target' : ''}`}
											onClick={() => setPath(target)}
											onDragOver={(event) => {
												event.preventDefault();
												setDropTarget(`crumb:${target}`);
											}}
											onDragLeave={() => setDropTarget(null)}
											onDrop={(event) => void doDrop(event, target)}
										>
											{segment}
										</button>
									</span>
								);
							})}
						</div>
						<div className="toolbar-actions">
							<div className="inline-filter">
								<Search size={14} />
								<input
									value={filter}
									onChange={(event) => setFilter(event.target.value)}
									placeholder="Filter folder"
									spellCheck={false}
								/>
							</div>
							<select
								className="select small"
								value={sort}
								onChange={(event) => setSort(event.target.value as typeof sort)}
								title="Sort"
							>
								<option value="name">Name</option>
								<option value="modified">Modified</option>
								<option value="size">Size</option>
								<option value="type">Type</option>
							</select>
							<button
								className={`icon-btn ${inspectorOpen ? 'active' : ''}`}
								onClick={() => void saveSettings({ inspectorOpen: !inspectorOpen })}
								title={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
								aria-label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
							>
								<PanelRight size={16} />
							</button>
							{vaultEnabled ? (
								<span
									className={`encrypt-toggle ${currentEncrypted ? 'on' : ''}`}
									title={
										currentEncrypted
											? 'This folder is encrypted. Uploads here stay encrypted in place.'
											: 'Encryption is available. Uploads ask whether to use the vault, encrypt here, or stay plain.'
									}
								>
									<ShieldCheck size={14} />
									<span>{currentEncrypted ? (inVaultHere ? 'Vault' : 'Encrypted') : 'Encryption on'}</span>
								</span>
							) : (
								<button
									className="icon-btn"
									title="Set up encryption for this location"
									onClick={() => pushToast('info', 'Open Settings → Encryption to create a vault for this location.')}
								>
									<Shield size={16} />
								</button>
							)}
							<button className="icon-btn" onClick={() => setSourceManagerId('all')} title="Manage locations">
								<MoreHorizontal size={16} />
							</button>
						</div>
					</div>

					{vaultEnabled ? (
						<div className={`vault-banner ${vaultLocked ? 'locked' : 'unlocked'}`}>
							{ vaultLocked ? <LockKeyhole size={15} /> : <ShieldCheck size={15} /> }
							<span>
								<strong>{vaultInfo?.path || 'CloudDockVault'}</strong> · encrypted vault ·{' '}
								{vaultInfo ? `${vaultInfo.files} file${vaultInfo.files === 1 ? '' : 's'}` : '…'}
								{vaultLocked ? ' · locked' : ' · unlocked for this session'}
							</span>
							{vaultLocked ? (
								<button className="btn ghost small" onClick={() => setVaultPrompt(true)}>
									<Unlock size={13} /> Unlock
								</button>
							) : (
								<button className="btn ghost small" onClick={() => void lockVault()}>
									<Lock size={13} /> Lock now
								</button>
							)}
						</div>
					) : source.kind === 'cloud' ? (
						<div className="cloud-banner">
							<Info size={15} />
							<span>
								Live from <strong>{providerLabel(source.provider)}</strong>. Index this source to include it in
								global search and duplicate scans.
							</span>
							<button className="btn ghost small" onClick={indexSource} disabled={scanning}>
								{scanning ? <Spinner size={13} /> : null}
								{scanning ? 'Indexing…' : 'Index source'}
							</button>
						</div>
					) : scanning ? (
						<div className="cloud-banner">
							<Spinner size={14} />
							<span>
								Indexing {progress?.current ?? source.name} · {progress?.files ?? 0} files
							</span>
							<div className="banner-progress">
								<ProgressBar value={0} indeterminate />
							</div>
							<button className="btn ghost small" onClick={() => api.sources.cancelIndex(source.id)}>
								Cancel
							</button>
						</div>
					) : null}

					<div
						className={`file-area ${view} ${dropTarget === 'area' ? 'drop-target' : ''}`}
						ref={areaRef}
						onMouseDown={(event) => {
							if (event.button !== 0 || event.target !== event.currentTarget) return;
							const area = areaRef.current;
							if (!area) return;
							const rect = area.getBoundingClientRect();
							marqueeStart.current = {
								x: event.clientX - rect.left + area.scrollLeft,
								y: event.clientY - rect.top + area.scrollTop,
								additive: event.ctrlKey || event.metaKey,
								moved: false
							};
						}}
						onDragOver={(event) => {
							event.preventDefault();
							event.dataTransfer.dropEffect = event.ctrlKey ? 'copy' : 'move';
							setDropTarget('area');
						}}
						onDragLeave={(event) => {
							if (event.currentTarget === event.target) setDropTarget(null);
						}}
						onDrop={(event) => void doDrop(event, path)}
						onClick={(event) => {
							if (suppressAreaClick.current) {
								suppressAreaClick.current = false;
								return;
							}
							if (event.target === event.currentTarget) setSelected(new Set());
						}}
					>
						{marquee ? (
							<div
								className="marquee-box"
								style={{
									left: marquee.left,
									top: marquee.top,
									width: marquee.width,
									height: marquee.height
								}}
							/>
						) : null}
						{loading && entries.length === 0 ? (
							<div className="file-loading">
								<Spinner size={20} />
								<span>Reading folder…</span>
							</div>
						) : sorted.length === 0 ? (
							<EmptyState
								icon={<FolderOpen size={28} />}
								title={filter ? 'Nothing matches that filter' : 'This folder is empty'}
								description={
									filter
										? 'Try a different name.'
										: 'Drop files here, upload them, or create a folder to get started.'
								}
								action={
									<button className="btn primary" onClick={() => void upload()}>
										<Upload size={15} /> Upload files
									</button>
								}
							/>
						) : view === 'grid' ? (
							<div className="file-grid">
								{sorted.map((entry) => (
									<div
										key={entry.path}
										data-file-path={entry.path}
										className={`file-card ${selected.has(entry.path) ? 'selected' : ''} ${
											dropTarget === entry.path ? 'drop-target' : ''
										}`}
										onClick={(event) => selectEntry(entry, event)}
										onDoubleClick={() => openEntry(entry)}
										onContextMenu={(event) => {
											event.preventDefault();
											if (!selected.has(entry.path)) {
												setSelected(new Set([entry.path]));
												setAnchor(entry.path);
											}
											setMenu({ x: event.clientX, y: event.clientY, entry });
										}}
										{...renderDragProps(entry)}
										onDragOver={(event) => {
											if (!entry.isDir) return;
											event.preventDefault();
											event.stopPropagation();
											setDropTarget(entry.path);
										}}
										onDragLeave={(event) => {
											event.stopPropagation();
											if (dropTarget === entry.path) setDropTarget(null);
										}}
										onDrop={(event) => {
											if (!entry.isDir) return;
											void doDrop(event, entry.path);
										}}
									>
										<FileVisual
											sourceId={entry.sourceId}
											path={entry.path}
											ext={entry.ext}
											isDir={entry.isDir}
											iconSize={30}
										/>
										<div className="file-card-name" title={entry.name}>
											{entry.encrypted ? <ShieldCheck size={11} className="vault-mark" /> : null}
											{entry.name}
										</div>
										<div className="file-card-meta">
											{entry.isDir
												? entry.isVault
													? 'Encrypted vault'
													: entry.encrypted
														? 'Encrypted folder'
														: 'Folder'
												: formatBytes(entry.size)}
											<span>·</span>
											{timeAgo(entry.modified)}
										</div>
										<button
											className="file-more"
											onClick={(event) => {
												event.stopPropagation();
												if (!selected.has(entry.path)) setSelected(new Set([entry.path]));
												const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
												setMenu({ x: rect.left, y: rect.bottom + 4, entry });
											}}
											aria-label="More"
										>
											<MoreHorizontal size={15} />
										</button>
										<button
											className="file-drag-handle"
											title="Drag to Explorer"
											draggable
											onDragStart={(event) => {
												event.stopPropagation();
												void api.files.startDrag([refOf(entry)]).catch(() => undefined);
											}}
											onClick={(event) => event.stopPropagation()}
										>
											<GripVertical size={12} />
										</button>
									</div>
								))}
							</div>
						) : view === 'details' ? (
							<div className="file-table details">
								<div className="file-row head">
									<button
										className={`col-sort name ${sort === 'name' ? 'active' : ''}`}
										onClick={() => chooseSort('name')}
									>
										Name <span>{sort === 'name' ? (sortAsc ? '▲' : '▼') : ''}</span>
									</button>
									<button
										className={`col-sort ${sort === 'modified' ? 'active' : ''}`}
										onClick={() => chooseSort('modified')}
									>
										Date modified <span>{sort === 'modified' ? (sortAsc ? '▲' : '▼') : ''}</span>
									</button>
									<button
										className={`col-sort ${sort === 'type' ? 'active' : ''}`}
										onClick={() => chooseSort('type')}
									>
										Type <span>{sort === 'type' ? (sortAsc ? '▲' : '▼') : ''}</span>
									</button>
									<button
										className={`col-sort ${sort === 'size' ? 'active' : ''}`}
										onClick={() => chooseSort('size')}
									>
										Size <span>{sort === 'size' ? (sortAsc ? '▲' : '▼') : ''}</span>
									</button>
									<span />
								</div>
								{sorted.map((entry) => (
									<div
										key={entry.path}
										data-file-path={entry.path}
										className={`file-row details-row ${selected.has(entry.path) ? 'selected' : ''} ${
											dropTarget === entry.path ? 'drop-target' : ''
										}`}
										onClick={(event) => selectEntry(entry, event)}
										onDoubleClick={() => openEntry(entry)}
										onContextMenu={(event) => {
											event.preventDefault();
											if (!selected.has(entry.path)) {
												setSelected(new Set([entry.path]));
												setAnchor(entry.path);
											}
											setMenu({ x: event.clientX, y: event.clientY, entry });
										}}
										{...renderDragProps(entry)}
										onDragOver={(event) => {
											if (!entry.isDir) return;
											event.preventDefault();
											event.stopPropagation();
											setDropTarget(entry.path);
										}}
										onDragLeave={(event) => {
											event.stopPropagation();
											if (dropTarget === entry.path) setDropTarget(null);
										}}
										onDrop={(event) => {
											if (!entry.isDir) return;
											void doDrop(event, entry.path);
										}}
									>
										<span className="file-name">
											<FileGlyph ext={entry.ext} isDir={entry.isDir} size={18} />
											<span title={entry.name}>{entry.name}</span>
											{entry.encrypted ? <ShieldCheck size={11} className="vault-mark" /> : null}
										</span>
										<span className="muted">{formatDate(entry.modified)}</span>
										<span className="muted">
											{entry.isDir
												? entry.isVault
													? 'Encrypted vault'
													: entry.encrypted
														? 'Encrypted folder'
														: 'File folder'
												: entry.ext
													? `${entry.ext.toUpperCase()} file`
													: 'File'}
										</span>
										<span className="mono">{entry.isDir ? '—' : formatBytes(entry.size)}</span>
										<span className="row-actions">
											<button
												className="icon-btn tiny"
												title="Drag to Explorer"
												draggable
												onDragStart={(event) => {
													event.stopPropagation();
													void api.files.startDrag([refOf(entry)]).catch(() => undefined);
												}}
												onClick={(event) => event.stopPropagation()}
											>
												<GripVertical size={13} />
											</button>
											<button
												className="icon-btn tiny"
												onClick={(event) => {
													event.stopPropagation();
													if (!selected.has(entry.path)) setSelected(new Set([entry.path]));
													const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
													setMenu({ x: rect.left - 150, y: rect.bottom + 4, entry });
												}}
											>
												<MoreHorizontal size={15} />
											</button>
										</span>
									</div>
								))}
							</div>
						) : (
							<div className="file-table">
								<div className="file-row head">
									<span>Name</span>
									<span>Size</span>
									<span>Modified</span>
									<span>Type</span>
									<span />
								</div>
								{sorted.map((entry) => (
									<div
										key={entry.path}
										data-file-path={entry.path}
										className={`file-row ${selected.has(entry.path) ? 'selected' : ''} ${
											dropTarget === entry.path ? 'drop-target' : ''
										}`}
										onClick={(event) => selectEntry(entry, event)}
										onDoubleClick={() => openEntry(entry)}
										onContextMenu={(event) => {
											event.preventDefault();
											if (!selected.has(entry.path)) {
												setSelected(new Set([entry.path]));
												setAnchor(entry.path);
											}
											setMenu({ x: event.clientX, y: event.clientY, entry });
										}}
										{...renderDragProps(entry)}
										onDragOver={(event) => {
											if (!entry.isDir) return;
											event.preventDefault();
											event.stopPropagation();
											setDropTarget(entry.path);
										}}
										onDragLeave={(event) => {
											event.stopPropagation();
											if (dropTarget === entry.path) setDropTarget(null);
										}}
										onDrop={(event) => {
											if (!entry.isDir) return;
											void doDrop(event, entry.path);
										}}
									>
										<span className="file-name">
											<FileGlyph ext={entry.ext} isDir={entry.isDir} size={18} />
											<span title={entry.name}>{entry.name}</span>
											{entry.encrypted ? <ShieldCheck size={11} className="vault-mark" /> : null}
										</span>
										<span className="mono">{entry.isDir ? '—' : formatBytes(entry.size)}</span>
										<span>{formatDate(entry.modified)}</span>
										<span className="muted">
											{entry.isDir
												? entry.isVault
													? 'Vault'
													: entry.encrypted
														? 'Encrypted'
														: 'Folder'
												: entry.ext.toUpperCase() || 'File'}
										</span>
										<span className="row-actions">
											<button
												className="icon-btn tiny"
												title="Drag to Explorer"
												draggable
												onDragStart={(event) => {
													event.stopPropagation();
													void api.files.startDrag([refOf(entry)]).catch(() => undefined);
												}}
												onClick={(event) => event.stopPropagation()}
											>
												<GripVertical size={13} />
											</button>
											<button
												className="icon-btn tiny"
												onClick={(event) => {
													event.stopPropagation();
													if (!selected.has(entry.path)) setSelected(new Set([entry.path]));
													const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
													setMenu({ x: rect.left - 150, y: rect.bottom + 4, entry });
												}}
											>
												<MoreHorizontal size={15} />
											</button>
										</span>
									</div>
								))}
							</div>
						)}
					</div>

					<div className="file-footer">
						<span>
							{sorted.length} item{sorted.length === 1 ? '' : 's'}
							{filter ? ` · filtered from ${entries.length}` : ''}
							{selected.size > 0
								? ` · ${selected.size} selected${selectedBytes > 0 ? ` (${formatBytes(selectedBytes)})` : ''}`
								: ''}
						</span>
						<span className="muted">
							{source.name}
							{path ? ` › ${path.split('/').join(' › ')}` : ''}
							{clipboard ? ` · clipboard: ${clipboard.items.length} ${clipboard.mode}` : ''}
						</span>
					</div>
				</div>
				{inspectorOpen ? (
					<Inspector
						source={source}
						selected={selectedEntries}
						scanning={scanning}
						onOpen={openEntry}
						onDownload={(entry) => void download(entry)}
						onReveal={(entry) =>
							void api.files
								.reveal(entry.sourceId, entry.path)
								.catch((error) => pushToast('error', errorMessage(error)))
						}
						onRename={(entry) => {
							setRenaming(entry);
							setRenameValue(entry.name);
						}}
						onDelete={() => setDeleting(true)}
						onIndex={indexSource}
					/>
				) : null}
			</div>

			{menu ? (
				<div
					className="context-menu"
					style={{
						left: Math.max(8, Math.min(menu.x, window.innerWidth - 240)),
						top: Math.max(8, Math.min(menu.y, window.innerHeight - (menu.entry ? 460 : 240)))
					}}
					onClick={(event) => event.stopPropagation()}
				>
					{menu.entry ? (
						<>
							<button
								onClick={() => {
									openEntry(menu.entry!);
									setMenu(null);
								}}
							>
								{menu.entry.isDir ? <FolderOpen size={14} /> : <ExternalLink size={14} />}
								{menu.entry.isDir ? 'Open folder' : 'Preview'}
							</button>
							<button
								onClick={() => {
									void download(menu.entry!);
									setMenu(null);
								}}
							>
								<Download size={14} /> Download a copy
							</button>
							<div className="menu-sep" />
							<button
								onClick={() => {
									markClipboard('copy');
									setMenu(null);
								}}
							>
								<Copy size={14} /> Copy <kbd>Ctrl+C</kbd>
							</button>
							<button
								onClick={() => {
									markClipboard('cut');
									setMenu(null);
								}}
							>
								<Scissors size={14} /> Cut <kbd>Ctrl+X</kbd>
							</button>
							{clipboard ? (
								<button
									onClick={() => {
										void pasteInto(menu.entry!.isDir ? menu.entry!.path : path);
										setMenu(null);
									}}
								>
									<ClipboardPaste size={14} /> Paste {menu.entry.isDir ? 'into folder' : 'here'}
								</button>
							) : null}
							<button
								onClick={() => {
									setTransferMode('copy');
									setTransferSourceId(source.id);
									setTransferPath(menu.entry!.isDir ? menu.entry!.path : path);
									setMenu(null);
								}}
							>
								<ArrowRightLeft size={14} /> Copy to another drive…
							</button>
							<button
								onClick={() => {
									setTransferMode('move');
									setTransferSourceId(source.id);
									setTransferPath(menu.entry!.isDir ? menu.entry!.path : path);
									setMenu(null);
								}}
							>
								<FolderInput size={14} /> Move to another drive…
							</button>
							<div className="menu-sep" />
							<button
								onClick={() => {
									void api.files
										.reveal(menu.entry!.sourceId, menu.entry!.path)
										.catch((error) => pushToast('error', errorMessage(error)));
									setMenu(null);
								}}
							>
								<ExternalLink size={14} /> {menu.entry.isDir ? 'Open in Explorer' : 'Show in Explorer'}
							</button>
							<button
								onClick={() => {
									setRenaming(menu.entry);
									setRenameValue(menu.entry!.name);
									setMenu(null);
								}}
							>
								<Pencil size={14} /> Rename <kbd>F2</kbd>
							</button>
							<button
								onClick={() => {
									void copyPath(menu.entry!);
									setMenu(null);
								}}
							>
								<Info size={14} /> Copy path
							</button>
							<div className="menu-sep" />
							<button
								className="danger"
								onClick={() => {
									setDeleting(true);
									setMenu(null);
								}}
							>
								<Trash2 size={14} /> Delete <kbd>Del</kbd>
							</button>
						</>
					) : (
						<>
							<button
								onClick={() => {
									void upload();
									setMenu(null);
								}}
							>
								<Upload size={14} /> Upload files
							</button>
							<button
								onClick={() => {
									setCreating(true);
									setMenu(null);
								}}
							>
								<FolderPlus size={14} /> New folder <kbd>Ctrl+Shift+N</kbd>
							</button>
							{clipboard ? (
								<button
									onClick={() => {
										void pasteInto(path);
										setMenu(null);
									}}
								>
									<ClipboardPaste size={14} /> Paste
								</button>
							) : null}
							<button
								onClick={() => {
									void navigator.clipboard.writeText(source.root);
									pushToast('success', 'Location root copied');
									setMenu(null);
								}}
							>
								<Copy size={14} /> Copy location path
							</button>
						</>
					)}
				</div>
			) : null}

			<Modal
				open={Boolean(renaming)}
				onClose={() => setRenaming(null)}
				title="Rename"
				subtitle={renaming?.path}
				width={440}
				footer={
					<>
						<button className="btn ghost" onClick={() => setRenaming(null)} disabled={busy}>
							Cancel
						</button>
						<button className="btn primary" onClick={doRename} disabled={busy || !renameValue.trim()}>
							{busy ? <Spinner /> : null} Rename
						</button>
					</>
				}
			>
				<label className="field">
					<span>New name</span>
					<input
						autoFocus
						value={renameValue}
						onChange={(event) => setRenameValue(event.target.value)}
						onKeyDown={(event) => event.key === 'Enter' && void doRename()}
					/>
				</label>
			</Modal>

			<Modal
				open={creating}
				onClose={() => setCreating(false)}
				title="New folder"
				subtitle={path || source.name}
				width={440}
				footer={
					<>
						<button className="btn ghost" onClick={() => setCreating(false)} disabled={busy}>
							Cancel
						</button>
						<button className="btn primary" onClick={doCreateFolder} disabled={busy || !folderName.trim()}>
							{busy ? <Spinner /> : null} Create
						</button>
					</>
				}
			>
				<label className="field">
					<span>Folder name</span>
					<input
						autoFocus
						value={folderName}
						onChange={(event) => setFolderName(event.target.value)}
						onKeyDown={(event) => event.key === 'Enter' && void doCreateFolder()}
						placeholder="New folder"
					/>
				</label>
			</Modal>

			<Modal
				open={transferMode !== null}
				onClose={() => setTransferMode(null)}
				title={transferMode === 'move' ? 'Move to another drive' : 'Copy to another drive'}
				subtitle={`${selectedEntries.length} item${selectedEntries.length === 1 ? '' : 's'} · cross-drive transfers run in the background`}
				width={520}
				footer={
					<>
						<button className="btn ghost" onClick={() => setTransferMode(null)} disabled={busy}>
							Cancel
						</button>
						<button className="btn primary" onClick={() => void runTransfer()} disabled={busy || !transferSourceId}>
							{busy ? <Spinner /> : null} {transferMode === 'move' ? 'Move' : 'Copy'}
						</button>
					</>
				}
			>
				<div className="stack">
					<label className="field">
						<span>Destination location</span>
						<select value={transferSourceId} onChange={(event) => setTransferSourceId(event.target.value)}>
							<option value="">Choose a location…</option>
							{sources.map((item) => (
								<option key={item.id} value={item.id}>
									{item.name} · {providerLabel(item.provider)}
								</option>
							))}
						</select>
					</label>
					<label className="field">
						<span>Folder inside that location</span>
						<input
							value={transferPath}
							onChange={(event) => setTransferPath(event.target.value)}
							placeholder="Empty = root"
							spellCheck={false}
						/>
					</label>
					{sources.find((item) => item.id === transferSourceId)?.encryption?.enabled ? (
						<div className="callout">
							<ShieldCheck size={15} />
							<div>
								This destination has encryption. You will choose whether to use its vault, encrypt in
								the target folder, or keep the files unencrypted.
							</div>
						</div>
					) : null}
				</div>
			</Modal>

			<Modal
				open={Boolean(uploadPrompt)}
				onClose={() => setUploadPrompt(null)}
				title={uploadPrompt?.transfer ? 'Choose encryption for this transfer' : 'Choose encryption for this upload'}
				subtitle={
					uploadPrompt
						? `${uploadPrompt.transfer ? `${uploadPrompt.transfer.items.length} item${uploadPrompt.transfer.items.length === 1 ? '' : 's'}` : 'New files'} → ${uploadTarget?.name ?? 'this location'} / ${uploadPrompt.targetPath || 'root'}`
						: undefined
				}
				width={580}
				footer={
					<>
						<button className="btn ghost" onClick={() => setUploadPrompt(null)}>
							Cancel
						</button>
						<button
							className="btn primary"
							disabled={!uploadPrompt || !uploadTarget || (uploadChoice === 'here' && !uploadPrompt.targetPath)}
							onClick={() => {
								if (!uploadPrompt) return;
								const pending = uploadPrompt;
								setUploadPrompt(null);
								void executePending(pending, uploadChoice);
							}}
						>
							<Upload size={14} /> {uploadPrompt?.transfer ? 'Start transfer' : 'Upload'}
						</button>
					</>
				}
			>
				<div className="stack">
					<div className="upload-destination">
						<ShieldCheck size={16} />
						<div>
							<strong>{uploadTarget?.name ?? source.name}</strong>
							<span>
								{uploadPrompt?.targetPath || 'Location root'}
								{uploadTarget ? ` · ${providerLabel(uploadTarget.provider)}` : ''}
							</span>
						</div>
					</div>

					<div className="choice-list" role="radiogroup" aria-label="Encryption choice">
						<button
							type="button"
							role="radio"
							aria-checked={uploadChoice === 'plain'}
							className={`choice-card ${uploadChoice === 'plain' ? 'selected' : ''}`}
							onClick={() => setUploadChoice('plain')}
						>
							<span className="choice-icon"><Shield size={17} /></span>
							<span>
								<strong>Keep files unencrypted</strong>
								<small>Store them exactly where they are. Anyone with provider access can read them.</small>
							</span>
						</button>
						<button
							type="button"
							role="radio"
							aria-checked={uploadChoice === 'here'}
							className={`choice-card ${uploadChoice === 'here' ? 'selected' : ''}`}
							disabled={!uploadPrompt?.targetPath}
							onClick={() => setUploadChoice('here')}
						>
							<span className="choice-icon"><LockKeyhole size={17} /></span>
							<span>
								<strong>Encrypt in this folder</strong>
								<small>
									Files stay here. Names and content are encrypted in place using this location's vault
									password.
								</small>
							</span>
							{!uploadPrompt?.targetPath ? (
								<em className="choice-note">Open a subfolder to use this option.</em>
							) : null}
						</button>
						<button
							type="button"
							role="radio"
							aria-checked={uploadChoice === 'vault'}
							className={`choice-card ${uploadChoice === 'vault' ? 'selected' : ''}`}
							onClick={() => setUploadChoice('vault')}
						>
							<span className="choice-icon"><ShieldCheck size={17} /></span>
							<span>
								<strong>Use the encryption vault</strong>
								<small>
									Move files into <code>{vaultPathOf(uploadTarget ?? source)}</code> at the same folder
									path. Everything inside the vault is encrypted.
								</small>
							</span>
						</button>
					</div>

					<p className="form-note">
						The default choice comes from Settings → Encryption. This prompt appears only when the
						destination is outside the vault, so nothing is ever redirected silently.
					</p>
				</div>
			</Modal>

			<Modal
				open={vaultPrompt}
				onClose={() => setVaultPrompt(false)}
				title="Unlock encrypted vault"
				subtitle={`${source.name} · ${vaultInfo?.path ?? 'CloudDockVault'}`}
				width={440}
				footer={
					<>
						<button className="btn ghost" onClick={() => setVaultPrompt(false)} disabled={busy}>
							Cancel
						</button>
						<button className="btn primary" onClick={() => void unlockVault()} disabled={busy || !vaultPassword}>
							{busy ? <Spinner /> : <Unlock size={14} />} Unlock
						</button>
					</>
				}
			>
				<div className="stack">
					<p className="muted small">
						The password is checked locally and held in memory for this session only. It is never stored in
						CloudDock's config.
					</p>
					<label className="field">
						<span>Vault password</span>
						<input
							autoFocus
							type="password"
							value={vaultPassword}
							onChange={(event) => setVaultPassword(event.target.value)}
							onKeyDown={(event) => event.key === 'Enter' && vaultPassword && void unlockVault()}
						/>
					</label>
				</div>
			</Modal>

			<ConfirmDialog
				open={deleting}
				title={source.kind === 'local' ? 'Move to Recycle Bin?' : 'Delete permanently?'}
				message={`${selected.size} item${selected.size === 1 ? '' : 's'} will be deleted${
					source.kind === 'cloud' ? ' permanently from the cloud provider' : ' (recoverable from the Recycle Bin)'
				}.${vaultEnabled ? ' Encrypted items are decrypted only in transit; the provider copy is removed.' : ''} This cannot be undone from CloudDock.`}
				confirmLabel={busy ? 'Deleting…' : 'Delete'}
				danger
				busy={busy}
				onConfirm={doDelete}
				onCancel={() => setDeleting(false)}
			/>
		</div>
	);
}
