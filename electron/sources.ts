import type { Ctx } from './context';
import type { Rclone } from './rclone';
import type { AddCloudInput, Source } from '../shared/types';
import { providerFor } from '../shared/providers';
import { shortId } from './util';

const COLORS = ['#2499ff', '#8b5cf6', '#22d3ee', '#f472b6', '#fb923c', '#34d399', '#eab308', '#f87171'];

/**
 * Creates the persisted record for a cloud source. The remote must already
 * exist in rclone. The caller decides when to verify connectivity, because
 * OAuth sources are only readable after the token has been stored.
 */
export function addCloudSource(
	ctx: Ctx,
	providerId: string,
	name: string,
	remote: string,
	remotePath = '',
	options: Pick<
		AddCloudInput,
		'autoIndex' | 'indexInterval' | 'watchChanges' | 'indexRules' | 'metadata'
	> = {}
): Source {
	const cleanPath = (remotePath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
	const root = cleanPath ? `${remote}:${cleanPath}` : `${remote}:`;
	const def = providerFor(providerId);
	const fallbackName = def?.name ? `CloudDock · ${def.name}` : 'CloudDock · Cloud source';
	const source: Source = {
		id: shortId('src_'),
		name: (name.trim() || fallbackName).slice(0, 80),
		kind: 'cloud',
		provider: providerId,
		root,
		remote,
		remotePath: cleanPath,
		color: def?.color || COLORS[ctx.store.data.sources.length % COLORS.length],
		createdAt: Date.now(),
		indexStatus: 'none',
		fileCount: 0,
		totalSize: 0,
		indexEnabled: options.autoIndex ?? ctx.store.data.settings.autoIndex,
		order: nextOrder(ctx),
		hidden: false,
		locked: false,
		pinned: false,
		indexInterval: options.indexInterval,
		watchChanges: options.watchChanges ?? false,
		indexRules: options.indexRules ?? { skipHidden: true },
		metadata: options.metadata && Object.keys(options.metadata).length ? { ...options.metadata } : undefined,
		health: 'unknown',
		origin: 'manual'
	};
	ctx.store.data.sources.push(source);
	ctx.store.save();
	return source;
}

export function nextOrder(ctx: Ctx): number {
	const values = ctx.store.data.sources.map((source) => Number(source.order) || 0);
	return values.length ? Math.max(...values) + 1 : 0;
}

/** Removes a just-added source and its rclone remote after a failed test. */
export async function discardCloudSource(
	ctx: Ctx,
	rclone: Rclone,
	source: Source
): Promise<void> {
	ctx.store.data.sources = ctx.store.data.sources.filter((item) => item.id !== source.id);
	ctx.store.save();
	if (source.remote) await rclone.deleteRemote(source.remote);
}

/** Verifies a newly connected remote before it is shown as usable. */
export async function verifyCloudSource(
	ctx: Ctx,
	rclone: Rclone,
	source: Source
): Promise<Source> {
	// Some providers (notably Google Drive) need a moment before the new token
	// can list the root. One short retry avoids discarding a valid connection.
	let test = await rclone.test(source.root);
	if (!test.ok) {
		await new Promise((resolve) => setTimeout(resolve, 1500));
		test = await rclone.test(source.root);
	}
	if (!test.ok) {
		await discardCloudSource(ctx, rclone, source);
		// MEGA answers repeated or suspicious logins with EBLOCKED (-16),
		// surfaced as "User blocked". Retrying immediately makes the block
		// longer, so explain the wait instead of echoing the raw engine text.
		if (/user blocked|eblocked|\(-16\)/i.test(test.message)) {
			throw new Error(
				`${providerFor(source.provider)?.name ?? 'This provider'} blocked the automated sign-in ("User blocked"). ` +
					'Wait about 10 minutes without retrying, sign in once at the provider website in the CloudDock browser to clear the check, then connect again. ' +
					`Original error: ${test.message}`
			);
		}
		throw new Error(`Connected, but the drive could not be read: ${test.message}`);
	}
	return source;
}
