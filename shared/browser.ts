import type { BrowserProfile, OAuthSession } from './types';

export type BrowserTheme = 'dark' | 'light';

/** One step in the live sign-in guide shown by the built-in browser. */
export interface BrowserGuideStep {
	title: string;
	detail: string;
}

/**
 * Provider-aware sign-in guidance. The built-in browser renders this under
 * its address bar; the main window renders it as a floating strip when an
 * installed browser (Chrome, Edge, …) was chosen instead.
 */
export interface BrowserGuide {
	providerId?: string;
	providerName: string;
	mode: 'builtin' | 'external';
	title: string;
	summary: string;
	url?: string;
	/** Provider authenticates with a browser cookie rather than OAuth. */
	cookie: boolean;
	cookieName?: string;
	steps: BrowserGuideStep[];
	note?: string;
}

/** Context handed to the built-in browser window when it is opened. */
export interface BrowserContext {
	/** Initial page. Empty opens the CloudDock home screen. */
	url?: string;
	/** Active rclone authorization this browser is helping with. */
	oauthSessionId?: string;
	providerName?: string;
	theme?: BrowserTheme;
	userAgent?: string;
	/** Isolated Chromium partition for this account/profile. */
	partition?: string;
	profileId?: string;
	profileName?: string;
	profiles?: BrowserProfile[];
	guide?: BrowserGuide;
}

export interface BrowserNavState {
	url: string;
	title: string;
	canGoBack: boolean;
	canGoForward: boolean;
	loading?: boolean;
	/** 0..1 when the page is loading, 1 when fully loaded. */
	progress?: number;
	error?: string;
}

export interface BrowserCookie {
	name: string;
	value: string;
	domain: string;
	path: string;
	secure: boolean;
	httpOnly: boolean;
	session: boolean;
	expirationDate?: number;
}

export interface BrowserCaptureInput {
	url: string;
	title: string;
	cookies: BrowserCookie[];
	localStorage: Record<string, string>;
	sessionStorage: Record<string, string>;
}

export interface BrowserSessionSnapshot extends BrowserCaptureInput {
	id: string;
	host: string;
	capturedAt: number;
	file: string;
}

export interface BrowserApi {
	context(): Promise<BrowserContext>;
	cookies(url: string): Promise<BrowserCookie[]>;
	capture(input: BrowserCaptureInput): Promise<BrowserSessionSnapshot>;
	sessions(): Promise<BrowserSessionSnapshot[]>;
	removeSession(id: string): Promise<void>;
	clear(): Promise<void>;
	openExternal(url: string): Promise<void>;
	oauthState(): Promise<OAuthSession[]>;
	oauthManual(id: string, value: string): Promise<OAuthSession>;
	close(): Promise<void>;
	/** Reopen the browser window with another isolated account profile. */
	switchProfile(id: string): Promise<void>;
	profiles(): Promise<BrowserProfile[]>;
	addProfile(name: string, provider?: string): Promise<BrowserProfile>;
	onNavigate(callback: (url: string) => void): () => void;
	onContext(callback: (context: BrowserContext) => void): () => void;
	onNav(callback: (state: BrowserNavState) => void): () => void;
	onOAuth(callback: (session: OAuthSession) => void): () => void;
	onToast(callback: (toast: { type: string; message: string }) => void): () => void;
}
