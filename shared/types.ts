// Shared types used by the Electron main process and the React renderer.

import type { BrowserCookie } from './browser';

export type Page =
	| 'overview'
	| 'files'
	| 'search'
	| 'duplicates'
	| 'mounts'
	| 'transfers'
	| 'customize'
	| 'settings';

export type SourceKind = 'local' | 'cloud';

/**
 * Provider ids are rclone backend names (for example `drive`, `terabox`,
 * `webdav`). The old NexusDrive ids `gdrive`, `azblob` and `gcs` remain
 * valid aliases so existing sources keep working.
 */
export type ProviderId = string;

export type ProviderCategory = 'cloud' | 'community' | 'protocol' | 'tools' | 'other';

export type IndexStatus = 'none' | 'scanning' | 'ready' | 'error' | 'cancelled';

export interface SourceIndexRules {
	/** Skip dotfiles and Windows hidden/system entries. */
	skipHidden?: boolean;
	/** Do not index files larger than this. 0 or undefined means no limit. */
	maxFileSizeMB?: number;
	/** Restrict the index to these extensions (without dots). Empty means all. */
	includeExtensions?: string[];
	/** Extra exclusion patterns for this source only. */
	excludePatterns?: string[];
	/** Skip cloud folders whose names match these patterns. */
	excludeFolders?: string[];
}

/** Provider-visible marker for encrypted files created by CloudDock. */
export const ENCRYPTED_FILE_SUFFIX = '.clouddockenc';
/** Provider-visible marker for encrypted folder roots created by CloudDock. */
export const ENCRYPTED_FOLDER_SUFFIX = '_clouddockenc';

export interface EncryptedFolder {
	/** Source-relative folder that is stored encrypted in place. */
	path: string;
	/** Generated rclone crypt remote pointing at that folder. */
	cryptRemote: string;
	createdAt: number;
	/**
	 * marker: the provider folder is `Name_clouddockenc` and files keep a
	 * `.clouddockenc` suffix. standard: rclone's fully encrypted names.
	 */
	format?: 'marker' | 'standard';
}

export interface SourceEncryption {
	/** Uploads to this source are encrypted with an rclone crypt overlay. */
	enabled: boolean;
	/** Generated rclone remote name for the crypt overlay. */
	cryptRemote?: string;
	/** Folder inside the source that stores encrypted content. Default: CloudDockVault */
	vaultPath?: string;
	/**
	 * marker: provider folder `CloudDockVault_clouddockenc` with a
	 * `.clouddockenc` file suffix. standard: fully encrypted rclone names.
	 * Missing means standard so older vaults keep working.
	 */
	format?: 'marker' | 'standard';
	/** Additional folders encrypted in place, each with its own crypt remote. */
	folders?: EncryptedFolder[];
	/** True when the user has unlocked this source for this session. */
	unlocked?: boolean;
	/** Local password verifier. The password itself lives only in rclone.conf. */
	verify?: string;
	createdAt?: number;
	lastUnlockedAt?: number;
}

export interface Source {
	id: string;
	name: string;
	kind: SourceKind;
	provider: ProviderId;
	/** Local absolute path, or `remote:path` for cloud sources. */
	root: string;
	remote?: string;
	remotePath?: string;
	color: string;
	createdAt: number;
	lastIndexedAt?: number;
	indexStatus: IndexStatus;
	fileCount: number;
	totalSize: number;
	indexEnabled: boolean;
	error?: string;
	/** Display order in the sidebar. Lower comes first. */
	order?: number;
	/** Hidden locations stay configured but disappear from the sidebar. */
	hidden?: boolean;
	/** Locked locations ask for confirmation before delete/rename/reconnect. */
	locked?: boolean;
	/** Sticky locations stay pinned at the top of the sidebar. */
	pinned?: boolean;
	/** Minutes between automatic scans. 0 = never, undefined = use global. */
	indexInterval?: number;
	/** Watch the local folder (or poll cloud listings) and re-index on changes. */
	watchChanges?: boolean;
	indexRules?: SourceIndexRules;
	encryption?: SourceEncryption;
	/** Provider-specific metadata collected while adding (for example IA). */
	metadata?: Record<string, string>;
	notes?: string;
	/** Where this source came from, e.g. "Send to" or "Open with". */
	origin?: 'manual' | 'sendto' | 'openwith' | 'drop';
	lastCheckedAt?: number;
	health?: 'ok' | 'warning' | 'error' | 'unknown';
}

export interface VaultInfo {
	sourceId: string;
	enabled: boolean;
	locked: boolean;
	remote?: string;
	path: string;
	files: number;
	bytes: number;
}

export interface SourceReorderInput {
	ids: string[];
}

export interface IndexRecord {
	/** Relative path using forward slashes. */
	p: string;
	n: string;
	/** 1 when directory. */
	d: 0 | 1;
	s: number;
	m: number;
	e: string;
}

export interface IndexProgress {
	sourceId: string;
	status: 'scanning' | 'done' | 'error' | 'cancelled';
	scanned: number;
	files: number;
	bytes: number;
	current: string;
	error?: string;
	truncated?: boolean;
}

export interface DuplicateProgress {
	phase: 'grouping' | 'sampling' | 'verifying' | 'done';
	scanned: number;
	total: number;
	groups: number;
	current: string;
}

export type FileKind = 'image' | 'video' | 'audio' | 'document' | 'archive' | 'code' | 'other';

export interface FileEntry {
	name: string;
	path: string;
	isDir: boolean;
	size: number;
	modified: number;
	ext: string;
	sourceId: string;
	sourceName: string;
	isCloud: boolean;
	/** Virtual CloudDockVault entry or a file inside an encrypted vault. */
	isVault?: boolean;
	/** The file is stored encrypted on the provider. */
	encrypted?: boolean;
}

export type SearchNameMode = 'contains' | 'startsWith' | 'endsWith' | 'exact' | 'regex';
export type SearchSort = 'relevance' | 'name' | 'size' | 'modified' | 'source';

export interface SearchFilters {
	/** Legacy single-source filter. Still honoured. */
	sourceId?: string;
	/** Search only these locations. Empty/undefined means every location. */
	sourceIds?: string[];
	kinds?: FileKind[];
	/** Only these extensions (without dots). */
	extensions?: string[];
	excludeExtensions?: string[];
	nameMode?: SearchNameMode;
	caseSensitive?: boolean;
	/** Match against the folder path instead of the file name. */
	searchPath?: boolean;
	pathContains?: string;
	pathExcludes?: string;
	minSize?: number;
	maxSize?: number;
	modifiedAfter?: number;
	modifiedBefore?: number;
	includeDirs?: boolean;
	dirsOnly?: boolean;
	minDepth?: number;
	maxDepth?: number;
	sort?: SearchSort;
	limit?: number;
	/** Include hidden locations in the result set. */
	includeHiddenSources?: boolean;
}

export interface SearchResult {
	name: string;
	path: string;
	isDir: boolean;
	size: number;
	modified: number;
	ext: string;
	kind: FileKind;
	sourceId: string;
	sourceName: string;
}

export interface SourceStats {
	sourceId: string;
	name: string;
	files: number;
	dirs: number;
	size: number;
	images: number;
	videos: number;
	audio: number;
	documents: number;
	archives: number;
	code: number;
	other: number;
	lastIndexedAt?: number;
}

export interface AppStats {
	files: number;
	dirs: number;
	size: number;
	images: number;
	videos: number;
	audio: number;
	documents: number;
	archives: number;
	code: number;
	other: number;
	sources: number;
	cloudSources: number;
	indexedSources: number;
	mounts: number;
}

export interface DuplicateFile {
	name: string;
	path: string;
	sourceId: string;
	sourceName: string;
	size: number;
	modified: number;
}

export interface DuplicateGroup {
	id: string;
	size: number;
	hash: string;
	files: DuplicateFile[];
}

export interface DuplicateScanResult {
	groups: DuplicateGroup[];
	scanned: number;
	candidates: number;
	reclaimable: number;
	cancelled?: boolean;
	durationMs: number;
}

export interface Mount {
	id: string;
	sourceId?: string;
	sourceName: string;
	/** Custom Explorer name. Defaults to the provider/remote name. */
	label?: string;
	type: 'rclone' | 'subst' | 'netuse';
	letter: string;
	target: string;
	pid?: number;
	rcPort?: number;
	createdAt: number;
	status: 'mounting' | 'mounted' | 'error';
	error?: string;
	/** Provider capacity captured with `rclone about` when the mount started. */
	quotaTotal?: number;
	quotaUsed?: number;
	quotaFree?: number;
	quotaAt?: number;
}

/** One file rclone is moving through an Explorer-mounted drive. */
export interface MountActivityFile {
	name: string;
	size: number;
	bytes: number;
	percent: number;
	speed: number;
	eta: number;
	/** Where this file is in the Explorer → cache → upload pipeline. */
	state?: 'writing' | 'queued' | 'uploading';
}

/** Live rclone activity for one mounted cloud drive. */
export interface MountActivity {
	mountId: string;
	sourceId?: string;
	sourceName: string;
	label?: string;
	letter: string;
	/** Provider path (remote:path) or local target behind the drive. */
	target?: string;
	active: boolean;
	files: MountActivityFile[];
	/** Bytes moved since this activity burst started. */
	bytes: number;
	speed: number;
	eta: number;
	/** Aggregate percent for the current file set, 0 when unknown. */
	percent: number;
	errors: number;
	startedAt?: number;
	updatedAt: number;
	/**
	 * Which half of the pipeline is busy: Explorer writing into the local VFS
	 * cache, files waiting for an upload slot, bytes actually going to the
	 * provider, or the final flush.
	 */
	phase: 'writing' | 'queued' | 'uploading' | 'finishing';
	/** Files waiting in rclone's VFS upload queue (not uploading yet). */
	queuedFiles: number;
	/** Bytes represented by the files currently in the VFS queue. */
	queuedBytes: number;
	/** Files rclone is uploading right now. */
	uploadingFiles: number;
	/** Bytes currently held by this mount's local VFS cache. */
	cacheBytes: number;
}

export interface Volume {
	letter: string;
	label: string;
	driveType: number;
	typeLabel: string;
	size: number;
	free: number;
	fileSystem: string;
	provider?: string;
	removable: boolean;
}

export interface TransferJob {
	id: string;
	direction: 'upload' | 'download' | 'copy' | 'move';
	fileName: string;
	sourceName: string;
	localPath?: string;
	remotePath?: string;
	bytesTotal: number;
	bytesDone: number;
	percent: number;
	speed: number;
	eta: number;
	status: 'queued' | 'running' | 'paused' | 'done' | 'error' | 'cancelled';
	error?: string;
	createdAt: number;
	finishedAt?: number;
	/** Files completed inside a folder transfer. */
	filesDone?: number;
	filesTotal?: number;
	encrypted?: boolean;
	resumable?: boolean;
	meta?: {
		sourceId?: string;
		remotePath?: string;
		localPath?: string;
		remoteDir?: string;
		localSource?: string;
		/** Folder transfers keep the original selection here for resume. */
		items?: number;
		sourceKind?: SourceKind;
		vaultId?: string;
		folder?: boolean;
		mode?: 'copy' | 'move';
		targetSourceId?: string;
		/** Keep an encrypted upload in its folder instead of the vault. */
		encryptHere?: boolean;
	};
}

export interface EngineStatus {
	appVersion: string;
	platform: string;
	dataDir: string;
	installed: boolean;
	portable: boolean;
	rclone: {
		available: boolean;
		path?: string;
		version?: string;
		source?: 'settings' | 'bundled' | 'userData' | 'path';
	};
	winfsp: {
		installed: boolean;
		path?: string;
	};
}

export type ThemeId = 'dark' | 'light' | 'midnight' | 'noir' | 'slate' | 'nord' | 'mocha';
export type Density = 'compact' | 'cozy' | 'comfortable';
export type CardStyle = 'glass' | 'flat';

export interface Settings {
	accent: string;
	theme: ThemeId;
	density: Density;
	radius: number;
	fontFamily: string;
	fontSize: number;
	sidebarWidth: number;
	inspectorWidth: number;
	inspectorOpen: boolean;
	gridSize: number;
	cardStyle: CardStyle;
	background: string;
	customCss: string;
	reduceMotion: boolean;
	excludes: string[];
	maxIndexEntries: number;
	autoIndex: boolean;
	confirmDelete: boolean;
	rclonePath?: string;
	firstRun: boolean;

	/* Typography */
	fontSizeSmall: number;
	fontSizeHeading: number;
	fontSizeDisplay: number;
	lineHeight: number;
	letterSpacing: number;
	fontWeight: number;
	monoFont: string;
	sidebarFontSize: number;
	fileFontSize: number;

	/* Layout and shape */
	topbarHeight: number;
	contentWidth: number;
	panelPadding: number;
	rowHeight: number;
	controlHeight: number;
	borderWidth: number;
	iconScale: number;

	/* Motion and effects */
	motionSpeed: number;
	hoverLift: number;
	panelOpacity: number;
	panelBlur: number;
	glowEffects: boolean;

	/* Background */
	backgroundBlur: number;
	backgroundOpacity: number;
	backgroundDim: number;
	backgroundFixed: boolean;
	backgroundPosition: string;
	backgroundSizeMode: 'cover' | 'contain' | 'auto' | 'tile';

	/* Auto indexing */
	autoIndexInterval: number;
	autoIndexOnChange: boolean;
	autoIndexOnStartup: boolean;
	indexConcurrency: number;

	/* Floating transfer dock */
	floatingTransfers: boolean;
	floatingMinimized: boolean;
	floatingX: number;
	floatingY: number;
	/** Screen position of the always-on-top dock shown while the app is minimized. */
	floatingScreenX: number;
	floatingScreenY: number;
	floatingSize: number;
	/** Expanded panel width in pixels. 0 keeps the automatic width. */
	floatingWidth: number;
	/** Text scale for the dock, in percent (100 = designed size). */
	floatingFontScale: number;
	/** Corner radius of the floating panel. */
	floatingRadius: number;
	/** Vertical rhythm of the floating panel. */
	floatingDensity: 'compact' | 'cozy' | 'roomy';
	floatingOpacity: number;
	floatingColor: string;
	floatingShowSpeed: boolean;
	floatingShowEta: boolean;
	floatingShowFiles: boolean;
	floatingAutoHide: boolean;

	/* Notifications */
	notifications: boolean;
	notifyStart: boolean;
	notifyComplete: boolean;
	notifyErrors: boolean;
	notifyProgress: boolean;
	notifyProgressStep: number;
	notifySound: boolean;
	notifyFoldersOnly: boolean;

	/* OAuth */
	oauthBrowser: string;
	/** Which sign-in window opens automatically: CloudDock's own or a chosen PC browser. */
	oauthBrowserMode: 'builtin' | 'external';
	/** Built-in browser profile used for the next sign-in. */
	browserProfile: string;
	oauthCopyLink: boolean;
	oauthTimeoutMinutes: number;
	oauthPreferredPort: number;

	/* Onboarding */
	/** The first-run guide is shown until the user finishes or skips it. */
	tutorialSeen: boolean;

	/* Thumbnails */
	/** Warm the large-icon view with image/video thumbnails in the background. */
	thumbnailPrefetch: boolean;
	/** Encrypt cached thumbnails at rest when the app lock is enabled. */
	encryptThumbnails: boolean;

	/* Editors */
	editorFontSize: number;
	editorWordWrap: boolean;
	editorAutoSave: boolean;
	editorLineNumbers: boolean;

	/* Encryption */
	encryptUploadsByDefault: boolean;
	encryptionVaultName: string;

	/* Windows integration */
	shellSendTo: boolean;
	shellOpenWith: boolean;
	clipboardContextMenu: boolean;
	launchAtStartup: boolean;
	/** Keep CloudDock running in the notification area when the window closes. */
	backgroundMode: boolean;
	/** Show live rclone progress for Explorer-mounted drives in the dock. */
	mountActivityDock: boolean;

	/* Data / maintenance */
	lastMaintenanceAt?: number;
}

export interface PreviewResult {
	kind: 'image' | 'video' | 'audio' | 'text' | 'pdf' | 'none';
	url?: string;
	text?: string;
	truncated?: boolean;
	name: string;
	size: number;
	ext: string;
	note?: string;
	/** Temporary local copy used by the text editor. */
	tempPath?: string;
	editable?: boolean;
}

export interface TextFileResult {
	content: string;
	truncated: boolean;
	size: number;
	name: string;
	ext: string;
	editable: boolean;
	tempPath?: string;
}

export interface WriteTextResult {
	ok: boolean;
	bytes: number;
	updatedAt: number;
}

export type ProviderFieldType =
	| 'text'
	| 'password'
	| 'select'
	| 'file'
	| 'number'
	| 'textarea'
	| 'checkbox';

export interface ProviderField {
	key: string;
	label: string;
	type: ProviderFieldType;
	required?: boolean;
	placeholder?: string;
	options?: { value: string; label: string }[];
	examples?: { value: string; label: string }[];
	help?: string;
	defaultValue?: string;
	advanced?: boolean;
	/** rclone marks this option as a password and stores it obscured. */
	password?: boolean;
}

export type ProviderAuthTag =
	| 'browser-sign-in'
	| 'credentials'
	| 'api-key'
	| 'api-required'
	| 'cookie'
	| 'custom-config'
	| 'developer-app'
	| 'public-link'
	| 'local-network'
	| 'self-hosted';

export interface ProviderSetupMethod {
	title: string;
	tag: ProviderAuthTag;
	summary?: string;
	steps: string[];
	note?: string;
	url?: string;
	recommended?: boolean;
}

export type ProviderMetadataType = 'text' | 'textarea' | 'date' | 'select' | 'tags';

export interface ProviderMetadataField {
	key: string;
	label: string;
	type: ProviderMetadataType;
	required?: boolean;
	recommended?: boolean;
	placeholder?: string;
	help?: string;
	options?: string[];
	defaultValue?: string;
}

export interface ProviderDef {
	id: ProviderId;
	name: string;
	short: string;
	color: string;
	blurb: string;
	auth: 'static' | 'oauth' | 'config';
	remoteType: string;
	fields: ProviderField[];
	advancedFields?: ProviderField[];
	docs?: string;
	guide?: string[];
	setupUrl?: string;
	category: ProviderCategory;
	featured?: boolean;
	/** Added by the rclone-extra bundle rather than upstream rclone. */
	community?: boolean;
	needsCookie?: boolean;
	/** Kept for older saved data; rclone now obscures password options itself. */
	obscure?: string[];
	/** Machine-readable setup methods used by the picker filters and guide. */
	authTags?: ProviderAuthTag[];
	/** Deep, ordered setup methods: recommended first, then fallbacks. */
	setupMethods?: ProviderSetupMethod[];
	/** Required/recommended metadata some providers need before upload. */
	metadataFields?: ProviderMetadataField[];
	/** Known upload/download limitations, including resume behaviour. */
	limitations?: string[];
	supportsResume?: boolean;
	resumeNote?: string;
	/** A short "what you need before starting" checklist. */
	requirements?: string[];
}

export interface AddCloudInput {
	provider: ProviderId;
	name: string;
	config: Record<string, string>;
	path?: string;
	metadata?: Record<string, string>;
	autoIndex?: boolean;
	indexInterval?: number;
	watchChanges?: boolean;
	indexRules?: SourceIndexRules;
}

export interface AddLocalInput {
	name?: string;
	path: string;
	color?: string;
	autoIndex?: boolean;
	indexInterval?: number;
	watchChanges?: boolean;
	indexRules?: SourceIndexRules;
}

export interface UploadOptions {
	/** Encrypt this upload through the source's crypt vault. */
	encrypt?: boolean;
	/**
	 * Keep the upload in the current folder and encrypt it there with a
	 * folder-specific crypt remote instead of moving it into the vault.
	 */
	encryptHere?: boolean;
	/** Destination folder relative to the source root. */
	path?: string;
	/** Show one job per file instead of a folder job. */
	folderJob?: boolean;
	/** Open a folder picker instead of a file picker. */
	folder?: boolean;
	/** Use one aggregate job for a dropped folder. */
	aggregate?: boolean;
}

export interface FileTransferRequest {
	items: FileRef[];
	targetSourceId: string;
	targetPath: string;
	mode: 'copy' | 'move';
	encrypt?: boolean;
	/** Encrypt in the target folder instead of moving into the vault. */
	encryptHere?: boolean;
	conflict?: 'rename' | 'overwrite' | 'skip';
}

export interface BrowserInfo {
	name: string;
	path: string;
	portable: boolean;
}

export type MaintenanceAction =
	| 'thumbnails'
	| 'indexes'
	| 'temp'
	| 'rcloneCache'
	| 'transfers'
	| 'session'
	| 'registry'
	| 'shortcuts'
	| 'recent'
	| 'windowState'
	| 'everything';

export interface MaintenanceActionResult {
	ok: boolean;
	action: MaintenanceAction;
	message: string;
	freedBytes?: number;
}

export interface ShellIntegrationStatus {
	sendTo: boolean;
	openWith: boolean;
	sendToPath?: string;
	openWithKey?: string;
}

export interface TransferSummary {
	active: number;
	queued: number;
	doneToday: number;
	bytesDone: number;
	bytesTotal: number;
	percent: number;
	speed: number;
	eta: number;
	encrypted: number;
}

export interface OAuthStartInput {
	provider: ProviderId;
	name: string;
	config: Record<string, string>;
	/** Optional starting folder inside the remote. */
	path?: string;
}

export interface OAuthSession {
	id: string;
	provider: ProviderId;
	name: string;
	status: 'starting' | 'waiting' | 'success' | 'error' | 'cancelled';
	url?: string;
	code?: string;
	message?: string;
	error?: string;
	source?: Source;
	createdAt: number;
}

export interface MountInput {
	sourceId?: string;
	type: 'rclone' | 'subst' | 'netuse';
	letter?: string;
	target?: string;
	/** Custom Explorer volume label. Defaults to provider + source name. */
	label?: string;
	username?: string;
	password?: string;
}

export interface FileRef {
	sourceId: string;
	path: string;
	isDir?: boolean;
}

export interface DeleteResult {
	deleted: number;
	errors: string[];
}

export interface MaintenanceInfo {
	/** Folder that holds settings, indexes, thumbnails, rclone config and caches. */
	dataDir: string;
	portable: boolean;
	/** Bytes used by each managed folder: index, thumbs, temp, rclone. */
	sizes?: Record<string, number>;
}

export interface SecurityStatus {
	enabled: boolean;
	locked: boolean;
	busy: boolean;
	progress: number;
	message: string;
	encryptThumbnails: boolean;
	dataDir: string;
}

export interface SecurityProgress {
	phase: 'unlock' | 'encrypt' | 'decrypt' | 'wipe';
	progress: number;
	message: string;
	done?: boolean;
}

export interface SourceTestResult {
	sourceId: string;
	name: string;
	ok: boolean;
	message: string;
	entries?: number;
	kind: SourceKind;
}

export interface PurgeSourceOptions {
	/** Also delete the files inside the provider folder. Never applies to local folders. */
	deleteRemoteFiles?: boolean;
}

export interface MountAllResult {
	mounted: Mount[];
	failed: { sourceId: string; name: string; error: string }[];
	skipped: number;
}

export interface UnmountAllResult {
	/** Mounts detached immediately from the app; cleanup continues in the background. */
	unmounted: number;
}

export interface BrowserProfile {
	id: string;
	name: string;
	partition: string;
	provider?: string;
	createdAt: number;
	lastUsedAt?: number;
}

export interface MaintenanceResult {
	ok: boolean;
	dataDir: string;
}

export interface BackupInfo {
	dataDir: string;
	bytes: number;
	entries: number;
	files: number;
	lastBackupAt?: number;
}

export interface BackupResult {
	path: string;
	bytes: number;
	entries: number;
	kind: 'data' | 'full';
}

export interface RestoreResult {
	ok: boolean;
	from: string;
	restarting: boolean;
}

export interface NexusApi {
	app: {
		info(): Promise<EngineStatus>;
		openDataDir(): Promise<void>;
		openExternal(url: string): Promise<void>;
		version(): Promise<string>;
		pickBrowser(): Promise<string | null>;
		browsers(force?: boolean): Promise<BrowserInfo[]>;
		browserProfiles(): Promise<BrowserProfile[]>;
		addBrowserProfile(name: string, provider?: string): Promise<BrowserProfile>;
		removeBrowserProfile(id: string): Promise<BrowserProfile[]>;
		openInBrowser(url: string, browserPath?: string): Promise<void>;
		/** Open CloudDock's own Chromium browser, optionally on an OAuth link. */
		openBrowser(
			url?: string,
			oauthSessionId?: string,
			providerName?: string,
			profileId?: string,
			providerId?: string
		): Promise<void>;
		/** Read cookies for a site from the built-in browser's persistent profile. */
		browserCookies(url: string): Promise<BrowserCookie[]>;
		shellIntegration(): Promise<ShellIntegrationStatus>;
		setShellIntegration(patch: { sendTo?: boolean; openWith?: boolean }): Promise<ShellIntegrationStatus>;
		revealFile(path: string): Promise<void>;
		/** Native path for a dropped File object (Electron webUtils). */
		pathForFile(file: unknown): string;
	};
	sources: {
		list(): Promise<Source[]>;
		addLocal(input: AddLocalInput): Promise<Source>;
		addCloud(input: AddCloudInput): Promise<Source>;
		update(id: string, patch: Partial<Source>): Promise<Source>;
		/** Non-secret provider settings for the edit form. */
		config(id: string): Promise<Record<string, string>>;
		updateConfig(id: string, config: Record<string, string>): Promise<{ ok: boolean; message: string }>;
		remove(id: string, deleteIndex?: boolean, options?: PurgeSourceOptions): Promise<void>;
		reorder(ids: string[]): Promise<Source[]>;
		test(id: string): Promise<{ ok: boolean; message: string; entries?: number }>;
		/** Test every configured cloud source and update its health. */
		testAll(): Promise<SourceTestResult[]>;
		index(id: string): Promise<IndexProgress>;
		cancelIndex(id: string): Promise<void>;
		stats(id?: string): Promise<SourceStats | AppStats>;
		vault(id: string): Promise<VaultInfo>;
		createVault(id: string, password: string, vaultPath?: string): Promise<VaultInfo>;
		unlockVault(id: string, password: string): Promise<VaultInfo>;
		lockVault(id: string): Promise<void>;
		changeVaultPassword(id: string, oldPassword: string, newPassword: string): Promise<void>;
		destroyVault(id: string): Promise<void>;
	};
	oauth: {
		start(input: OAuthStartInput): Promise<OAuthSession>;
		open(id: string, browserPath?: string): Promise<void>;
		/** Open the authorization link in CloudDock's built-in browser. */
		openBuiltin(id: string): Promise<void>;
		get(id: string): Promise<OAuthSession | null>;
		manual(id: string, value: string): Promise<OAuthSession>;
		analyze(id: string, value: string): Promise<{ valid: boolean; message: string; code?: string; state?: string; url?: string }>;
		cancel(id: string): Promise<void>;
		active(): Promise<OAuthSession[]>;
	};
	files: {
		list(sourceId: string, path: string): Promise<FileEntry[]>;
		search(query: string, filters: SearchFilters): Promise<SearchResult[]>;
		recent(limit?: number): Promise<SearchResult[]>;
		preview(sourceId: string, path: string): Promise<PreviewResult>;
		thumb(sourceId: string, path: string): Promise<string | null>;
		open(sourceId: string, path: string): Promise<void>;
		reveal(sourceId: string, path: string): Promise<void>;
		rename(sourceId: string, path: string, newName: string): Promise<string>;
		mkdir(sourceId: string, path: string, name: string): Promise<void>;
		remove(items: FileRef[]): Promise<DeleteResult>;
		download(sourceId: string, path: string): Promise<TransferJob | null>;
		upload(sourceId: string, path: string, options?: UploadOptions): Promise<TransferJob[]>;
		uploadFiles(sourceId: string, path: string, localPaths: string[], options?: UploadOptions): Promise<TransferJob[]>;
		transfer(input: FileTransferRequest): Promise<TransferJob[]>;
		importPaths(sourceId: string, path: string, localPaths: string[], options?: UploadOptions): Promise<TransferJob[]>;
		readText(sourceId: string, path: string): Promise<TextFileResult>;
		writeText(sourceId: string, path: string, content: string): Promise<WriteTextResult>;
		startDrag(items: FileRef[]): Promise<void>;
		openLocation(sourceId: string, path: string): Promise<void>;
	};
	duplicates: {
		scan(sourceId?: string): Promise<DuplicateScanResult>;
		cancel(): Promise<void>;
		delete(files: FileRef[]): Promise<DeleteResult>;
	};
	mounts: {
		list(): Promise<Mount[]>;
		volumes(): Promise<Volume[]>;
		mount(input: MountInput): Promise<Mount>;
		update(id: string, patch: { label?: string }): Promise<Mount>;
		unmount(id: string): Promise<void>;
		open(letter: string): Promise<void>;
		eject(letter: string): Promise<void>;
		engine(): Promise<EngineStatus>;
		installWinFsp(): Promise<void>;
		winfspStatus(): Promise<{ installed: boolean; path?: string; bundled: boolean; version?: string }>;
		/** Mount every selected cloud on the next free drive letters. */
		mountAll(sourceIds?: string[]): Promise<MountAllResult>;
		/** Detach every drive immediately and clean up the processes in the background. */
		unmountAll(): Promise<UnmountAllResult>;
		/** Ask a running rclone mount to drop its directory cache. */
		refresh(sourceId: string): Promise<void>;
		/** Live transfer stats for Explorer-mounted cloud drives. */
		activity(): Promise<MountActivity[]>;
	};
	security: {
		status(): Promise<SecurityStatus>;
		unlock(password: string): Promise<SecurityStatus>;
		enable(password: string, options?: { encryptThumbnails?: boolean }): Promise<SecurityStatus>;
		disable(password: string): Promise<SecurityStatus>;
		changePassword(oldPassword: string, newPassword: string): Promise<SecurityStatus>;
		lockNow(): Promise<SecurityStatus>;
		/** Wipes all CloudDock data and restarts when the password is lost. */
		forgotPassword(): Promise<{ ok: boolean }>;
	};
	transfers: {
		list(): Promise<TransferJob[]>;
		summary(): Promise<TransferSummary>;
		cancel(id: string): Promise<void>;
		retry(id: string): Promise<void>;
		pause(id: string): Promise<void>;
		resume(id: string): Promise<void>;
		clear(): Promise<void>;
	};
	settings: {
		get(): Promise<Settings>;
		set(patch: Partial<Settings>): Promise<Settings>;
		pickFolder(): Promise<string | null>;
		pickFile(filters?: { name: string; extensions: string[] }[]): Promise<string | null>;
		downloadRclone(): Promise<EngineStatus>;
	};
	backup: {
		info(): Promise<BackupInfo>;
		create(): Promise<BackupResult | null>;
		createFull(): Promise<BackupResult | null>;
		restore(): Promise<RestoreResult | null>;
	};
	maintenance: {
		info(): Promise<MaintenanceInfo>;
		clearCache(): Promise<MaintenanceResult>;
		run(action: MaintenanceAction): Promise<MaintenanceActionResult>;
		/** Wipes the portable profile and app-created registry keys, then restarts. */
		purge(): Promise<{ ok: boolean }>;
	};
	/** Detached always-on-top dock used while the main window is minimized. */
	dock: {
		openMain(): Promise<void>;
		resize(width: number, height: number): Promise<void>;
		moveBy(dx: number, dy: number): Promise<void>;
		/** Absolute screen position for reliable, frame-throttled dragging. */
		moveTo(x: number, y: number): Promise<void>;
		/** Flush the latest drag position into settings immediately. */
		moveEnd(): Promise<void>;
		visible(visible: boolean): Promise<void>;
	};
	events: {
		onIndexProgress(cb: (p: IndexProgress) => void): () => void;
		onDuplicateProgress(cb: (p: DuplicateProgress) => void): () => void;
		onTransfer(cb: (t: TransferJob) => void): () => void;
		onMounts(cb: (m: Mount[]) => void): () => void;
		onMountActivity(cb: (activity: MountActivity[]) => void): () => void;
		onOAuth(cb: (session: OAuthSession) => void): () => void;
		onToast(cb: (t: { type: 'info' | 'error' | 'success'; message: string }) => void): () => void;
		onNotifications(cb: (n: { title: string; body: string; level: 'info' | 'success' | 'error' }) => void): () => void;
		onOpenWith(cb: (paths: string[]) => void): () => void;
		onNavigate(cb: (page: Page) => void): () => void;
		onSettings(cb: (settings: Settings) => void): () => void;
		/** A source folder changed and the visible listing should refresh now. */
		onFilesChanged(cb: (event: { sourceId: string; path?: string }) => void): () => void;
		onSecurity(cb: (status: SecurityStatus) => void): () => void;
		onSecurityProgress(cb: (progress: SecurityProgress) => void): () => void;
	};
}

export const APP_NAME = 'CloudDock';
export const APP_ID = 'com.clouddock.app';
export const INDEX_FILE_VERSION = 1;
export const BACKUP_FORMAT = 'clouddock-backup';
export const BACKUP_VERSION = 1;
export const DATA_FOLDER = 'CloudDockData';
export const LEGACY_DATA_FOLDER = 'NexusDriveData';
