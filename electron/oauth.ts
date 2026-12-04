import { spawn, type ChildProcess } from 'node:child_process';
import type { Ctx } from './context';
import type { OAuthSession, OAuthStartInput, Source } from '../shared/types';
import { providerFor } from '../shared/providers';
import type { Rclone } from './rclone';
import { cleanRcloneError, extractToken } from './rclone';
import { shortId } from './util';
import { openUrl } from './browsers';

interface SessionState {
	session: OAuthSession;
	child: ChildProcess;
	remote: string;
	remotePath: string;
	port?: number;
	state?: string;
	output: string;
	settled: boolean;
	timer: NodeJS.Timeout;
}

const URL_TIMEOUT = 45_000;

const URL_PATTERN =
	/https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)\/auth\?[^\s"'<>]+/i;

function parseAuthUrl(url: string): { port: number; state: string } | null {
	try {
		const parsed = new URL(url);
		const port = Number(parsed.port) || 80;
		const state = parsed.searchParams.get('state') ?? '';
		return { port, state };
	} catch {
		return null;
	}
}

function stripHtml(value: string): string {
	return value
		.replace(/<script[\s\S]*?<\/script>/gi, ' ')
		.replace(/<style[\s\S]*?<\/style>/gi, ' ')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&quot;/g, '"')
		.replace(/&amp;/g, '&')
		.replace(/&#39;/g, "'")
		.replace(/\s+/g, ' ')
		.trim();
}

export class OAuthManager {
	private sessions = new Map<string, SessionState>();

	constructor(
		private ctx: Ctx,
		private rclone: Rclone,
		private finish: (
			providerId: string,
			name: string,
			remote: string,
			remotePath: string
		) => Promise<Source>
	) {}

	list(): OAuthSession[] {
		return [...this.sessions.values()]
			.map((item) => item.session)
			.filter((session) => session.status === 'starting' || session.status === 'waiting');
	}

	/** Every session, including finished ones, for the built-in browser UI. */
	all(): OAuthSession[] {
		return [...this.sessions.values()].map((item) => item.session);
	}

	get(id: string): OAuthSession | null {
		return this.sessions.get(id)?.session ?? null;
	}

	async start(input: OAuthStartInput): Promise<OAuthSession> {
		const def = providerFor(input?.provider);
		if (!def) throw new Error('Unknown provider.');
		if (def.auth !== 'oauth') throw new Error('This provider does not use browser sign-in.');
		if (!input.name?.trim()) throw new Error('Give this source a name.');

		for (const active of this.sessions.values()) {
			if (active.session.status === 'starting' || active.session.status === 'waiting') {
				throw new Error(
					'Another sign-in is already waiting. Finish or cancel it before starting a new one.'
				);
			}
		}

		const name = input.name.trim().slice(0, 80);
		const remote = shortId('cdock_');
		const config = input.config ?? {};
		await this.rclone.ensure();

		// Store the non-token settings on the remote first so a custom client ID,
		// tenant or region survives after the token arrives. `--non-interactive`
		// is essential: without it rclone starts its own browser flow and blocks.
		await this.rclone.createRemote(remote, def.id, config);

		const info = await this.rclone.detect();
		if (!info.available || !info.path) throw new Error('The cloud engine is not installed.');
		const args = [
			'--config',
			this.rclone.configPath,
			'--cache-dir',
			this.rclone.cacheDir,
			'authorize',
			def.remoteType
		];
		// A config blob makes the sign-in use every stored OAuth setting
		// (client id/secret, tenant, region, auth/token URLs, scope). The older
		// client-id/secret pair is only a fallback for remotes with no blob.
		const blob = await this.rclone.oauthConfigBlob(remote);
		if (blob) {
			args.push(blob);
		} else if (config.client_id && config.client_secret) {
			args.push(config.client_id, config.client_secret);
		}
		args.push('--auth-no-open-browser');

		const session: OAuthSession = {
			id: shortId('oauth_'),
			provider: def.id,
			name,
			status: 'starting',
			message: 'Starting the local authorization listener…',
			createdAt: Date.now()
		};

		const child = spawn(info.path, args, {
			windowsHide: true,
			stdio: ['pipe', 'pipe', 'pipe']
		});

		const timeoutMinutes = Math.max(
			2,
			Math.min(60, Number(this.ctx.store.data.settings.oauthTimeoutMinutes) || 20)
		);
		const item: SessionState = {
			session,
			child,
			remote,
			remotePath: String(input.path ?? ''),
			output: '',
			settled: false,
			timer: setTimeout(() => {
				void this.fail(
					item,
					`Authorization timed out after ${timeoutMinutes} minutes. Start again — the link is valid only while this window is open.`
				);
			}, timeoutMinutes * 60_000)
		};
		this.sessions.set(session.id, item);
		this.emit(session);

		const handle = (chunk: Buffer) => {
			const text = chunk.toString('utf8');
			item.output += text;
			if (item.output.length > 400_000) item.output = item.output.slice(-240_000);
			if (!session.url) {
				const match = text.match(URL_PATTERN) ?? item.output.match(URL_PATTERN);
				if (match?.[0]) {
					const parsed = parseAuthUrl(match[0]);
					if (parsed) {
						item.port = parsed.port;
						item.state = parsed.state;
						session.url = match[0];
						session.status = 'waiting';
						session.message =
							'CloudDock is opening its built-in browser. Approve access there, or use the link below. The token is captured automatically on this PC.';
						this.emit(session);
					}
				}
			}
		};
		child.stdout?.on('data', handle);
		child.stderr?.on('data', handle);
		child.stdin?.on('error', () => undefined);

		child.on('error', (error) => {
			void this.fail(item, `Could not start the authorization helper: ${error.message}`);
		});

		child.on('close', (code) => {
			clearTimeout(item.timer);
			if (item.settled) return;
			if (session.status === 'cancelled') return;
			const token = extractToken(item.output);
			if (code === 0 && token) {
				void this.complete(item, token);
				return;
			}
			const detail = cleanRcloneError(item.output);
			void this.fail(
				item,
				detail ||
					(code === 0
						? 'Sign-in finished but no token was returned. Try again and keep the browser open until it says success.'
						: `Sign-in was not completed (exit code ${code ?? 'unknown'}).`)
			);
		});

		// Return as soon as the link is visible. The child keeps running.
		const started = await new Promise<boolean>((resolve) => {
			const deadline = Date.now() + URL_TIMEOUT;
			const poll = () => {
				if (item.settled) return resolve(false);
				if (session.url) return resolve(true);
				if (Date.now() > deadline) return resolve(false);
				setTimeout(poll, 150);
			};
			poll();
		});
		if (!started) {
			if (session.status !== 'error') {
				await this.fail(
					item,
					cleanRcloneError(item.output) ||
						'The authorization helper did not produce a link. Check that port 53682 is not blocked, then try again.'
				);
			}
			throw new Error(session.error || 'Could not start authorization.');
		}
		return session;
	}

	private emit(session: OAuthSession): void {
		this.ctx.send('oauth:update', { ...session });
	}

	private async complete(item: SessionState, token: string): Promise<void> {
		if (item.settled && item.session.status === 'success') return;
		item.settled = true;
		clearTimeout(item.timer);
		const session = item.session;
		session.status = 'starting';
		session.message = 'Token received. Verifying the connection…';
		this.emit(session);
		try {
			await this.rclone.configUpdateToken(item.remote, token);
			const source = await this.finish(
				session.provider,
				session.name,
				item.remote,
				item.remotePath
			);
			session.source = source;
			session.status = 'success';
			session.message = `${source.name} connected.`;
			this.emit(session);
		} catch (error) {
			session.status = 'error';
			session.error = error instanceof Error ? error.message : String(error);
			session.message = 'Sign-in succeeded but the source could not be added.';
			this.emit(session);
			await this.rclone.deleteRemote(item.remote);
		}
	}

	private async fail(item: SessionState, message: string): Promise<void> {
		if (item.settled) return;
		item.settled = true;
		clearTimeout(item.timer);
		item.session.status = 'error';
		item.session.error = message;
		item.session.message = message;
		this.emit(item.session);
		this.kill(item);
		await this.rclone.deleteRemote(item.remote);
	}

	private kill(item: SessionState): void {
		try {
			if (process.platform === 'win32' && item.child.pid) {
				spawn('taskkill', ['/PID', String(item.child.pid), '/T', '/F'], {
					windowsHide: true,
					stdio: 'ignore'
				});
			} else {
				item.child.kill('SIGKILL');
			}
		} catch {
			/* already gone */
		}
	}

	async open(id: string, browserPath?: string): Promise<void> {
		const item = this.sessions.get(id);
		if (!item?.session.url) throw new Error('There is no authorization link to open yet.');
		const chosen = (browserPath ?? this.ctx.store.data.settings.oauthBrowser ?? '').trim();
		if (!chosen) {
			throw new Error('Choose a browser executable first. CloudDock never opens the Windows default browser.');
		}
		await openUrl(item.session.url, chosen);
	}

	/**
	 * Parse a pasted value without delivering it. The UI uses this to explain
	 * what was pasted before the user commits, which avoids the "nothing
	 * happened" confusion caused by partial redirect URLs.
	 */
	analyze(
		id: string,
		value: string
	): { valid: boolean; message: string; code?: string; state?: string; url?: string } {
		const item = this.sessions.get(id);
		const text = String(value ?? '').trim();
		if (!text) return { valid: false, message: 'Paste the complete redirect URL or the verification code.' };
		if (/^https?:\/\//i.test(text)) {
			let parsed: URL;
			try {
				parsed = new URL(text);
			} catch {
				return { valid: false, message: 'That is not a complete URL. Copy the whole address bar, including https://.' };
			}
			const error = parsed.searchParams.get('error');
			if (error) {
				return {
					valid: false,
					message: `The provider returned an error: ${error}${
						parsed.searchParams.get('error_description')
							? ` — ${parsed.searchParams.get('error_description')}`
							: ''
					}`,
					url: text
				};
			}
			const code = parsed.searchParams.get('code') ?? '';
			if (!code) {
				return {
					valid: false,
					message:
						'This URL has no authorization code. Open the sign-in link, approve access, then copy the final 127.0.0.1 address even if the page shows a connection error.',
					url: text
				};
			}
			const state = parsed.searchParams.get('state') ?? item?.state ?? '';
			if (item?.state && state && state !== item.state) {
				return {
					valid: false,
					message:
						'This code belongs to a different sign-in session. Start a fresh sign-in and use only the newest link.',
					code,
					state,
					url: text
				};
			}
			return {
				valid: true,
				message: 'Valid redirect URL. CloudDock found the authorization code and can finish the sign-in.',
				code,
				state,
				url: text
			};
		}
		// Provider-specific pasted forms: code#state, code=...&state=..., or a
		// bare code. A bare code is accepted when the live listener knows state.
		const hash = /^([^#&\s]+)#(.+)$/.exec(text);
		if (hash) {
			return { valid: true, message: 'Verification code and state detected.', code: hash[1], state: hash[2] };
		}
		const params = new URLSearchParams(text.includes('=') ? text : '');
		const code = params.get('code') ?? text;
		const state = params.get('state') ?? item?.state ?? '';
		if (/^https?:/i.test(code)) {
			return { valid: false, message: 'That URL is incomplete. Copy the full address bar.' };
		}
		if (code.length > 4096) return { valid: false, message: 'That value is too long to be an authorization code.' };
		return {
			valid: Boolean(code && code.length >= 4),
			message:
				code.length >= 4
					? 'Verification code detected. CloudDock will deliver it to the waiting listener.'
					: 'That looks too short to be a verification code.',
			code,
			state
		};
	}

	async manual(id: string, value: string): Promise<OAuthSession> {
		const item = this.sessions.get(id);
		if (!item) throw new Error('This sign-in session has expired.');
		const session = item.session;
		if (session.status === 'success') return session;
		if (session.status === 'cancelled') throw new Error('This sign-in was cancelled.');
		if (item.settled) throw new Error(session.error || 'This sign-in has already finished.');
		if (!item.port || !item.state) throw new Error('The authorization listener is not ready yet.');

		const text = String(value ?? '').trim();
		if (!text) throw new Error('Paste the full redirect URL or the verification code.');
		const analysis = this.analyze(id, text);
		if (!analysis.valid || !analysis.code) throw new Error(analysis.message);
		const code = analysis.code;
		const state = analysis.state || item.state;

		session.message = 'Sending the code to the authorization listener…';
		this.emit(session);
		const target = new URL(`http://127.0.0.1:${item.port}/auth`);
		target.searchParams.set('state', state);
		target.searchParams.set('code', code);
		try {
			const response = await fetch(target, { signal: AbortSignal.timeout(20_000) });
			if (!response.ok) {
				const body = stripHtml(await response.text()).slice(0, 400);
				throw new Error(body || `The authorization listener rejected the code (HTTP ${response.status}).`);
			}
			session.message = 'Code received. Finishing sign-in…';
			this.emit(session);
			return session;
		} catch (error) {
			const live = item.session.status as OAuthSession['status'];
			if (live === 'success') return session;
			// The listener may have completed the exchange and exited between the
			// request and its response. Trust the session state over the socket.
			if (live === 'error' || live === 'cancelled') {
				throw new Error(session.error || session.message || 'Sign-in failed.');
			}
			throw error instanceof Error ? error : new Error(String(error));
		}
	}

	async cancel(id: string): Promise<void> {
		const item = this.sessions.get(id);
		if (!item) return;
		if (item.session.status === 'success') return;
		item.settled = true;
		clearTimeout(item.timer);
		item.session.status = 'cancelled';
		item.session.message = 'Sign-in cancelled.';
		this.emit(item.session);
		this.kill(item);
		await this.rclone.deleteRemote(item.remote);
	}

	shutdown(): void {
		for (const item of this.sessions.values()) {
			if (item.session.status === 'waiting' || item.session.status === 'starting') {
				clearTimeout(item.timer);
				item.settled = true;
				this.kill(item);
			}
		}
	}
}
