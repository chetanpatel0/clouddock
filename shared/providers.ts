import type {
	ProviderAuthTag,
	ProviderCategory,
	ProviderDef,
	ProviderField,
	ProviderId,
	ProviderMetadataField,
	ProviderSetupMethod
} from './types';
import { PROVIDER_CATALOG, type CatalogOption } from './providerCatalog';

interface Meta {
	name?: string;
	color?: string;
	blurb?: string;
	category?: ProviderCategory;
	primary?: string[];
	advanced?: string[];
	guide?: string[];
	docs?: string;
	setupUrl?: string;
	community?: boolean;
	needsCookie?: boolean;
	featured?: number;
	labels?: Record<string, string>;
	/** Fields that are config-flow questions rather than rclone backend options. */
	extraFields?: ProviderField[];
}

const TITLE_OVERRIDES: Record<string, string> = {
	alist: 'AList',
	alldebrid: 'AllDebrid',
	azureblob: 'Azure Blob Storage',
	azurefiles: 'Azure Files',
	b2: 'Backblaze B2',
	cloudinary: 'Cloudinary',
	dosya: 'Dosya',
	drime: 'Drime',
	drive: 'Google Drive',
	dropbox: 'Dropbox',
	fichier: '1Fichier',
	filefabric: 'Enterprise File Fabric',
	filelu: 'FileLu',
	filen: 'Filen',
	filescom: 'Files.com',
	gofile: 'Gofile',
	'google cloud storage': 'Google Cloud Storage',
	'google photos': 'Google Photos',
	hdfs: 'HDFS',
	hidrive: 'HiDrive',
	huaweidrive: 'Huawei Drive',
	iclouddrive: 'iCloud Drive',
	imagekit: 'ImageKit.io',
	internetarchive: 'Internet Archive',
	internxt: 'Internxt Drive',
	jottacloud: 'Jottacloud',
	kdrive: 'Infomaniak kDrive',
	koofr: 'Koofr',
	linkbox: 'Linkbox',
	mailru: 'Mail.ru Cloud',
	netstorage: 'Akamai NetStorage',
	onedrive: 'Microsoft OneDrive',
	opendrive: 'OpenDrive',
	oracleobjectstorage: 'Oracle Object Storage',
	pcloud: 'pCloud',
	pikpak: 'PikPak',
	pixeldrain: 'pixeldrain',
	premiumizeme: 'premiumize.me',
	protondrive: 'Proton Drive',
	putio: 'Put.io',
	qingstor: 'QingStor',
	quatrix: 'Quatrix',
	s3: 'S3 compatible',
	seafile: 'Seafile',
	sftp: 'SFTP',
	sharefile: 'Citrix ShareFile',
	sia: 'Sia',
	smb: 'SMB / Windows share',
	storj: 'Storj',
	sugarsync: 'SugarSync',
	swift: 'OpenStack Swift',
	tardigrade: 'Storj DCS',
	teldrive: 'Tel Drive',
	terabox: 'Terabox',
	ulozto: 'Ulož.to',
	webdav: 'WebDAV',
	yandex: 'Yandex Disk',
	zoho: 'Zoho WorkDrive'
};

const COLORS: Record<string, string> = {
	alist: '#70c0e8',
	alldebrid: '#f59e0b',
	azureblob: '#0089d6',
	azurefiles: '#0089d6',
	b2: '#e21e29',
	box: '#0061d5',
	cloudinary: '#3448c5',
	dosya: '#f97316',
	drime: '#06b6d4',
	drive: '#4285f4',
	dropbox: '#0061ff',
	fichier: '#00a0e9',
	filefabric: '#005ea5',
	filelu: '#0ea5e9',
	filen: '#10b981',
	filescom: '#0066ff',
	gofile: '#00b8d9',
	'google cloud storage': '#fbbc04',
	'google photos': '#ea4335',
	hdfs: '#66ccff',
	hidrive: '#0472cf',
	huaweidrive: '#cf0a2c',
	iclouddrive: '#3693f3',
	imagekit: '#0057ff',
	internetarchive: '#6b7280',
	internxt: '#0055ff',
	jottacloud: '#fa4b00',
	kdrive: '#0098ff',
	koofr: '#5c2d91',
	linkbox: '#3b82f6',
	mailru: '#005ff9',
	mega: '#d9272e',
	netstorage: '#0ea5e9',
	onedrive: '#0078d4',
	opendrive: '#00a8e8',
	oracleobjectstorage: '#f80000',
	pcloud: '#21b6ff',
	pikpak: '#ff6b00',
	pixeldrain: '#8b5cf6',
	premiumizeme: '#f59e0b',
	protondrive: '#6d4aff',
	putio: '#ff5c00',
	qingstor: '#0066ff',
	quatrix: '#10b981',
	s3: '#ff9900',
	seafile: '#f7941d',
	sftp: '#0ea5e9',
	sharefile: '#00a1e0',
	sia: '#00d1b2',
	smb: '#10b981',
	storj: '#2683ff',
	sugarsync: '#e31837',
	swift: '#f0b323',
	tardigrade: '#ff5a00',
	teldrive: '#2aabee',
	terabox: '#3b82f6',
	ulozto: '#cc0000',
	webdav: '#8b5cf6',
	yandex: '#fc3f1d',
	zoho: '#e42527',
	local: '#22c55e',
	custom: '#94a3b8'
};

const CATEGORY_SETS: Record<ProviderCategory, string[]> = {
	protocol: [
		's3', 'webdav', 'sftp', 'ftp', 'smb', 'swift', 'azureblob', 'azurefiles', 'b2',
		'google cloud storage', 'oracleobjectstorage', 'qingstor', 'hdfs', 'http',
		'netstorage', 'seafile', 'sharefile', 'filescom', 'filefabric', 'storj',
		'sia', 'tardigrade', 'quatrix'
	],
	tools: ['alias', 'cache', 'chunker', 'combine', 'compress', 'crypt', 'hasher', 'memory', 'union', 'archive', 'local'],
	community: ['alist', 'alldebrid', 'terabox', 'teldrive'],
	cloud: [],
	other: []
};

const OAUTH_TYPES = new Set([
	'box',
	'drive',
	'dropbox',
	'google photos',
	'hidrive',
	'huaweidrive',
	'kdrive',
	'onedrive',
	'pcloud',
	'putio',
	'sharefile',
	'yandex',
	'zoho'
]);

const HIDDEN_OPTIONS = new Set([
	'description',
	'encoding',
	'auth_url',
	'token_url',
	'client_credentials',
	// Dropbox "shared_files" makes the remote read-only for individual shared
	// files and breaks every upload. Team folders use shared_folders instead.
	'shared_files'
]);

const SELECT_FIELDS = new Set(['provider', 'vendor', 'region', 'auth_version', 'drive_type']);

const EXTRA_GUIDES: Record<string, { guide: string[]; docs?: string; setupUrl?: string }> = {
	terabox: {
		docs: 'https://www.1024terabox.com/integrations/docs?lang=en',
		setupUrl: 'https://www.terabox.com',
		guide: [
			'Sign in at terabox.com (or 1024terabox.com) in any browser. CloudDock never sees your password.',
			'Open the browser developer tools (F12) and go to Application → Cookies → https://www.terabox.com.',
			'Copy the value of the cookie named "ndus". A full Cookie header from a Network request also works.',
			'Paste it into the Cookie field below. If your account lives on a regional domain, set Domain to that exact site.',
			'Click Connect. The cookie is stored in CloudDock\'s local rclone config, not sent anywhere else.',
			'Cookies expire when you sign out or after a long period. Reconnect with a fresh ndus value if listing stops working.'
		]
	},
	teldrive: {
		docs: 'https://github.com/tgdrive/teldrive',
		setupUrl: 'https://github.com/tgdrive/teldrive/blob/main/README.md',
		guide: [
			'Deploy Teldrive on your own server or use an existing instance. You need the web address of its API.',
			'Sign in to the Teldrive web app and create an API key in the user settings (or with the /api/user/apikey endpoint).',
			'Paste the base URL, for example https://teldrive.example.com, into API host.',
			'Paste the API key. Channel ID is optional; set it when the server stores chunks in a specific Telegram channel.',
			'Click Connect. Teldrive keeps the Telegram credentials; CloudDock only talks to your Teldrive server.'
		]
	},
	alist: {
		docs: 'https://alist.nn.ci',
		setupUrl: 'https://alist.nn.ci/guide/drivers/common.html',
		guide: [
			'Run an AList server (Docker, binary or a hosted instance) and add at least one storage drive in its admin panel.',
			'Paste the AList base URL, for example https://alist.example.com, into URL.',
			'Enter the AList username and password. If the server uses two-factor sign-in, put the current code in OTP code under Advanced.',
			'Root path defaults to / and can point at a single drive, for example /OneDrive.',
			'Click Connect. Every storage AList exposes then appears as one CloudDock source.'
		]
	},
	alldebrid: {
		docs: 'https://docs.alldebrid.com',
		setupUrl: 'https://alldebrid.com/apikeys',
		guide: [
			'Sign in at alldebrid.com and open the API keys page.',
			'Create a new API key (or copy an existing one). Treat it like a password.',
			'Paste the key below and click Connect.',
			'AllDebrid is a debrid service, not a general cloud drive: CloudDock shows the files already linked to your AllDebrid account.'
		]
	},
	drive: {
		docs: 'https://rclone.org/drive/',
		setupUrl: 'https://console.cloud.google.com/apis/credentials',
		guide: [
			'Click Connect. CloudDock shows an authorization link and never opens a browser unless you ask it to.',
			'Copy the link into any browser, sign in to the Google account that owns the drive, and approve access.',
			'The browser returns to 127.0.0.1; CloudDock captures the token and adds the drive. The tab can be closed.',
			'Optional: use your own OAuth client in Advanced. Create a Desktop client in Google Cloud Console and add http://127.0.0.1:53682/ as a redirect URI.',
			'Shared drives: put the shared drive ID in Team drive. Set "Shared with me" to true to list files others shared with you.'
		]
	},
	onedrive: {
		docs: 'https://rclone.org/onedrive/',
		setupUrl: 'https://entra.microsoft.com',
		guide: [
			'Click Connect and sign in with the Microsoft account that owns the drive.',
			'Personal, work or school accounts all work. For SharePoint, set Drive type to documentLibrary and paste the library ID.',
			'Business tenants may need an administrator to approve the app the first time. A Global Administrator can grant consent in Entra ID.',
			'Optional custom app: register an app in Entra ID, add a mobile/desktop redirect URI of http://127.0.0.1:53682/, then paste its client ID and secret in Advanced.'
		]
	},
	dropbox: {
		docs: 'https://rclone.org/dropbox/',
		guide: [
			'Click Connect and sign in at Dropbox.',
			'Approve the requested files.content read/write scope. The browser returns to 127.0.0.1 automatically.',
			'Team accounts: set Root namespace when you want a specific team space.',
			'Team / shared folders: turn on Shared folders. Do not use the old "shared files" mode — it is read-only and uploads fail with "not supported in shared files mode".',
			'Custom app (optional): create a scoped app in the Dropbox App Console, add http://127.0.0.1:53682/ as a redirect URI, then fill in the client ID and secret in Advanced.'
		]
	},
	box: {
		docs: 'https://rclone.org/box/',
		guide: [
			'Click Connect and sign in at Box.',
			'Approve access. For Box Enterprise, an admin may need to authorize the app.',
			'Optional: set Root folder ID to limit CloudDock to one folder.'
		]
	},
	pcloud: {
		docs: 'https://rclone.org/pcloud/',
		guide: [
			'Choose the region where your pCloud account was created (EU or US).',
			'Click Connect and sign in at pCloud.',
			'pCloud sometimes asks for a one-time code by email; enter it on the pCloud page.',
			'Optional: set Root folder ID to scope the source.'
		]
	},
	s3: {
		docs: 'https://rclone.org/s3/',
		guide: [
			'Choose your S3 provider. For Cloudflare R2, MinIO, Wasabi, Hetzner, IDrive e2 or any clone, keep "Other" and set the endpoint.',
			'Paste the access key ID and secret key. Use a key scoped to the bucket you need.',
			'Set the endpoint, for example https://<account>.r2.cloudflarestorage.com for R2, https://s3.us-east-1.amazonaws.com for AWS, or http://192.168.1.20:9000 for MinIO.',
			'Leave Region blank when the provider does not use one. For AWS, set the bucket region.',
			'Bucket name goes in the path field of the next step, for example "photos" or "backups/2026".'
		]
	},
	webdav: {
		docs: 'https://rclone.org/webdav/',
		guide: [
			'Paste the full WebDAV URL. Nextcloud: https://cloud.example.com/remote.php/dav/files/USERNAME/.',
			'Choose the vendor preset so redirects and quirks are handled correctly.',
			'Use an app password, not your main account password, when the server supports them.',
			'Click Connect. The path step lets you choose a subfolder.'
		]
	},
	sftp: {
		docs: 'https://rclone.org/sftp/',
		guide: [
			'Enter the host, port (22 by default) and username.',
			'Use a password or point at an OpenSSH private key. An encrypted key can use its passphrase.',
			'Click Connect. The first connection may ask you to trust the host key; key pinning is available under Advanced.',
			'NAS and VPS providers usually need the SSH/SFTP service enabled in their control panel.'
		]
	},
	ftp: {
		docs: 'https://rclone.org/ftp/',
		guide: [
			'Enter the FTP host, port (21 by default), username and password.',
			'Turn on explicit TLS when the server offers FTPS. Plain FTP sends credentials unencrypted.',
			'Click Connect, then choose a starting folder.'
		]
	},
	smb: {
		docs: 'https://rclone.org/smb/',
		guide: [
			'Enter the server hostname or IP address and the Windows username. Add the domain for workgroup or Active Directory accounts.',
			'Click Connect. The share name is part of the path, for example "Documents/Projects" on \\\\server\\Documents.',
			'Windows shares often require the account to have network access; a local account works when the share allows it.'
		]
	},
	mega: {
		docs: 'https://rclone.org/mega/',
		guide: [
			'Enter your MEGA email and password.',
			'MEGA may send a confirmation email or require a one-time code the first time a new client signs in.',
			'Click Connect. Large accounts can take a while to list the first time.'
		]
	},
	protondrive: {
		docs: 'https://rclone.org/protondrive/',
		guide: [
			'Enter your Proton username and password.',
			'If two-factor authentication is enabled, put the current 6-digit code in 2FA.',
			'Two-password Proton accounts also need the mailbox password under Advanced.',
			'Click Connect. Proton rate-limits API calls, so the first full index can be slow.'
		]
	},
	filen: {
		docs: 'https://rclone.org/filen/',
		guide: [
			'Install the Filen CLI and run "filen export-api-key" to print an API key. Copy only the key itself, not the whole terminal line.',
			'Enter the Filen account email, password and API key. CloudDock trims spaces and removes an accidental "API key:" prefix before saving.',
			'If the key is rejected, export a fresh one. Filen API keys are long single-line values; a short or wrapped value fails with "Invalid API key".',
			'Click Connect. Filen encrypts file contents end-to-end; CloudDock only sees the decrypted view through rclone.'
		]
	},
	internxt: {
		docs: 'https://rclone.org/internxt/',
		guide: [
			'Enter the email and password of your Internxt account.',
			'Click Connect. Internxt may ask for two-factor verification the first time.',
			'The backend is relatively new; keep very large indexes disabled if listing feels slow.'
		]
	},
	pikpak: {
		docs: 'https://rclone.org/pikpak/',
		guide: [
			'Enter your PikPak username and password.',
			'PikPak is region-restricted in some countries. Use the web app once in the same region before connecting.',
			'Click Connect. Files in the PikPak cloud download area can be listed and downloaded.'
		]
	},
	koofr: {
		docs: 'https://rclone.org/koofr/',
		guide: [
			'Sign in to Koofr and open Preferences → Security → App passwords.',
			'Generate an app password for rclone and paste it below together with your username. Do not use your main password.',
			'Click Connect.'
		]
	},
	jottacloud: {
		docs: 'https://rclone.org/jottacloud/',
		guide: [
			'Open https://www.jottacloud.com/web/secure and sign in.',
			'Scroll to Personal login token and click Generate.',
			'Paste the single-use token below and click Connect. CloudDock exchanges it for a regular OAuth token.',
			'If the token expires before you connect, generate a new one — each token can be used once.'
		]
	},
	hidrive: {
		docs: 'https://rclone.org/hidrive/',
		guide: [
			'Click Connect and sign in at HiDrive.',
			'Approve access. The default scope can read and write your files.',
			'Set Root prefix under Advanced to limit CloudDock to one folder.'
		]
	},
	kdrive: {
		docs: 'https://rclone.org/kdrive/',
		guide: [
			'Click Connect and sign in at Infomaniak kDrive.',
			'Choose the drive if the account has more than one. The drive ID is in the kDrive URL.',
			'Approve access and return to CloudDock.'
		]
	},
	yandex: {
		docs: 'https://rclone.org/yandex/',
		guide: [
			'Click Connect and sign in at Yandex.',
			'Approve access. Turn on App folder under Advanced if you want CloudDock limited to its own folder.',
			'Yandex may require a phone confirmation the first time.'
		]
	},
	mailru: {
		docs: 'https://rclone.org/mailru/',
		guide: [
			'Click Connect and sign in at Mail.ru Cloud.',
			'Approve access. If OAuth is blocked, you can use the username/password fields under Advanced instead.',
			'Mail.ru may ask for a one-time code by SMS.'
		]
	},
	'google photos': {
		docs: 'https://rclone.org/googlephotos/',
		guide: [
			'Click Connect and sign in with the Google account that owns the photos.',
			'Approve read access. Google Photos is read-only in rclone: CloudDock can browse and download, not upload.',
			'Set Start year to avoid listing your entire library during the first index.'
		]
	},
	b2: {
		docs: 'https://rclone.org/b2/',
		guide: [
			'Open the Backblaze B2 dashboard and create an application key with access to the bucket you need.',
			'Paste the key ID into Application key ID and the secret into Application key.',
			'Click Connect, then choose the bucket in the path step.'
		]
	},
	azureblob: {
		docs: 'https://rclone.org/azureblob/',
		guide: [
			'Paste the storage account name and one of its access keys from the Azure portal.',
			'Click Connect, then choose a container in the path step.',
			'For a custom endpoint (Azurite, sovereign cloud), set Endpoint under Advanced.'
		]
	},
	'google cloud storage': {
		docs: 'https://rclone.org/googlecloudstorage/',
		guide: [
			'Create a service account in Google Cloud Console and download its JSON key.',
			'Choose that JSON file and enter the project number.',
			'Click Connect, then choose a bucket in the path step.',
			'The service account needs Storage Object Admin (or a narrower role) on the bucket.'
		]
	},
	swift: {
		docs: 'https://rclone.org/swift/',
		guide: [
			'Enter the authentication URL, username, password/key and tenant name from your OpenStack cloud.',
			'v3 authentication uses the tenant/project name or ID. Set Auth version to 3 when the URL has no version.',
			'Click Connect, then choose a container.'
		]
	},
	seafile: {
		docs: 'https://rclone.org/seafile/',
		guide: [
			'Enter the Seafile server URL, username and password.',
			'If two-factor authentication is enabled, enter the current code.',
			'Click Connect. CloudDock lists the libraries you can access.'
		]
	},
	iclouddrive: {
		docs: 'https://rclone.org/iclouddrive/',
		guide: [
			'Enter your Apple ID and password. An app-specific password is strongly recommended.',
			'iCloud requires two-factor authentication. The rclone backend prompts for the 6-digit code on first sign-in.',
			'This backend is read-mostly and can be slow; use it for browsing and downloads rather than large transfers.'
		]
	},
	premiumizeme: {
		docs: 'https://rclone.org/premiumize/',
		guide: [
			'Open your premiumize.me account page and copy the API key.',
			'Paste it below and click Connect.',
			'premiumize.me is a cloud downloader; CloudDock lists the files stored in your Premiumize cloud.'
		]
	},
	sharefile: {
		docs: 'https://rclone.org/sharefile/',
		guide: [
			'Click Connect and sign in at Citrix ShareFile.',
			'Approve access. For multiple accounts, choose the subdomain shown on the ShareFile login page.',
			'Optional: set Root folder ID to limit CloudDock to one folder.'
		]
	},
	putio: {
		docs: 'https://rclone.org/putio/',
		guide: [
			'Click Connect and sign in at Put.io.',
			'Approve access. CloudDock can browse and download the files in your Put.io account.'
		]
	},
	zoho: {
		docs: 'https://rclone.org/zoho/',
		guide: [
			'Choose your Zoho region (.com, .eu, .in, .com.au, .jp).',
			'Click Connect and sign in at Zoho.',
			'Approve access. WorkDrive team folders appear as separate roots.'
		]
	},
	filefabric: {
		docs: 'https://rclone.org/filefabric/',
		guide: [
			'Enter the Enterprise File Fabric URL and a permanent token from your account settings.',
			'Click Connect. The token is revocable server-side.'
		]
	},
	linkbox: {
		docs: 'https://rclone.org/linkbox/',
		guide: [
			'Enter the Linkbox account email and password.',
			'Copy the token from https://www.linkbox.to/admin/account and paste it into the Token field.',
			'CloudDock obtains a web token on first use and stores it locally.',
			'Click Connect.'
		]
	},
	shade: {
		docs: 'https://rclone.org/shade/',
		guide: [
			'Enter the Shade drive ID and API key from the Shade console.',
			'Click Connect.'
		]
	},
	cloudinary: {
		docs: 'https://rclone.org/cloudinary/',
		guide: [
			'Enter the Cloudinary cloud name, API key and API secret from the dashboard.',
			'Click Connect. Cloudinary is media-oriented; folders map to Cloudinary folders.'
		]
	},
	imagekit: {
		docs: 'https://rclone.org/imagekit/',
		guide: [
			'Enter the ImageKit endpoint (https://ik.imagekit.io/your_id), public key and private key.',
			'Click Connect.'
		]
	},
	filescom: {
		docs: 'https://rclone.org/filescom/',
		guide: [
			'Create an API key in Files.com and paste it below.',
			'Click Connect. The account root appears as the source.'
		]
	},
	internetarchive: {
		docs: 'https://rclone.org/internetarchive/',
		guide: [
			'Create S3-like access keys at archive.org/account/s3.php.',
			'Paste the access key and secret, then click Connect.',
			'Internet Archive items are immutable; uploads create new items.'
		]
	},
	oracleobjectstorage: {
		docs: 'https://rclone.org/oracleobjectstorage/',
		guide: [
			'Enter the namespace, region, access key and secret from the OCI console.',
			'Click Connect, then choose a bucket.'
		]
	},
	storj: {
		docs: 'https://rclone.org/storj/',
		guide: [
			'Create an access grant in the Storj console and paste it below.',
			'Click Connect, then choose a bucket.'
		]
	},
	sia: {
		docs: 'https://rclone.org/sia/',
		guide: [
			'Enter the Sia API URL and password (or the API password from your renterd/siad config).',
			'Click Connect, then choose a bucket.'
		]
	},
	webdav_placeholder: {
		guide: []
	}
};

const META: Record<string, Meta> = {
	drive: {
		color: COLORS.drive,
		category: 'cloud',
		featured: 1,
		primary: ['root_folder_id', 'team_drive', 'shared_with_me', 'use_trash'],
		advanced: ['client_id', 'client_secret', 'scope', 'service_account_file'],
		...EXTRA_GUIDES.drive
	},
	onedrive: {
		color: COLORS.onedrive,
		category: 'cloud',
		featured: 2,
		primary: ['region', 'drive_id', 'drive_type', 'root_folder_id'],
		advanced: ['client_id', 'client_secret', 'tenant', 'tenant_url', 'access_scopes'],
		...EXTRA_GUIDES.onedrive
	},
	dropbox: {
		color: COLORS.dropbox,
		category: 'cloud',
		featured: 3,
		primary: ['root_namespace', 'shared_folders'],
		advanced: ['client_id', 'client_secret', 'impersonate', 'impersonate_admin'],
		...EXTRA_GUIDES.dropbox
	},
	terabox: {
		color: COLORS.terabox,
		category: 'community',
		featured: 4,
		community: true,
		needsCookie: true,
		primary: ['cookie', 'domain'],
		advanced: ['delete_permanently', 'upload_threads', 'user_agent', 'debug_level'],
		...EXTRA_GUIDES.terabox
	},
	mega: {
		category: 'cloud',
		featured: 5,
		primary: ['user', 'pass'],
		...EXTRA_GUIDES.mega
	},
	pcloud: {
		color: COLORS.pcloud,
		category: 'cloud',
		featured: 6,
		primary: ['region', 'root_folder_id'],
		advanced: ['client_id', 'client_secret', 'hostname'],
		...EXTRA_GUIDES.pcloud
	},
	box: {
		color: COLORS.box,
		category: 'cloud',
		featured: 7,
		primary: ['root_folder_id', 'box_sub_type'],
		advanced: ['client_id', 'client_secret', 'box_config_file', 'owned_by'],
		...EXTRA_GUIDES.box
	},
	s3: {
		color: COLORS.s3,
		category: 'protocol',
		featured: 8,
		primary: ['provider', 'access_key_id', 'secret_access_key', 'endpoint', 'region', 'location_constraint'],
		advanced: ['acl', 'storage_class', 'server_side_encryption', 'sse_kms_key_id', 'force_path_style', 'env_auth'],
		...EXTRA_GUIDES.s3
	},
	webdav: {
		color: COLORS.webdav,
		category: 'protocol',
		featured: 9,
		primary: ['url', 'vendor', 'user', 'pass'],
		advanced: ['bearer_token', 'headers'],
		...EXTRA_GUIDES.webdav
	},
	alist: {
		color: COLORS.alist,
		category: 'community',
		featured: 10,
		community: true,
		primary: ['url', 'username', 'password', 'root_path'],
		advanced: ['otp_code', 'cf_server', 'meta_pass', 'user_agent'],
		...EXTRA_GUIDES.alist
	},
	protondrive: {
		color: COLORS.protondrive,
		category: 'cloud',
		featured: 11,
		primary: ['username', 'password', '2fa'],
		advanced: ['mailbox_password', 'otp_secret_key'],
		...EXTRA_GUIDES.protondrive
	},
	filen: {
		color: COLORS.filen,
		category: 'cloud',
		featured: 12,
		primary: ['email', 'password', 'api_key'],
		...EXTRA_GUIDES.filen
	},
	smb: {
		color: COLORS.smb,
		category: 'protocol',
		featured: 13,
		primary: ['host', 'user', 'pass', 'domain', 'port'],
		...EXTRA_GUIDES.smb
	},
	sftp: {
		color: COLORS.sftp,
		category: 'protocol',
		featured: 14,
		primary: ['host', 'port', 'user', 'pass', 'key_file', 'key_file_pass'],
		advanced: ['known_hosts_file', 'key_use_agent', 'use_insecure_cipher'],
		...EXTRA_GUIDES.sftp
	},
	b2: {
		color: COLORS.b2,
		category: 'protocol',
		featured: 15,
		primary: ['account', 'key'],
		advanced: ['hard_delete', 'versions'],
		...EXTRA_GUIDES.b2
	},
	'google photos': {
		color: COLORS['google photos'],
		category: 'cloud',
		featured: 16,
		primary: ['read_only', 'start_year', 'include_archived'],
		advanced: ['client_id', 'client_secret', 'read_size'],
		...EXTRA_GUIDES['google photos']
	},
	teldrive: {
		color: COLORS.teldrive,
		category: 'community',
		featured: 17,
		community: true,
		primary: ['api_host', 'api_key', 'channel_id'],
		advanced: ['upload_host', 'upload_concurrency', 'page_size', 'encrypt_files', 'hash_enabled'],
		...EXTRA_GUIDES.teldrive
	},
	pikpak: {
		color: COLORS.pikpak,
		category: 'cloud',
		featured: 18,
		primary: ['user', 'pass'],
		...EXTRA_GUIDES.pikpak
	},
	alldebrid: {
		color: COLORS.alldebrid,
		category: 'community',
		featured: 19,
		community: true,
		primary: ['api_key'],
		...EXTRA_GUIDES.alldebrid
	},
	internxt: {
		color: COLORS.internxt,
		category: 'cloud',
		primary: ['email', 'pass'],
		...EXTRA_GUIDES.internxt
	},
	koofr: {
		color: COLORS.koofr,
		category: 'cloud',
		primary: ['provider', 'endpoint', 'user', 'password'],
		...EXTRA_GUIDES.koofr
	},
	jottacloud: {
		color: COLORS.jottacloud,
		category: 'cloud',
		primary: ['config_login_token'],
		advanced: ['client_id', 'client_secret'],
		extraFields: [
			{
				key: 'config_login_token',
				label: 'Personal login token',
				type: 'password',
				required: true,
				placeholder: 'Paste the single-use token from Jottacloud',
				help:
					'Generate it at https://www.jottacloud.com/web/secure → Personal login token. CloudDock exchanges it for a regular OAuth token; the login token itself is not kept.'
			}
		],
		...EXTRA_GUIDES.jottacloud
	},
	hidrive: {
		color: COLORS.hidrive,
		category: 'cloud',
		primary: ['root_prefix', 'scope_access', 'scope_role'],
		advanced: ['client_id', 'client_secret'],
		...EXTRA_GUIDES.hidrive
	},
	kdrive: {
		color: COLORS.kdrive,
		category: 'cloud',
		primary: ['drive_id', 'root_folder_id'],
		advanced: ['client_id'],
		...EXTRA_GUIDES.kdrive
	},
	yandex: {
		color: COLORS.yandex,
		category: 'cloud',
		primary: ['app_folder', 'hard_delete'],
		advanced: ['client_id', 'client_secret'],
		...EXTRA_GUIDES.yandex
	},
	mailru: {
		color: COLORS.mailru,
		category: 'cloud',
		primary: ['user', 'pass'],
		advanced: ['client_id', 'client_secret', 'speedup_enable'],
		...EXTRA_GUIDES.mailru
	},
	azureblob: {
		color: COLORS.azureblob,
		category: 'protocol',
		primary: ['account', 'key', 'sas_url'],
		...EXTRA_GUIDES.azureblob
	},
	'google cloud storage': {
		color: COLORS['google cloud storage'],
		category: 'protocol',
		primary: ['service_account_file', 'project_number', 'location'],
		advanced: ['service_account_credentials', 'anonymous', 'object_acl', 'bucket_acl'],
		...EXTRA_GUIDES['google cloud storage']
	},
	ftp: {
		color: COLORS.ftp ?? '#64748b',
		category: 'protocol',
		primary: ['host', 'port', 'user', 'pass', 'tls'],
		...EXTRA_GUIDES.ftp
	},
	swift: {
		color: COLORS.swift,
		category: 'protocol',
		primary: ['auth', 'user', 'key', 'tenant', 'region', 'auth_version'],
		...EXTRA_GUIDES.swift
	},
	seafile: {
		color: COLORS.seafile,
		category: 'protocol',
		primary: ['url', 'user', 'pass', '2fa'],
		...EXTRA_GUIDES.seafile
	},
	iclouddrive: {
		color: COLORS.iclouddrive,
		category: 'cloud',
		primary: ['apple_id', 'password', 'pictures_only'],
		...EXTRA_GUIDES.iclouddrive
	},
	premiumizeme: {
		color: COLORS.premiumizeme,
		category: 'cloud',
		primary: ['api_key'],
		...EXTRA_GUIDES.premiumizeme
	},
	putio: {
		color: COLORS.putio,
		category: 'cloud',
		...EXTRA_GUIDES.putio
	},
	zoho: {
		color: COLORS.zoho,
		category: 'cloud',
		primary: ['region', 'root_folder_id'],
		advanced: ['client_id', 'client_secret'],
		...EXTRA_GUIDES.zoho
	},
	sharefile: {
		color: COLORS.sharefile,
		category: 'cloud',
		primary: ['root_folder_id'],
		advanced: ['client_id', 'client_secret'],
		...EXTRA_GUIDES.sharefile
	},
	filefabric: {
		color: COLORS.filefabric,
		category: 'protocol',
		primary: ['url', 'permanent_token'],
		...EXTRA_GUIDES.filefabric
	},
	linkbox: {
		color: COLORS.linkbox,
		category: 'cloud',
		primary: ['email', 'password', 'token'],
		...EXTRA_GUIDES.linkbox
	},
	shade: {
		color: COLORS.shade,
		category: 'cloud',
		primary: ['drive_id', 'api_key'],
		...EXTRA_GUIDES.shade
	},
	cloudinary: {
		color: COLORS.cloudinary,
		category: 'cloud',
		primary: ['cloud_name', 'api_key', 'api_secret'],
		...EXTRA_GUIDES.cloudinary
	},
	imagekit: {
		color: COLORS.imagekit,
		category: 'cloud',
		primary: ['endpoint', 'public_key', 'private_key'],
		...EXTRA_GUIDES.imagekit
	},
	filescom: {
		color: COLORS.filescom,
		category: 'protocol',
		primary: ['api_key'],
		...EXTRA_GUIDES.filescom
	},
	internetarchive: {
		color: COLORS.internetarchive,
		category: 'cloud',
		primary: ['access_key_id', 'secret_access_key'],
		...EXTRA_GUIDES.internetarchive
	},
	oracleobjectstorage: {
		color: COLORS.oracleobjectstorage,
		category: 'protocol',
		primary: ['namespace', 'region', 'access_key_id', 'secret_access_key'],
		...EXTRA_GUIDES.oracleobjectstorage
	},
	storj: {
		color: COLORS.storj,
		category: 'protocol',
		primary: ['access_grant'],
		...EXTRA_GUIDES.storj
	},
	sia: {
		color: COLORS.sia,
		category: 'protocol',
		primary: ['api_url', 'api_password'],
		...EXTRA_GUIDES.sia
	},
	crypt: {
		category: 'tools',
		primary: ['remote', 'password', 'password2', 'filename_encryption', 'directory_name_encryption'],
		guide: [
			'Crypt is a wrapper: first add the storage you want to encrypt as a normal source.',
			'Set Remote to that rclone remote name plus a colon, for example "mega:".',
			'Choose a strong password and keep it safe: without it the encrypted files cannot be recovered.',
			'CloudDock creates an encrypted view; copy files into it and they are stored encrypted by the upstream remote.'
		]
	},
	chunker: {
		category: 'tools',
		primary: ['remote', 'chunk_size'],
		guide: [
			'Chunker splits large files into pieces so a storage backend with a file-size limit can hold them.',
			'Set Remote to the rclone remote and path that will hold the chunks, for example "s3:bucket/chunks".'
		]
	},
	union: {
		category: 'tools',
		primary: ['upstreams', 'action_policy', 'create_policy'],
		guide: [
			'Union merges several existing remotes into one view. List them in Upstreams, comma separated.',
			'Use rclone remote names, for example "drive:media,mega:media".'
		]
	},
	combine: {
		category: 'tools',
		primary: ['upstreams'],
		guide: [
			'Combine maps several remotes into named top-level folders.',
			'Format: remote1=path1 remote2=path2, for example "drive=media mega=backup".'
		]
	},
	cache: {
		category: 'tools',
		primary: ['remote', 'info_age', 'chunk_size'],
		guide: ['Cache wraps another remote and keeps metadata and chunks locally. Set Remote to the upstream remote.']
	},
	compress: {
		category: 'tools',
		primary: ['remote', 'compression_mode'],
		guide: ['Compress wraps another remote and transparently gzips files. Set Remote to the upstream remote.']
	},
	hasher: {
		category: 'tools',
		primary: ['remote', 'hashes'],
		guide: ['Hasher adds checksum support to a remote that lacks it. Set Remote to the upstream remote.']
	},
	alias: {
		category: 'tools',
		primary: ['remote'],
		guide: ['Alias points one remote name at another remote or subfolder. Set Remote to the target.']
	},
	archive: {
		category: 'tools',
		primary: ['remote', 'path'],
		guide: ['Archive reads files inside zip, tar and other archives without extracting them.']
	},
	memory: {
		category: 'tools',
		primary: [],
		guide: ['Memory is a temporary in-memory remote used for testing. It disappears when the app closes.']
	}
};

function titleCase(name: string): string {
	if (TITLE_OVERRIDES[name]) return TITLE_OVERRIDES[name];
	return name
		.replace(/[_-]+/g, ' ')
		.replace(/\b\w/g, (char) => char.toUpperCase());
}

function hashColor(name: string): string {
	const palette = ['#38bdf8', '#818cf8', '#f472b6', '#fb923c', '#34d399', '#eab308', '#f87171', '#a78bfa', '#2dd4bf', '#fbbf24'];
	let hash = 0;
	for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
	return palette[hash % palette.length];
}

function labelFor(key: string): string {
	const labels: Record<string, string> = {
		'2fa': 'Two-factor code',
		access_grant: 'Access grant',
		access_key_id: 'Access key ID',
		account: 'Account ID',
		api_host: 'API host',
		api_key: 'API key',
		api_password: 'API password',
		api_secret: 'API secret',
		api_url: 'API URL',
		apple_id: 'Apple ID',
		application_credential_id: 'Application credential ID',
		application_credential_secret: 'Application credential secret',
		auth: 'Authentication URL',
		auth_version: 'Authentication version',
		channel_id: 'Telegram channel ID',
		client_id: 'OAuth client ID',
		client_secret: 'OAuth client secret',
		cloud_name: 'Cloud name',
		cookie: 'Browser cookie',
		drive_id: 'Drive ID',
		drive_type: 'Drive type',
		email: 'Email',
		endpoint: 'Endpoint',
		key: 'Application key',
		key_file: 'Private key file',
		key_file_pass: 'Key passphrase',
		mailbox_password: 'Mailbox password',
		namespace: 'Namespace',
		otp_code: 'One-time code',
		otp_secret_key: 'OTP secret key',
		pass: 'Password',
		password: 'Password',
		permanent_token: 'Permanent token',
		private_key: 'Private key',
		project_number: 'Project number',
		public_key: 'Public key',
		root_folder_id: 'Root folder ID',
		root_namespace: 'Root namespace',
		root_path: 'Root path',
		root_prefix: 'Root prefix',
		sas_url: 'SAS URL',
		secret_access_key: 'Secret access key',
		service_account_file: 'Service account JSON',
		shared_with_me: 'Include shared with me',
		team_drive: 'Shared drive ID',
		tenant: 'Tenant / project',
		upstreams: 'Upstream remotes',
		url: 'Server URL',
		use_trash: 'Use trash for deletes',
		user: 'Username',
		username: 'Username',
		vendor: 'Vendor preset',
		shared_folders: 'Team / shared folders'
	};
	if (labels[key]) return labels[key];
	return key
		.replace(/[_-]+/g, ' ')
		.replace(/\b\w/g, (char) => char.toUpperCase());
}

const SECRET_KEY = /(^|_)(pass|password|secret|token|api_key|apikey|access_key|private_key|credential_secret)($|_)/i;

function mapOption(option: CatalogOption): ProviderField {
	let type: ProviderField['type'] = 'text';
	if (option.type === 'bool') type = 'checkbox';
	else if (['int', 'int64', 'float64'].includes(option.type)) type = 'number';
	else if (['stringArray', 'Dump'].includes(option.type)) type = 'textarea';
	else if (option.name === 'cookie') type = 'textarea';
	else if (option.password || SECRET_KEY.test(option.name)) type = 'password';
	if (/(^|_)(file|json)$/.test(option.name) && option.name !== 'service_account_credentials') type = 'file';

	const field: ProviderField = {
		key: option.name,
		label: labelFor(option.name),
		type,
		required: option.required,
		help: option.help.length > 1200 ? `${option.help.slice(0, 1200).trimEnd()}…` : option.help,
		defaultValue: option.default || undefined,
		password: option.password,
		advanced: option.advanced
	};
	if (option.examples?.length) {
		field.examples = option.examples.slice(0, 120);
		if (SELECT_FIELDS.has(option.name) && option.examples.length <= 80) {
			type = 'select';
			field.type = 'select';
			field.options = option.examples.map((example) => ({
				value: example.value,
				label: example.label ? `${example.value} — ${example.label}` : example.value
			}));
			delete field.examples;
		}
	}
	if (option.type === 'CommaSepList') field.placeholder = 'Comma separated values';
	if (option.type === 'SpaceSepList') field.placeholder = 'Space separated values';
	if (option.type === 'SizeSuffix') field.placeholder = 'For example 200Mi or 5G';
	if (option.type === 'Duration') field.placeholder = 'For example 1m or 24h';
	if (type === 'checkbox') field.defaultValue = option.default === 'true' ? 'true' : undefined;
	return field;
}

function buildCatalogDef(provider: (typeof PROVIDER_CATALOG)[number]): ProviderDef {
	const meta = META[provider.name] ?? {};
	const isOAuth = OAUTH_TYPES.has(provider.name);
	const optionMap = new Map<string, CatalogOption>();
	for (const option of provider.options) {
		// A few backends repeat an option name for provider-specific help; the
		// rclone config key is the same, so keep the first one.
		if (!optionMap.has(option.name)) optionMap.set(option.name, option);
	}
	const all = [...optionMap.values()]
		.filter((option) => !HIDDEN_OPTIONS.has(option.name))
		// OAuth backends receive their token from the sign-in flow. Static
		// backends such as Linkbox require the token as a user-supplied value.
		.filter((option) => !(isOAuth && option.name === 'token'));
	const byName = new Map(all.map((option) => [option.name, option]));
	const primaryKeys = meta.primary ?? [
		...all.filter((option) => option.required).map((option) => option.name),
		...all.filter((option) => !option.required && !option.advanced).slice(0, 6).map((option) => option.name)
	];
	const primarySet = new Set(primaryKeys);
	const extraFields = meta.extraFields ?? [];
	const fields = [
		...primaryKeys
			.map((key) => byName.get(key))
			.filter((option): option is CatalogOption => Boolean(option))
			.map(mapOption),
		...extraFields.filter((field) => !field.advanced)
	];
	const advancedKeys = new Set([...(meta.advanced ?? []), ...all.filter((option) => !primarySet.has(option.name)).map((option) => option.name)]);
	const advancedFields = [
		...[...advancedKeys]
			.filter((key) => !primarySet.has(key))
			.map((key) => byName.get(key))
			.filter((option): option is CatalogOption => Boolean(option))
			.map((option) => ({ ...mapOption(option), advanced: true })),
		...extraFields.filter((field) => field.advanced).map((field) => ({ ...field, advanced: true }))
	];

	const category =
		meta.category ??
		(CATEGORY_SETS.community.includes(provider.name)
			? 'community'
			: CATEGORY_SETS.protocol.includes(provider.name)
				? 'protocol'
				: CATEGORY_SETS.tools.includes(provider.name)
					? 'tools'
					: isOAuth
						? 'cloud'
						: 'other');

	const name = meta.name ?? titleCase(provider.name);
	const firstLine = provider.description.split('\n')[0].trim();
	return {
		id: provider.name,
		name,
		short: shortName(name),
		color: meta.color ?? COLORS[provider.name] ?? hashColor(provider.name),
		blurb: meta.blurb ?? (firstLine || `${name} storage through the bundled rclone engine.`),
		auth: isOAuth ? 'oauth' : 'static',
		remoteType: provider.name,
		fields,
		advancedFields,
		docs: meta.docs ?? rcloneDocs(provider.name),
		guide: meta.guide,
		setupUrl: meta.setupUrl,
		category,
		featured: meta.featured ? true : undefined,
		community: meta.community,
		needsCookie: meta.needsCookie
	};
}

function rcloneDocs(name: string): string {
	const known: Record<string, string> = {
		'google cloud storage': 'https://rclone.org/googlecloudstorage/',
		'google photos': 'https://rclone.org/googlephotos/',
		internetarchive: 'https://rclone.org/internetarchive/',
		oracleobjectstorage: 'https://rclone.org/oracleobjectstorage/',
		premiumizeme: 'https://rclone.org/premiumize/',
		azureblob: 'https://rclone.org/azureblob/',
		azurefiles: 'https://rclone.org/azurefiles/',
		alist: 'https://alist.nn.ci',
		alldebrid: 'https://docs.alldebrid.com',
		terabox: 'https://www.1024terabox.com/integrations/docs?lang=en',
		teldrive: 'https://github.com/tgdrive/teldrive'
	};
	return known[name] ?? `https://rclone.org/${name.replace(/\s+/g, '')}/`;
}

function shortName(name: string): string {
	const words = name.replace(/[^\w\s.&/]/g, ' ').split(/\s+/).filter(Boolean);
	if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
	return words
		.slice(0, 3)
		.map((word) => word[0])
		.join('')
		.toUpperCase();
}

const ARCHIVE_METADATA: ProviderMetadataField[] = [
	{
		key: 'title',
		label: 'Item Title',
		type: 'text',
		required: true,
		placeholder: 'The title shown on archive.org',
		help: 'Every Internet Archive upload belongs to an item. The title identifies that item.'
	},
	{
		key: 'source',
		label: 'Page URL',
		type: 'text',
		required: true,
		placeholder: 'https://example.com/original-project',
		help: 'The original page or project this upload came from. Required by the Archive.'
	},
	{
		key: 'description',
		label: 'Description',
		type: 'textarea',
		required: true,
		placeholder: 'What this item contains, in a sentence or two',
		help: 'A short, human-readable description. Archive.org shows it on the item page.'
	},
	{
		key: 'subject',
		label: 'Subject Tags',
		type: 'tags',
		required: true,
		placeholder: 'clouddock backup documents',
		help: 'Space- or comma-separated tags.'
	},
	{
		key: 'collection',
		label: 'Collection',
		type: 'text',
		required: true,
		defaultValue: 'opensource',
		placeholder: 'opensource',
		help: 'The Archive collection that should receive this item. Your account must be allowed to upload to it.'
	},
	{
		key: 'creator',
		label: 'Creator',
		type: 'text',
		recommended: true,
		placeholder: 'Your name or organisation'
	},
	{
		key: 'date',
		label: 'Date',
		type: 'date',
		recommended: true,
		help: 'The date the material was created, not today’s upload date.'
	},
	{
		key: 'language',
		label: 'Language',
		type: 'text',
		recommended: true,
		placeholder: 'eng'
	},
	{
		key: 'licenseurl',
		label: 'License',
		type: 'text',
		recommended: true,
		placeholder: 'https://creativecommons.org/licenses/by/4.0/'
	},
	{
		key: 'mediatype',
		label: 'Media Type',
		type: 'select',
		recommended: true,
		defaultValue: 'data',
		options: ['data', 'texts', 'image', 'audio', 'video', 'software', 'web'],
		help: 'Archive.org requires a media type for item derivation. “data” is safe for backups.'
	}
];

const LIMITATIONS: Record<string, string[]> = {
	internetarchive: [
		'Items are immutable. Renaming or overwriting an existing item is not supported; upload a new item instead.',
		'The required item metadata is sent as x-archive-meta headers on every upload.',
		'Derivation can take hours for large items. CloudDock does not wait for it.',
		'Folder transfers resume by skipping files that already finished; an interrupted single file restarts.'
	],
	terabox: [
		'The browser cookie (ndus) expires. Reconnect by pasting a fresh cookie when uploads start failing.',
		'Uploads are limited by the Terabox account tier; large files can fail without a clear server message.',
		'No server-side copy; moving files downloads and re-uploads them.'
	],
	drive: [
		'Google Drive cannot store two files with the same name in one folder. CloudDock renames conflicts.',
		'Native Google Docs files have no download size until exported; previews may be unavailable.',
		'Shared drives need the Shared drive ID; My Drive files are separate.'
	],
	'google photos': [
		'Google Photos is not a normal folder file system. Albums map to folders and metadata edits are limited.',
		'Original quality uploads require the right account settings.'
	],
	onedrive: [
		'Personal and business accounts use different endpoints. Choose the region and drive type that match the account.',
		'Files locked by Office may fail to upload until they are closed.'
	],
	dropbox: [
		'Dropbox rate-limits bulk operations. Folder transfers may pause and retry automatically.',
		'Paper documents are not exposed as files.'
	],
	webdav: [
		'Some WebDAV servers reject large uploads or do not support range requests, so resume depends on the server.',
		'Self-signed certificates need the server certificate to be trusted by Windows first.'
	],
	s3: [
		'Bucket policies, object lock and versioning are controlled by the provider, not CloudDock.',
		'Multipart uploads resume per part; a single interrupted small file restarts.'
	],
	b2: [
		'Application keys must allow list/read/write for the chosen bucket.',
		'Large files use multipart uploads; unfinished parts remain until the provider cleans them.'
	],
	ftp: ['FTP has no checksums and often no resume. Use SFTP or WebDAV when integrity matters.'],
	sftp: ['Key files must be in OpenSSH or PEM format. Encrypted keys need their passphrase.'],
	local: ['CloudDock never uploads file contents for local locations; only names, sizes and dates are indexed.']
};

function deriveAuthTags(def: ProviderDef): ProviderAuthTag[] {
	const tags = new Set<ProviderAuthTag>();
	if (def.auth === 'oauth') tags.add('browser-sign-in');
	if (def.auth === 'config') tags.add('custom-config');
	if (def.needsCookie) tags.add('cookie');
	const keys = def.fields.map((field) => field.key);
	if (keys.includes('cookie')) tags.add('cookie');
	if (
		keys.some((key) =>
			[
				'access_key_id',
				'api_key',
				'api_secret',
				'app_key',
				'application_key',
				'client_id',
				'key',
				'key_id',
				'secret_access_key',
				'token'
			].includes(key)
		)
	) {
		tags.add('api-required');
	}
	if (keys.some((key) => ['client_id', 'client_secret'].includes(key))) tags.add('developer-app');
	if (keys.some((key) => ['url', 'endpoint', 'vendor'].includes(key))) tags.add('self-hosted');
	if (tags.size === 0) tags.add('credentials');
	if (!tags.has('browser-sign-in') && !tags.has('cookie') && !tags.has('custom-config')) {
		tags.add('credentials');
	}
	return [...tags];
}

function deriveSetupMethods(def: ProviderDef): ProviderSetupMethod[] {
	const methods: ProviderSetupMethod[] = [];
	const required = def.fields.filter((field) => field.required).map((field) => field.label);
	const docs = def.docs ?? def.setupUrl ?? 'https://rclone.org/';
	if (def.auth === 'oauth') {
		methods.push({
			title: 'Browser sign-in (recommended)',
			tag: 'browser-sign-in',
			recommended: true,
			summary: 'CloudDock opens its own Chromium browser. Approve access there and the token is captured locally.',
			steps: [
				'Click Start browser sign-in. CloudDock starts rclone’s local authorization listener and opens its built-in browser.',
				'Approve access for the account that owns the files. If the provider blocks the built-in window, copy the link into another browser or device.',
				'Return to CloudDock. The token is captured automatically; the browser never needs to be your Windows default. A 127.0.0.1 “success” page is normal.',
				'If the redirect did not finish, paste the final address bar URL into “Paste the redirect URL” and CloudDock will analyze it.',
				'Choose the starting folder (optional) and finish. Repeat with a fresh link if the session times out.'
			],
			url: docs
		});
		methods.push({
			title: 'Another device or a portable browser',
			tag: 'browser-sign-in',
			summary: 'Use this when the PC has no browser or the default browser is locked down.',
			steps: [
				'Start the sign-in and copy the authorization link.',
				'Open the link on any device. Sign in and approve access.',
				'The browser redirects to 127.0.0.1 and may fail to load. Copy the complete final URL.',
				'Paste that URL into CloudDock’s manual field. The code and state are validated before delivery.',
				'Never reuse an old link; each attempt has its own state.'
			]
		});
	}
	if (def.needsCookie || def.fields.some((field) => field.key === 'cookie')) {
		methods.push({
			title: 'Paste a browser cookie',
			tag: 'cookie',
			recommended: true,
			summary: 'For providers without an rclone OAuth app. The cookie stays in your local rclone.conf.',
			steps: [
				'Open the provider in a browser and sign in.',
				'Open Developer tools (F12) → Application/Storage → Cookies for the provider domain.',
				'Copy the required cookie (for Terabox, the ndus value) — not your password.',
				'Paste it into the Cookie field. Close the browser if the cookie is session-bound.',
				'If uploads later fail, repeat these steps: cookies expire.'
			],
			url: docs
		});
	}
	if (def.auth === 'config') {
		methods.push({
			title: 'Paste an rclone config block',
			tag: 'custom-config',
			recommended: true,
			steps: [
				'Copy a [section] block from an existing rclone.conf or from the provider’s rclone documentation.',
				'Make sure it contains a type = … line and every credential the backend needs.',
				'Paste it below. The section name is replaced with a generated CloudDock remote name.',
				'Click Connect. If it fails, use rclone’s own error text to fix the missing option.'
			],
			url: docs
		});
	}
	if (!def.auth || def.auth === 'static') {
		methods.push({
			title: 'Connect with credentials',
			tag: 'credentials',
			recommended: true,
			summary: required.length ? `Have these ready: ${required.join(', ')}.` : 'Use the values from the provider dashboard.',
			steps: [
				'Open the provider’s developer or account settings using the link below.',
				'Create an application key, access key or app password with read/write access.',
				'Paste the values into the form. Use a token rather than your main account password when the provider offers one.',
				'Choose a starting folder if you do not want the whole account indexed.',
				'Click Connect, then test the location from the sidebar.'
			],
			url: def.setupUrl ?? docs
		});
		methods.push({
			title: 'Use a raw rclone block (fallback)',
			tag: 'custom-config',
			summary: 'If the form does not expose an option your server needs, create a Custom rclone backend instead.',
			steps: [
				'Copy the backend’s config block from rclone’s documentation.',
				'Add a Custom rclone backend location and paste the block.',
				'This accepts every option the bundled engine supports, including options CloudDock does not render.'
			],
			url: docs
		});
	}
	if (def.auth === 'oauth') {
		methods.push({
			title: 'Use a raw rclone token (fallback)',
			tag: 'custom-config',
			steps: [
				'On another machine with rclone installed, run rclone config and create the same backend.',
				'Copy the resulting [remote] block, including the token.',
				'Add a Custom rclone backend in CloudDock and paste the block. Tokens are portable between rclone versions.'
			],
			url: docs
		});
	}
	return methods;
}

function enrichProvider(def: ProviderDef): ProviderDef {
	const metadataFields = def.id === 'internetarchive' ? ARCHIVE_METADATA : def.metadataFields;
	const requiredMetadata = (metadataFields ?? []).filter((field) => field.required);
	return {
		...def,
		authTags: def.authTags ?? deriveAuthTags(def),
		setupMethods: def.setupMethods ?? deriveSetupMethods(def),
		metadataFields,
		requirements:
			def.requirements ??
			[
				...(def.fields.filter((field) => field.required).map((field) => field.label)),
				...(requiredMetadata.map((field) => field.label)),
				'Read/write access to the folder you want CloudDock to manage'
			],
		limitations: def.limitations ?? LIMITATIONS[def.id] ?? [],
		supportsResume: def.supportsResume ?? true,
		resumeNote:
			def.resumeNote ??
			'Folder transfers skip files that already finished. An interrupted single file restarts unless the provider supports ranged uploads.'
	};
}

const fromCatalog = PROVIDER_CATALOG
	.filter((provider) => provider.name !== 'local')
	.map(buildCatalogDef)
	.map(enrichProvider);

const curatedExtras: ProviderDef[] = [
	{
		id: 'local',
		name: 'Local folder',
		short: 'LOC',
		color: COLORS.local,
		blurb: 'A folder, internal disk, USB drive or network path on this PC.',
		auth: 'static',
		remoteType: 'local',
		fields: [],
		category: 'other'
	},
	{
		id: 'custom',
		name: 'Custom rclone backend',
		short: '···',
		color: COLORS.custom,
		blurb: 'Paste any rclone config block. Every backend in the bundled engine can be used this way.',
		auth: 'config',
		remoteType: 'custom',
		fields: [
			{
				key: 'block',
				label: 'rclone config block',
				type: 'textarea',
				required: true,
				placeholder:
					'[myremote]\ntype = s3\nprovider = Other\naccess_key_id = …\nsecret_access_key = …\nendpoint = https://…',
				help: 'The [section] name is replaced with a generated CloudDock remote name.'
			}
		],
		category: 'tools',
		guide: [
			'Paste a block copied from an existing rclone.conf, or from the rclone docs for your provider.',
			'The block must include a "type = ..." line. The section name is replaced automatically.',
			'Use this for wrapper backends or options the form does not expose.'
		]
	}
];

// local is not offered in the cloud picker.
export const PROVIDERS: ProviderDef[] = [
	...fromCatalog.filter((provider) => provider.id !== 'local'),
	...curatedExtras.map(enrichProvider)
].sort((a, b) => {
	const af = a.featured ? 0 : 1;
	const bf = b.featured ? 0 : 1;
	if (af !== bf) return af - bf;
	if (a.category !== b.category) {
		const order: ProviderCategory[] = ['cloud', 'community', 'protocol', 'tools', 'other'];
		return order.indexOf(a.category) - order.indexOf(b.category);
	}
	return a.name.localeCompare(b.name);
});

export const PROVIDER_MAP: Record<string, ProviderDef> = Object.fromEntries(
	PROVIDERS.map((provider) => [provider.id, provider])
);

// Older NexusDrive builds stored these ids. Keep them resolvable so existing
// sources, colors and reconnect flows continue to work.
export const PROVIDER_ALIASES: Record<string, string> = {
	gdrive: 'drive',
	azblob: 'azureblob',
	gcs: 'google cloud storage'
};

PROVIDER_MAP.local = curatedExtras.find((provider) => provider.id === 'local')!;
for (const [alias, target] of Object.entries(PROVIDER_ALIASES)) {
	const def = PROVIDER_MAP[target];
	if (def) PROVIDER_MAP[alias] = { ...def, id: alias };
}

export function providerFor(id: string | undefined): ProviderDef | undefined {
	if (!id) return undefined;
	return PROVIDER_MAP[id] ?? PROVIDER_MAP[PROVIDER_ALIASES[id]];
}

export function providerName(id: string): string {
	return providerFor(id)?.name ?? id;
}

export const FEATURED_PROVIDERS = PROVIDERS.filter((provider) => provider.featured);
export const CLOUD_PROVIDERS = PROVIDERS.filter(
	(provider) => provider.category === 'cloud' || provider.category === 'community'
);
export const EXTRA_PROVIDER_IDS = ['terabox', 'teldrive', 'alist', 'alldebrid'];

export const FILE_KIND_EXTENSIONS: Record<string, string[]> = {
	image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'avif', 'heic', 'heif', 'tif', 'tiff', 'ico'],
	// `.ts` is checked as code before video below, since TypeScript is far more
	// common on a developer's disk than an MPEG transport stream.
	code: ['js', 'jsx', 'ts', 'tsx', 'rs', 'go', 'py', 'java', 'c', 'cpp', 'h', 'hpp', 'cs', 'rb', 'php', 'swift', 'kt', 'kts', 'html', 'css', 'scss', 'json', 'yaml', 'yml', 'toml', 'xml', 'sql', 'sh', 'ps1', 'bat', 'lua', 'dart', 'ex', 'exs', 'vue', 'svelte', 'astro'],
	video: ['mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'm4v', 'mpg', 'mpeg', 'flv', '3gp', 'ts'],
	audio: ['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'wma', 'opus', 'aiff', 'mid', 'midi'],
	document: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'epub', 'txt', 'md', 'csv', 'pages', 'numbers', 'key'],
	archive: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'iso', 'cab', 'dmg', 'tgz']
};

export function kindForExtension(ext: string): string {
	const e = ext.toLowerCase().replace(/^\./, '');
	for (const [kind, list] of Object.entries(FILE_KIND_EXTENSIONS)) {
		if (list.includes(e)) return kind;
	}
	return 'other';
}

export const IMAGE_EXTENSIONS = FILE_KIND_EXTENSIONS.image;
export const VIDEO_EXTENSIONS = FILE_KIND_EXTENSIONS.video;
export const TEXT_EXTENSIONS = [
	'txt', 'md', 'markdown', 'json', 'jsonc', 'yaml', 'yml', 'toml', 'xml', 'csv', 'tsv',
	'js', 'jsx', 'ts', 'tsx', 'rs', 'go', 'py', 'java', 'c', 'cpp', 'h', 'hpp', 'cs', 'rb',
	'php', 'swift', 'kt', 'html', 'css', 'scss', 'sql', 'sh', 'ps1', 'bat', 'log', 'ini',
	'cfg', 'conf', 'env', 'gitignore', 'lua', 'dart', 'vue', 'svelte'
];

export const DEFAULT_EXCLUDES = [
	'$Recycle.Bin',
	'System Volume Information',
	'node_modules',
	'.git',
	'AppData/Local/Temp',
	'Windows/WinSxS',
	'pagefile.sys',
	'hiberfil.sys',
	'swapfile.sys'
];
