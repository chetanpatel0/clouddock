import { create } from 'zustand';
import type {
	AppStats,
	DuplicateProgress,
	DuplicateScanResult,
	EngineStatus,
	IndexProgress,
	Mount,
	MountActivity,
	Page,
	Settings,
	Source,
	TransferJob
} from '@shared/types';
import { api, errorMessage } from './lib/api';

export type ToastType = 'info' | 'error' | 'success';

export interface Toast {
	id: number;
	type: ToastType;
	message: string;
}

export interface PreviewTarget {
	sourceId: string;
	path: string;
	name: string;
}

interface AppState {
	page: Page;
	setPage: (page: Page, syncHash?: boolean) => void;

	sources: Source[];
	sourcesLoaded: boolean;
	loadSources: () => Promise<void>;
	activeSourceId: string | null;
	path: string;
	openSource: (id: string) => void;
	setActiveSource: (id: string) => void;
	setPath: (path: string) => void;

	view: 'grid' | 'list' | 'details';
	setView: (view: AppState['view']) => void;
	sort: 'name' | 'modified' | 'size' | 'type';
	setSort: (sort: AppState['sort']) => void;

	searchQuery: string;
	setSearchQuery: (query: string) => void;

	stats: AppStats | null;
	loadStats: () => Promise<void>;

	engine: EngineStatus | null;
	loadEngine: () => Promise<void>;

	settings: Settings | null;
	loadSettings: () => Promise<void>;
	saveSettings: (patch: Partial<Settings>) => Promise<void>;

	mounts: Mount[];
	loadMounts: () => Promise<void>;
	setMounts: (mounts: Mount[]) => void;
	/** Live rclone transfers inside Explorer-mounted drives. */
	mountActivity: MountActivity[];
	loadMountActivity: () => Promise<void>;
	setMountActivity: (activity: MountActivity[]) => void;

	transfers: TransferJob[];
	loadTransfers: () => Promise<void>;
	applyTransfer: (job: TransferJob) => void;
	/** Hide the floating transfer dock until a newer transfer starts. */
	dockDismissedAt: number;
	dismissDock: () => void;

	indexProgress: Record<string, IndexProgress>;
	applyIndexProgress: (progress: IndexProgress) => void;

	duplicateProgress: DuplicateProgress | null;
	setDuplicateProgress: (progress: DuplicateProgress | null) => void;
	duplicateResult: DuplicateScanResult | null;
	setDuplicateResult: (result: DuplicateScanResult | null) => void;

	toasts: Toast[];
	pushToast: (type: ToastType, message: string) => void;
	dismissToast: (id: number) => void;

	addSourceOpen: boolean;
	setAddSourceOpen: (open: boolean) => void;

	/** First-run / re-openable product tour. */
	tutorialOpen: boolean;
	setTutorialOpen: (open: boolean) => void;

	showHiddenSources: boolean;
	setShowHiddenSources: (show: boolean) => void;

	sourceManagerId: string | null;
	setSourceManagerId: (id: string | null) => void;

	/** Files/folders handed to CloudDock by Explorer (Send To / Open With). */
	pendingImport: string[] | null;
	setPendingImport: (paths: string[] | null) => void;

	preview: PreviewTarget | null;
	setPreview: (target: PreviewTarget | null) => void;

	refreshAll: () => Promise<void>;
}

function initialPage(): Page {
	const hash = window.location.hash.replace('#', '') as Page;
	const pages: Page[] = ['overview', 'files', 'search', 'duplicates', 'mounts', 'transfers', 'customize', 'settings'];
	return pages.includes(hash) ? hash : 'overview';
}

let toastId = 0;
let settingsRevision = 0;

export const useApp = create<AppState>((set, get) => ({
	page: initialPage(),
	setPage: (page, syncHash = true) => {
		set({ page });
		if (syncHash && window.location.hash !== `#${page}`) window.location.hash = page;
	},

	sources: [],
	sourcesLoaded: false,
	loadSources: async () => {
		try {
			const sources = await api.sources.list();
			set((state) => ({
				sources,
				sourcesLoaded: true,
				activeSourceId:
					state.activeSourceId && sources.some((item) => item.id === state.activeSourceId)
						? state.activeSourceId
						: state.activeSourceId
			}));
		} catch (error) {
			get().pushToast('error', errorMessage(error));
		}
	},
	activeSourceId: null,
	path: '',
	openSource: (id) => {
		set({ activeSourceId: id, path: '', page: 'files' });
		if (window.location.hash !== '#files') window.location.hash = 'files';
	},
	setActiveSource: (id) => set({ activeSourceId: id, path: '' }),
	setPath: (path) => set({ path }),

	view: 'details',
	setView: (view) => set({ view }),
	sort: 'name',
	setSort: (sort) => set({ sort }),

	searchQuery: '',
	setSearchQuery: (query) => set({ searchQuery: query }),

	stats: null,
	loadStats: async () => {
		try {
			set({ stats: (await api.sources.stats()) as AppStats });
		} catch {
			/* stats are non-critical */
		}
	},

	engine: null,
	loadEngine: async () => {
		try {
			set({ engine: await api.app.info() });
		} catch {
			/* engine status is non-critical */
		}
	},

	settings: null,
	loadSettings: async () => {
		try {
			set({ settings: await api.settings.get() });
		} catch (error) {
			get().pushToast('error', errorMessage(error));
		}
	},
	saveSettings: async (patch) => {
		// Apply the change immediately so sliders, colour pickers and toggles
		// track the pointer instead of waiting for the IPC round-trip.
		const before = get().settings;
		const revision = ++settingsRevision;
		if (before) set({ settings: { ...before, ...patch } });
		try {
			const settings = await api.settings.set(patch);
			// A newer edit already owns the UI; its response is authoritative.
			if (revision === settingsRevision) set({ settings });
		} catch (error) {
			if (revision === settingsRevision && before) set({ settings: before });
			get().pushToast('error', errorMessage(error));
		}
	},

	mounts: [],
	loadMounts: async () => {
		try {
			set({ mounts: await api.mounts.list() });
		} catch (error) {
			get().pushToast('error', errorMessage(error));
		}
	},
	setMounts: (mounts) => set({ mounts }),
	mountActivity: [],
	loadMountActivity: async () => {
		try {
			set({ mountActivity: await api.mounts.activity() });
		} catch {
			/* mount activity is optional */
		}
	},
	setMountActivity: (mountActivity) => set({ mountActivity }),

	transfers: [],
	loadTransfers: async () => {
		try {
			set({ transfers: await api.transfers.list() });
		} catch {
			/* optional */
		}
	},
	applyTransfer: (job) =>
		set((state) => {
			const index = state.transfers.findIndex((item) => item.id === job.id);
			const next = [...state.transfers];
			if (index >= 0) next[index] = job;
			else next.unshift(job);
			next.sort((a, b) => b.createdAt - a.createdAt);
			return { transfers: next.slice(0, 100) };
		}),
	dockDismissedAt: 0,
	dismissDock: () => set({ dockDismissedAt: Date.now() }),

	indexProgress: {},
	applyIndexProgress: (progress) => {
		set((state) => ({
			indexProgress: { ...state.indexProgress, [progress.sourceId]: progress },
			sources: state.sources.map((source) =>
				source.id === progress.sourceId
					? {
							...source,
							indexStatus:
								progress.status === 'scanning'
									? 'scanning'
									: progress.status === 'done'
										? 'ready'
										: progress.status === 'cancelled'
											? 'cancelled'
											: 'error',
							fileCount: progress.files || source.fileCount,
							totalSize: progress.bytes || source.totalSize,
							lastIndexedAt:
								progress.status === 'done' || progress.status === 'cancelled'
									? Date.now()
									: source.lastIndexedAt,
							error: progress.error
						}
					: source
			)
		}));
		if (progress.status !== 'scanning') {
			setTimeout(() => {
				void get().loadSources();
				void get().loadStats();
			}, 400);
		}
	},

	duplicateProgress: null,
	setDuplicateProgress: (progress) => set({ duplicateProgress: progress }),
	duplicateResult: null,
	setDuplicateResult: (result) => set({ duplicateResult: result }),

	toasts: [],
	pushToast: (type, message) => {
		const id = ++toastId;
		set((state) => ({ toasts: [...state.toasts.slice(-4), { id, type, message }] }));
		setTimeout(() => {
			set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
		}, type === 'error' ? 7000 : 4200);
	},
	dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),

	addSourceOpen: false,
	setAddSourceOpen: (open) => set({ addSourceOpen: open }),

	tutorialOpen: false,
	setTutorialOpen: (open) => set({ tutorialOpen: open }),

	showHiddenSources: false,
	setShowHiddenSources: (show) => set({ showHiddenSources: show }),

	sourceManagerId: null,
	setSourceManagerId: (id) => set({ sourceManagerId: id }),

	pendingImport: null,
	setPendingImport: (paths) => set({ pendingImport: paths }),

	preview: null,
	setPreview: (target) => set({ preview: target }),

	refreshAll: async () => {
		await Promise.all([
			get().loadSources(),
			get().loadStats(),
			get().loadMounts(),
			get().loadMountActivity(),
			get().loadTransfers()
		]);
	}
}));
