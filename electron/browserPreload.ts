import { contextBridge, ipcRenderer } from 'electron';
import type {
	BrowserApi,
	BrowserCaptureInput,
	BrowserContext,
	BrowserCookie,
	BrowserNavState,
	BrowserSessionSnapshot
} from '../shared/browser';
import type { BrowserProfile, OAuthSession } from '../shared/types';

function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
	return ipcRenderer.invoke(channel, ...args) as Promise<T>;
}

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
	const listener = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload);
	ipcRenderer.on(channel, listener);
	return () => ipcRenderer.removeListener(channel, listener);
}

const api: BrowserApi = {
	context: () => invoke<BrowserContext>('browser:context'),
	cookies: (url) => invoke<BrowserCookie[]>('browser:cookies', url),
	capture: (input: BrowserCaptureInput) =>
		invoke<BrowserSessionSnapshot>('browser:capture', input),
	sessions: () => invoke<BrowserSessionSnapshot[]>('browser:sessions'),
	removeSession: (id) => invoke<void>('browser:removeSession', id),
	clear: () => invoke<void>('browser:clear'),
	openExternal: (url) => invoke<void>('browser:openExternal', url),
	oauthState: () => invoke<OAuthSession[]>('browser:oauthState'),
	oauthManual: (id, value) => invoke<OAuthSession>('browser:oauthManual', id, value),
	close: () => invoke<void>('browser:close'),
	switchProfile: (id) => invoke<void>('browser:switchProfile', id),
	profiles: () => invoke<BrowserProfile[]>('browser:profiles'),
	addProfile: (name, provider) => invoke<BrowserProfile>('browser:addProfile', name, provider),
	onNavigate: (callback) => subscribe<string>('browser:navigate', callback),
	onContext: (callback) => subscribe<BrowserContext>('browser:context-changed', callback),
	onNav: (callback) => subscribe<BrowserNavState>('browser:nav', callback),
	onOAuth: (callback) => subscribe<OAuthSession>('oauth:update', callback),
	onToast: (callback) =>
		subscribe<{ type: string; message: string }>('toast', callback)
};

contextBridge.exposeInMainWorld('clouddockBrowser', api);
