import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { BrowserCookie } from '../shared/browser';
import type {
	AddCloudInput,
	AddLocalInput,
	AppStats,
	BackupInfo,
	BackupResult,
	BrowserInfo,
	BrowserProfile,
	DuplicateProgress,
	DuplicateScanResult,
	EngineStatus,
	FileEntry,
	FileRef,
	FileTransferRequest,
	IndexProgress,
	MaintenanceAction,
	MaintenanceActionResult,
	MaintenanceInfo,
	MaintenanceResult,
	Mount,
	MountActivity,
	MountAllResult,
	MountInput,
	NexusApi,
	OAuthSession,
	OAuthStartInput,
	Page,
	PreviewResult,
	PurgeSourceOptions,
	RestoreResult,
	SearchFilters,
	SearchResult,
	SecurityProgress,
	SecurityStatus,
	Settings,
	ShellIntegrationStatus,
	Source,
	SourceStats,
	SourceTestResult,
	TextFileResult,
	TransferJob,
	TransferSummary,
	UnmountAllResult,
	UploadOptions,
	VaultInfo,
	Volume,
	WriteTextResult
} from '../shared/types';

function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
	return ipcRenderer.invoke(channel, ...args) as Promise<T>;
}

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
	const listener = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload);
	ipcRenderer.on(channel, listener);
	return () => ipcRenderer.removeListener(channel, listener);
}

const api: NexusApi = {
	app: {
		info: () => invoke<EngineStatus>('app:info'),
		openDataDir: () => invoke<void>('app:openDataDir'),
		openExternal: (url) => invoke<void>('app:openExternal', url),
		version: () => invoke<string>('app:version'),
		pickBrowser: () => invoke<string | null>('app:pickBrowser'),
		browsers: (force?: boolean) => invoke<BrowserInfo[]>('app:browsers', force),
		browserProfiles: () => invoke<BrowserProfile[]>('app:browserProfiles'),
		addBrowserProfile: (name, provider) =>
			invoke<BrowserProfile>('app:addBrowserProfile', name, provider),
		removeBrowserProfile: (id) => invoke<BrowserProfile[]>('app:removeBrowserProfile', id),
		openInBrowser: (url, browserPath) => invoke<void>('app:openInBrowser', url, browserPath),
		openBrowser: (url, oauthSessionId, providerName, profileId, providerId) =>
			invoke<void>('app:openBrowser', url, oauthSessionId, providerName, profileId, providerId),
		browserCookies: (url) => invoke<BrowserCookie[]>('app:browserCookies', url),
		shellIntegration: () => invoke<ShellIntegrationStatus>('app:shellIntegration'),
		setShellIntegration: (patch) =>
			invoke<ShellIntegrationStatus>('app:setShellIntegration', patch),
		revealFile: (file) => invoke<void>('app:revealFile', file),
		pathForFile: (file) => webUtils.getPathForFile(file as File)
	},
	sources: {
		list: () => invoke<Source[]>('sources:list'),
		addLocal: (input: AddLocalInput) => invoke<Source>('sources:addLocal', input),
		addCloud: (input: AddCloudInput) => invoke<Source>('sources:addCloud', input),
		update: (id, patch) => invoke<Source>('sources:update', id, patch),
		config: (id) => invoke<Record<string, string>>('sources:config', id),
		updateConfig: (id, config) =>
			invoke<{ ok: boolean; message: string }>('sources:updateConfig', id, config),
		remove: (id, deleteIndex, options?: PurgeSourceOptions) =>
			invoke<void>('sources:remove', id, deleteIndex, options),
		reorder: (ids) => invoke<Source[]>('sources:reorder', ids),
		test: (id) => invoke<{ ok: boolean; message: string; entries?: number }>('sources:test', id),
		testAll: () => invoke<SourceTestResult[]>('sources:testAll'),
		index: (id) => invoke<IndexProgress>('sources:index', id),
		cancelIndex: (id) => invoke<void>('sources:cancelIndex', id),
		stats: (id?: string) => invoke<SourceStats | AppStats>('sources:stats', id),
		vault: (id) => invoke<VaultInfo>('sources:vault', id),
		createVault: (id, password, vaultPath) =>
			invoke<VaultInfo>('sources:createVault', id, password, vaultPath),
		unlockVault: (id, password) => invoke<VaultInfo>('sources:unlockVault', id, password),
		lockVault: (id) => invoke<void>('sources:lockVault', id),
		changeVaultPassword: (id, oldPassword, newPassword) =>
			invoke<void>('sources:changeVaultPassword', id, oldPassword, newPassword),
		destroyVault: (id) => invoke<void>('sources:destroyVault', id)
	},
	oauth: {
		start: (input: OAuthStartInput) => invoke<OAuthSession>('oauth:start', input),
		open: (id, browserPath) => invoke<void>('oauth:open', id, browserPath),
		openBuiltin: (id) => invoke<void>('oauth:openBuiltin', id),
		get: (id) => invoke<OAuthSession | null>('oauth:get', id),
		manual: (id, value) => invoke<OAuthSession>('oauth:manual', id, value),
		analyze: (id, value) =>
			invoke<{ valid: boolean; message: string; code?: string; state?: string; url?: string }>(
				'oauth:analyze',
				id,
				value
			),
		cancel: (id) => invoke<void>('oauth:cancel', id),
		active: () => invoke<OAuthSession[]>('oauth:active')
	},
	files: {
		list: (sourceId, path) => invoke<FileEntry[]>('files:list', sourceId, path),
		search: (query, filters: SearchFilters) =>
			invoke<SearchResult[]>('files:search', query, filters),
		recent: (limit) => invoke<SearchResult[]>('files:recent', limit),
		preview: (sourceId, path) => invoke<PreviewResult>('files:preview', sourceId, path),
		thumb: (sourceId, path) => invoke<string | null>('files:thumb', sourceId, path),
		open: (sourceId, path) => invoke<void>('files:open', sourceId, path),
		reveal: (sourceId, path) => invoke<void>('files:reveal', sourceId, path),
		rename: (sourceId, path, newName) =>
			invoke<string>('files:rename', sourceId, path, newName),
		mkdir: (sourceId, path, name) => invoke<void>('files:mkdir', sourceId, path, name),
		remove: (items: FileRef[]) => invoke('files:remove', items),
		download: (sourceId, path) => invoke<TransferJob | null>('files:download', sourceId, path),
		upload: (sourceId, path, options?: UploadOptions) =>
			invoke<TransferJob[]>('files:upload', sourceId, path, options),
		uploadFiles: (sourceId, path, localPaths, options?: UploadOptions) =>
			invoke<TransferJob[]>('files:uploadFiles', sourceId, path, localPaths, options),
		transfer: (input: FileTransferRequest) => invoke<TransferJob[]>('files:transfer', input),
		importPaths: (sourceId, path, localPaths, options?: UploadOptions) =>
			invoke<TransferJob[]>('files:importPaths', sourceId, path, localPaths, options),
		readText: (sourceId, path) => invoke<TextFileResult>('files:readText', sourceId, path),
		writeText: (sourceId, path, content) =>
			invoke<WriteTextResult>('files:writeText', sourceId, path, content),
		startDrag: (items: FileRef[]) => invoke<void>('files:startDrag', items),
		openLocation: (sourceId, path) => invoke<void>('files:openLocation', sourceId, path)
	},
	duplicates: {
		scan: (sourceId) => invoke<DuplicateScanResult>('duplicates:scan', sourceId),
		cancel: () => invoke<void>('duplicates:cancel'),
		delete: (files: FileRef[]) => invoke('duplicates:delete', files)
	},
	mounts: {
		list: () => invoke<Mount[]>('mounts:list'),
		volumes: () => invoke<Volume[]>('mounts:volumes'),
		mount: (input: MountInput) => invoke<Mount>('mounts:mount', input),
		update: (id: string, patch: { label?: string }) => invoke<Mount>('mounts:update', id, patch),
		unmount: (id) => invoke<void>('mounts:unmount', id),
		open: (letter) => invoke<void>('mounts:open', letter),
		eject: (letter) => invoke<void>('mounts:eject', letter),
		engine: () => invoke<EngineStatus>('mounts:engine'),
		installWinFsp: () => invoke<void>('mounts:installWinFsp'),
		winfspStatus: () =>
			invoke<{ installed: boolean; path?: string; bundled: boolean; version?: string }>(
				'mounts:winfspStatus'
			),
		mountAll: (sourceIds?: string[]) => invoke<MountAllResult>('mounts:mountAll', sourceIds),
		unmountAll: () => invoke<UnmountAllResult>('mounts:unmountAll'),
		refresh: (sourceId: string) => invoke<void>('mounts:refresh', sourceId),
		activity: () => invoke<MountActivity[]>('mounts:activity')
	},
	security: {
		status: () => invoke<SecurityStatus>('security:status'),
		unlock: (password) => invoke<SecurityStatus>('security:unlock', password),
		enable: (password, options) => invoke<SecurityStatus>('security:enable', password, options),
		disable: (password) => invoke<SecurityStatus>('security:disable', password),
		changePassword: (oldPassword, newPassword) =>
			invoke<SecurityStatus>('security:changePassword', oldPassword, newPassword),
		lockNow: () => invoke<SecurityStatus>('security:lockNow'),
		forgotPassword: () => invoke<{ ok: boolean }>('security:forgotPassword')
	},
	transfers: {
		list: () => invoke<TransferJob[]>('transfers:list'),
		summary: () => invoke<TransferSummary>('transfers:summary'),
		cancel: (id) => invoke<void>('transfers:cancel', id),
		retry: (id) => invoke<void>('transfers:retry', id),
		pause: (id) => invoke<void>('transfers:pause', id),
		resume: (id) => invoke<void>('transfers:resume', id),
		clear: () => invoke<void>('transfers:clear')
	},
	settings: {
		get: () => invoke<Settings>('settings:get'),
		set: (patch: Partial<Settings>) => invoke<Settings>('settings:set', patch),
		pickFolder: () => invoke<string | null>('settings:pickFolder'),
		pickFile: (filters) => invoke<string | null>('settings:pickFile', filters),
		downloadRclone: () => invoke<EngineStatus>('settings:downloadRclone')
	},
	backup: {
		info: () => invoke<BackupInfo>('backup:info'),
		create: () => invoke<BackupResult | null>('backup:create'),
		createFull: () => invoke<BackupResult | null>('backup:createFull'),
		restore: () => invoke<RestoreResult | null>('backup:restore')
	},
	maintenance: {
		info: () => invoke<MaintenanceInfo>('maintenance:info'),
		clearCache: () => invoke<MaintenanceResult>('maintenance:clearCache'),
		run: (action: MaintenanceAction) =>
			invoke<MaintenanceActionResult>('maintenance:run', action),
		purge: () => invoke<{ ok: boolean }>('maintenance:purge')
	},
	dock: {
		openMain: () => invoke<void>('dock:openMain'),
		resize: (width, height) => invoke<void>('dock:resize', width, height),
		moveBy: (dx, dy) => invoke<void>('dock:moveBy', dx, dy),
		moveTo: (x, y) => invoke<void>('dock:moveTo', x, y),
		moveEnd: () => invoke<void>('dock:moveEnd'),
		visible: (visible) => invoke<void>('dock:visible', visible)
	},
	events: {
		onIndexProgress: (cb) => subscribe<IndexProgress>('index:progress', cb),
		onDuplicateProgress: (cb) => subscribe<DuplicateProgress>('duplicates:progress', cb),
		onTransfer: (cb) => subscribe<TransferJob>('transfer:update', cb),
		onMounts: (cb) => subscribe<Mount[]>('mounts:changed', cb),
		onMountActivity: (cb) => subscribe<MountActivity[]>('mounts:activity', cb),
		onOAuth: (cb) => subscribe<OAuthSession>('oauth:update', cb),
		onToast: (cb) => subscribe<{ type: 'info' | 'error' | 'success'; message: string }>('toast', cb),
		onNotifications: (cb) =>
			subscribe<{ title: string; body: string; level: 'info' | 'success' | 'error' }>(
				'notifications',
				cb
			),
		onOpenWith: (cb) => subscribe<string[]>('openwith', cb),
		onNavigate: (cb) => subscribe<Page>('navigate', cb),
		onSettings: (cb) => subscribe<Settings>('settings:changed', cb),
		onFilesChanged: (cb) => subscribe<{ sourceId: string; path?: string }>('files:changed', cb),
		onSecurity: (cb) => subscribe<SecurityStatus>('security:changed', cb),
		onSecurityProgress: (cb) => subscribe<SecurityProgress>('security:progress', cb)
	}
};

contextBridge.exposeInMainWorld('nexus', api);
