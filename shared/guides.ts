import type { BrowserGuide, BrowserGuideStep } from './browser';
import { providerFor } from './providers';
import type { ProviderDef } from './types';

/**
 * Sign-in pages used by browser-cookie providers. Terabox is served from the
 * 1024terabox.com domain used by the rclone backend.
 */
export const PROVIDER_LOGIN_URLS: Record<string, string> = {
	terabox: 'https://www.1024terabox.com/'
};

/** Cookie that rclone's terabox backend needs to list and transfer files. */
const PROVIDER_COOKIE_NAMES: Record<string, string> = {
	terabox: 'ndus'
};

const BUILTIN_OAUTH_STEPS: BrowserGuideStep[] = [
	{
		title: 'Sign in on this page',
		detail:
			'Use the account that owns the files. This window has its own private profile, separate from your everyday browser.'
	},
	{
		title: 'Approve CloudDock',
		detail:
			'Allow the permissions the provider lists. CloudDock only asks for the access rclone needs to list and transfer files.'
	},
	{
		title: 'Return to CloudDock',
		detail:
			'The local listener captures the token automatically. A “127.0.0.1 refused to connect” page is normal — the authorization already arrived.'
	},
	{
		title: 'If the page does not continue',
		detail:
			'Copy the complete final address from this window into the “Paste the redirect URL” field in Add Source, then click Deliver code.'
	},
	{
		title: 'Finish the location',
		detail:
			'Choose an optional starting folder in Add Source and finish. Repeat with a fresh link if the session times out.'
	}
];

const EXTERNAL_OAUTH_STEPS: BrowserGuideStep[] = [
	{
		title: 'Finish signing in',
		detail:
			'Use the account that owns the files in the browser window CloudDock just opened. Do not close that window until the provider says access was granted.'
	},
	{
		title: 'Approve CloudDock',
		detail:
			'Allow the permissions the provider lists. CloudDock only asks for the access rclone needs to list and transfer files.'
	},
	{
		title: 'The last page may look broken',
		detail:
			'The browser returns to 127.0.0.1 and may show “refused to connect”. That is expected — the local listener has the token.'
	},
	{
		title: 'Check CloudDock',
		detail:
			'Switch back to Add Source. The token is captured automatically and the location is added. If it stays on “Waiting”, paste the final address into the manual field.'
	},
	{
		title: 'Finish the location',
		detail:
			'Choose an optional starting folder and finish. Repeat with a fresh link if the session expired.'
	}
];

const BUILTIN_COOKIE_STEPS: BrowserGuideStep[] = [
	{
		title: 'Sign in on this page',
		detail:
			'Use the provider account that owns the files. The address bar already points at the provider sign-in page.'
	},
	{
		title: 'Finish every verification step',
		detail:
			'Complete any captcha, email or SMS check until the file list is visible. The session cookie is only created after the login fully completes.'
	},
	{
		title: 'Return to CloudDock',
		detail:
			'Leave this window open and switch back to Add Source. Click “Use browser cookies” to import the session into your local rclone config.'
	},
	{
		title: 'Paste it manually if the import misses',
		detail:
			'Open the cookie drawer in this toolbar, copy the session cookie, and paste it into the Cookie field in Add Source.'
	},
	{
		title: 'Reconnect when it expires',
		detail:
			'Signing out, changing networks or a long idle period can invalidate the cookie. Repeat this flow with a fresh value if listing stops.'
	}
];

const EXTERNAL_COOKIE_STEPS: BrowserGuideStep[] = [
	{
		title: 'Sign in in your browser',
		detail:
			'Use the provider account that owns the files in the browser window CloudDock just opened. Stay signed in until the file list loads.'
	},
	{
		title: 'Open the cookie list',
		detail:
			'Press F12, open Application → Cookies, and select the provider domain. Edge and Chrome show the same panel.'
	},
	{
		title: 'Copy the session cookie',
		detail:
			'Copy the value of the cookie named below. A full Cookie header copied from a Network request also works.'
	},
	{
		title: 'Paste it into CloudDock',
		detail:
			'Return to Add Source, paste it into the Cookie field, then click Connect. The value stays in CloudDock’s local rclone config.'
	},
	{
		title: 'Reconnect when it expires',
		detail:
			'Cookies expire. If listing stops working later, sign in again and replace the cookie with a fresh value.'
	}
];

/** Provider-specific warnings shown in the guide. */
const BUILTIN_NOTES: Record<string, string> = {
	drive: 'Google often rejects embedded browsers with “This browser or app may not be secure”. If that happens, go back and pick Chrome or Edge in the browser chooser — the token is captured the same way.',
	mega: 'MEGA sometimes blocks embedded browsers. If the page refuses to load, pick Chrome or Edge in the browser chooser and finish there.',
	dropbox: 'If Dropbox refuses the embedded window, pick Chrome or Edge in the browser chooser.'
};

/** Provider-specific external-browser hints. */
const EXTERNAL_NOTES: Record<string, string> = {
	drive: 'Google may warn that CloudDock is unverified. Choose “Advanced” → “Go to CloudDock (unsafe)” only if you started this sign-in yourself.',
	mega: 'MEGA may show an “E-blocked” warning for new networks. Complete the browser verification, then return to CloudDock.'
};

function stepsFor(def: ProviderDef, mode: 'builtin' | 'external', cookieName?: string): BrowserGuideStep[] {
	if (def.needsCookie || def.fields.some((field) => field.key === 'cookie')) {
		const steps = mode === 'builtin' ? BUILTIN_COOKIE_STEPS : EXTERNAL_COOKIE_STEPS;
		if (!cookieName) return steps;
		return steps.map((step) =>
			step.title === 'Copy the session cookie'
				? { ...step, detail: `Copy the value of the cookie named “${cookieName}”. A full Cookie header from a Network request also works.` }
				: step
		);
	}
	return mode === 'builtin' ? BUILTIN_OAUTH_STEPS : EXTERNAL_OAUTH_STEPS;
}

/**
 * Builds the live sign-in guide for one provider. Returns undefined for
 * providers that do not use a browser, so callers can safely skip the strip.
 */
export function buildBrowserGuide(input: {
	providerId?: string;
	providerName?: string;
	mode: 'builtin' | 'external';
	url?: string;
}): BrowserGuide | undefined {
	const def = providerFor(input.providerId);
	if (!def) return undefined;
	const cookie =
		Boolean(def.needsCookie) || def.fields.some((field) => field.key === 'cookie');
	if (def.auth !== 'oauth' && !cookie) return undefined;
	const cookieName = PROVIDER_COOKIE_NAMES[def.id];
	const builtin = input.mode === 'builtin';
	const providerName = def.name || input.providerName || 'this provider';
	const url =
		input.url ||
		PROVIDER_LOGIN_URLS[def.id] ||
		(cookie ? def.setupUrl : undefined);

	return {
		providerId: def.id,
		providerName,
		mode: input.mode,
		title: builtin ? `Sign in to ${providerName}` : `Finish signing in to ${providerName}`,
		summary: builtin
			? 'This private CloudDock window keeps the session separate from your everyday browser. Follow the steps below, then return to Add Source.'
			: 'The sign-in page opened in your installed browser. CloudDock keeps listening on this PC and catches the result automatically.',
		url,
		cookie,
		cookieName,
		steps: stepsFor(def, input.mode, cookieName),
		note: builtin ? BUILTIN_NOTES[def.id] : EXTERNAL_NOTES[def.id]
	};
}
