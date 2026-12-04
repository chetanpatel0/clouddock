import type { Source } from '@shared/types';

export type UploadChoice = 'auto' | 'plain' | 'vault' | 'here';

export function cleanRel(value: string): string {
	return value.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase();
}

export function vaultPathOf(source: Pick<Source, 'encryption'>): string {
	return cleanRel(source.encryption?.vaultPath || 'CloudDockVault');
}

export function isInVault(source: Pick<Source, 'encryption'>, value: string): boolean {
	const clean = cleanRel(value);
	const vault = vaultPathOf(source);
	return clean === vault || clean.startsWith(`${vault}/`);
}

export function encryptedFolderFor(
	source: Pick<Source, 'encryption'>,
	value: string
): string | null {
	const clean = cleanRel(value);
	let best: string | null = null;
	for (const folder of source.encryption?.folders ?? []) {
		const base = cleanRel(folder.path);
		if (!base) continue;
		if (clean === base || clean.startsWith(`${base}/`)) {
			if (!best || base.length > cleanRel(best).length) best = folder.path;
		}
	}
	return best;
}

/** True when the destination already encrypts everything written into it. */
export function isEncryptedDestination(source: Pick<Source, 'encryption'>, value: string): boolean {
	return isInVault(source, value) || Boolean(encryptedFolderFor(source, value));
}
