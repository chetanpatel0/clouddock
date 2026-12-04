import type { FileKind } from '@shared/types';
import { providerFor } from '@shared/providers';

export function formatBytes(value: number, decimals = 1): string {
	if (!Number.isFinite(value) || value <= 0) return '0 B';
	const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
	const index = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
	const result = value / 1024 ** index;
	return `${result.toFixed(index === 0 ? 0 : decimals)} ${units[index]}`;
}

export function formatNumber(value: number): string {
	return new Intl.NumberFormat().format(value || 0);
}

export function timeAgo(timestamp: number): string {
	if (!timestamp) return '—';
	const diff = Date.now() - timestamp;
	if (diff < 60_000) return 'just now';
	const minutes = Math.floor(diff / 60_000);
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	const days = Math.floor(hours / 24);
	if (days < 30) return `${days}d ago`;
	const months = Math.floor(days / 30);
	if (months < 12) return `${months}mo ago`;
	return `${Math.floor(months / 12)}y ago`;
}

export function formatDate(timestamp: number): string {
	if (!timestamp) return '—';
	return new Intl.DateTimeFormat(undefined, {
		year: 'numeric',
		month: 'short',
		day: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	}).format(new Date(timestamp));
}

export function formatEta(seconds: number): string {
	if (!seconds || !Number.isFinite(seconds)) return '';
	if (seconds < 60) return `${Math.round(seconds)}s`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m ${Math.round(seconds % 60)}s`;
	return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function kindLabel(kind: FileKind): string {
	const labels: Record<FileKind, string> = {
		image: 'Image',
		video: 'Video',
		audio: 'Audio',
		document: 'Document',
		archive: 'Archive',
		code: 'Code',
		other: 'File'
	};
	return labels[kind];
}

export function providerLabel(provider: string): string {
	const labels: Record<string, string> = {
		local: 'Local disk',
		gdrive: 'Google Drive',
		azblob: 'Azure Blob',
		gcs: 'Google Cloud Storage',
		custom: 'Custom rclone backend'
	};
	return labels[provider] ?? providerFor(provider)?.name ?? provider;
}

export function driveLetter(letter: string): string {
	return letter.replace(':', '');
}

export function pct(value: number, total: number): number {
	if (!total) return 0;
	return Math.max(0, Math.min(100, (value / total) * 100));
}
