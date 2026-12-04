#!/usr/bin/env node
/**
 * Writes release/SHA256SUMS.txt for the three public release assets.
 *
 * Usage: npm run checksums
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(await fsp.readFile(path.join(root, 'package.json'), 'utf8'));
const releaseDir = path.join(root, 'release');
const files = [
	`CloudDock-${pkg.version}-x64.zip`,
	`CloudDock-${pkg.version}-portable.exe`,
	`CloudDock-Setup-${pkg.version}.exe`
];

const lines = [];
for (const name of files) {
	const file = path.join(releaseDir, name);
	if (!fs.existsSync(file)) {
		console.error(`Missing release asset: ${file}`);
		console.error('Run "npm run dist:all" first.');
		process.exit(1);
	}
	const hash = createHash('sha256');
	await new Promise((resolve, reject) => {
		fs.createReadStream(file)
			.on('data', (chunk) => hash.update(chunk))
			.on('error', reject)
			.on('end', resolve);
	});
	lines.push(`${hash.digest('hex')}  ${name}`);
}

const out = path.join(releaseDir, 'SHA256SUMS.txt');
await fsp.writeFile(out, `${lines.join('\n')}\n`, 'utf8');
console.log(`Wrote ${path.relative(root, out)}:`);
for (const line of lines) console.log(`  ${line}`);
