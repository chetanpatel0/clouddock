import type { NexusApi } from '@shared/types';

declare global {
	interface Window {
		nexus: NexusApi;
		__nexusNavigate?: (page: string) => void;
	}
}

export const api = window.nexus;

export function errorMessage(error: unknown): string {
	const raw = error instanceof Error ? error.message : String(error ?? 'Something went wrong');
	return raw
		.replace(/^Error invoking remote method '[^']+':\s*/i, '')
		.replace(/^Error:\s*/i, '')
		.trim();
}
