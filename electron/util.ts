import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function ensureDir(dir: string): void {
	fs.mkdirSync(dir, { recursive: true });
}

export function readJson<T>(file: string, fallback: T): T {
	try {
		if (!fs.existsSync(file)) return fallback;
		const raw = fs.readFileSync(file, 'utf8');
		if (!raw.trim()) return fallback;
		return JSON.parse(raw) as T;
	} catch {
		return fallback;
	}
}

export function writeJsonAtomic(file: string, value: unknown): void {
	ensureDir(path.dirname(file));
	const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(value, null, '\t'), 'utf8');
	fs.renameSync(tmp, file);
}

export function errMessage(error: unknown): string {
	if (error instanceof Error) return error.message;
	if (typeof error === 'string') return error;
	try {
		return JSON.stringify(error);
	} catch {
		return String(error);
	}
}

export function shortId(prefix = ''): string {
	return `${prefix}${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
}

export function normalizeRel(input: string): string {
	return input.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

export function extOf(name: string): string {
	const idx = name.lastIndexOf('.');
	if (idx <= 0) return '';
	return name.slice(idx + 1).toLowerCase();
}

export function isWithin(root: string, target: string): boolean {
	const rel = path.relative(path.resolve(root), path.resolve(target));
	return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Convert a simple glob-ish exclude pattern to a case-insensitive regex. */
export function excludeMatcher(patterns: string[]): (rel: string, name: string) => boolean {
	const compiled = patterns
		.map((p) => p.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''))
		.filter(Boolean)
		.map((p) => {
			const escaped = p
				.split('*')
				.map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
				.join('.*');
			return new RegExp(`(^|/)${escaped}($|/)`, 'i');
		});
	return (rel, name) => {
		const value = rel || name;
		return compiled.some((re) => re.test(value) || re.test(name));
	};
}

export interface CommandResult {
	code: number;
	stdout: string;
	stderr: string;
}

export function runCommand(
	command: string,
	args: string[],
	options: { timeoutMs?: number; maxOutput?: number; env?: NodeJS.ProcessEnv } = {}
): Promise<CommandResult> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			windowsHide: true,
			env: { ...process.env, ...options.env }
		});
		let stdout = '';
		let stderr = '';
		const cap = options.maxOutput ?? 8 * 1024 * 1024;
		let timer: NodeJS.Timeout | undefined;
		if (options.timeoutMs) {
			timer = setTimeout(() => {
				try {
					child.kill();
				} catch {
					/* ignore */
				}
				reject(new Error(`Command timed out after ${options.timeoutMs} ms`));
			}, options.timeoutMs);
		}
		child.stdout.on('data', (chunk: Buffer) => {
			if (stdout.length < cap) stdout += chunk.toString('utf8');
		});
		child.stderr.on('data', (chunk: Buffer) => {
			if (stderr.length < cap) stderr += chunk.toString('utf8');
		});
		child.on('error', (err) => {
			if (timer) clearTimeout(timer);
			reject(err);
		});
		child.on('close', (code) => {
			if (timer) clearTimeout(timer);
			resolve({ code: code ?? -1, stdout, stderr });
		});
	});
}

export async function runPowerShell(script: string, timeoutMs = 20000): Promise<string> {
	const result = await runCommand(
		'powershell.exe',
		['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
		{ timeoutMs, maxOutput: 4 * 1024 * 1024 }
	);
	if (result.code !== 0) {
		throw new Error(result.stderr.trim() || `PowerShell exited with ${result.code}`);
	}
	return result.stdout.trim();
}

export function bytesToNumber(value: number): number {
	return Number.isFinite(value) ? value : 0;
}

export function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export function fileExists(p: string): boolean {
	try {
		return fs.existsSync(p);
	} catch {
		return false;
	}
}

export function sanitizeName(name: string): string {
	return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+/g, ' ').trim();
}

export function csvEscape(value: string): string {
	return `"${value.replace(/"/g, '""')}"`;
}
