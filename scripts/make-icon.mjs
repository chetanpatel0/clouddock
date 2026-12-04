#!/usr/bin/env node
/**
 * Builds the Windows app icon from the CloudDock logo.
 *
 * The source logo.png is 48x48, so this renders a 512px PNG and a multi-size
 * ICO (16-256px). Windows picks the crispest size for the taskbar, Explorer
 * and the installer. Uses only System.Drawing, no image dependencies.
 *
 * Usage: npm run icon
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = path.join(root, 'build');
fs.mkdirSync(buildDir, { recursive: true });

const logo = path.join(root, 'logo.png');
if (!fs.existsSync(logo)) {
	console.error(`logo.png not found at ${logo}`);
	process.exit(1);
}

const pngPath = path.join(buildDir, 'icon.png');
const icoPath = path.join(buildDir, 'icon.ico');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clouddock-icon-'));
const sizes = [16, 24, 32, 48, 64, 128, 256];

const ps = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function Render([int]$size, [string]$outFile) {
  $src = [System.Drawing.Image]::FromFile('__LOGO__')
  try {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    # A breathing-space margin keeps the folder readable at 16px.
    $pad = [Math]::Round($size * 0.035)
    $inner = $size - ($pad * 2)
    $g.DrawImage($src, $pad, $pad, $inner, $inner)

    $g.Dispose()
    $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
  } finally {
    $src.Dispose()
  }
}

Render 512 '__PNG__'
__RENDER_SMALL__
`;
const renderSmall = sizes
	.map(
		(size) =>
			`Render ${size} (Join-Path '__TEMP__' 'icon-${size}.png')`
	)
	.join('\n');
const script = ps
	.replace('__LOGO__', logo.replace(/'/g, "''"))
	.replace('__PNG__', pngPath.replace(/'/g, "''"))
	.replace('__RENDER_SMALL__', renderSmall.replace(/__TEMP__/g, tempDir.replace(/'/g, "''")));

const scriptPath = path.join(tempDir, 'icon.ps1');
fs.writeFileSync(scriptPath, script, 'utf8');

try {
	execFileSync(
		'powershell.exe',
		['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
		{ stdio: 'inherit' }
	);

	// Multi-image ICO. Each payload is a PNG, which Windows Vista and newer
	// read natively; entries are ordered small to large.
	const images = sizes.map((size) => ({
		size,
		data: fs.readFileSync(path.join(tempDir, `icon-${size}.png`))
	}));
	const header = Buffer.alloc(6 + images.length * 16);
	header.writeUInt16LE(0, 0);
	header.writeUInt16LE(1, 2);
	header.writeUInt16LE(images.length, 4);
	let offset = header.length;
	images.forEach((image, index) => {
		const entry = 6 + index * 16;
		header.writeUInt8(image.size >= 256 ? 0 : image.size, entry);
		header.writeUInt8(image.size >= 256 ? 0 : image.size, entry + 1);
		header.writeUInt8(0, entry + 2);
		header.writeUInt8(0, entry + 3);
		header.writeUInt16LE(1, entry + 4);
		header.writeUInt16LE(32, entry + 6);
		header.writeUInt32LE(image.data.length, entry + 8);
		header.writeUInt32LE(offset, entry + 12);
		offset += image.data.length;
	});
	fs.writeFileSync(icoPath, Buffer.concat([header, ...images.map((image) => image.data)]));
	console.log(`Icon written: ${pngPath}`);
	console.log(`Icon written: ${icoPath} (${sizes.join(', ')} px)`);
} finally {
	fs.rmSync(tempDir, { recursive: true, force: true });
}
