#!/usr/bin/env node
/**
 * Downloads the rclone-extra Windows x64 build and places it in
 * resources/bin/rclone.exe so it ships inside both the installer and the
 * portable app.
 *
 * rclone-extra is an unofficial rclone fork that adds Alist, AllDebrid,
 * Teldrive, Terabox and a few other backends. It is a superset of upstream
 * rclone 1.76.0, so every built-in provider keeps working.
 *
 * Usage: npm run rclone
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'resources', 'bin');
const dest = path.join(outDir, 'rclone.exe');
const release = 'v1.76.0-extra';
const url = `https://github.com/gulp79/rclone-extra/releases/download/${release}/rclone-windows-amd64.zip`;

if (process.platform !== 'win32') {
	console.error('This script downloads the Windows build of rclone.');
	process.exit(1);
}

if (fs.existsSync(dest)) {
	try {
		const version = execFileSync(dest, ['version'], { encoding: 'utf8' }).split(/\r?\n/)[0];
		if (version.includes('extra')) {
			console.log(`rclone-extra already present: ${version}`);
			process.exit(0);
		}
		console.log(`Replacing ${version} with rclone-extra ${release}.`);
	} catch {
		console.log('Existing rclone.exe is not runnable; replacing it.');
	}
}

const temp = await fsp.mkdtemp(path.join(os.tmpdir(), 'clouddock-rclone-'));
const zip = path.join(temp, 'rclone.zip');
const extract = path.join(temp, 'extract');

try {
	console.log(`Downloading ${url}`);
	const response = await fetch(url, { redirect: 'follow' });
	if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
	const bytes = new Uint8Array(await response.arrayBuffer());
	await fsp.writeFile(zip, bytes);
	console.log(`Downloaded ${(bytes.length / 1024 / 1024).toFixed(1)} MB`);

	await fsp.mkdir(extract, { recursive: true });
	execFileSync(
		'powershell.exe',
		[
			'-NoProfile',
			'-NonInteractive',
			'-ExecutionPolicy',
			'Bypass',
			'-Command',
			`Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${extract.replace(/'/g, "''")}' -Force`
		],
		{ stdio: 'inherit' }
	);

	const entries = await fsp.readdir(extract, { withFileTypes: true });
	let source = null;
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const candidate = path.join(extract, entry.name, 'rclone.exe');
		if (fs.existsSync(candidate)) {
			source = candidate;
			break;
		}
	}
	if (!source) {
		const direct = path.join(extract, 'rclone.exe');
		if (fs.existsSync(direct)) source = direct;
	}
	if (!source) throw new Error('The archive did not contain rclone.exe');

	await fsp.mkdir(outDir, { recursive: true });
	await fsp.copyFile(source, dest);
	const version = execFileSync(dest, ['version'], { encoding: 'utf8' }).split(/\r?\n/)[0];
	console.log(`Installed ${version}`);
	console.log(`  ${dest}`);
} finally {
	await fsp.rm(temp, { recursive: true, force: true }).catch(() => undefined);
}
