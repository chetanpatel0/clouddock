import type { Ctx } from './context';
import type { Volume } from '../shared/types';
import { errMessage, runCommand, runPowerShell, sleep } from './util';

interface RawVolume {
	DeviceID?: string;
	VolumeName?: string | null;
	DriveType?: number;
	Size?: number | null;
	FreeSpace?: number | null;
	FileSystem?: string | null;
	ProviderName?: string | null;
}

function typeLabel(type: number): string {
	switch (type) {
		case 2:
			return 'Removable';
		case 3:
			return 'Local disk';
		case 4:
			return 'Network';
		case 5:
			return 'Optical';
		case 6:
			return 'RAM disk';
		default:
			return 'Drive';
	}
}

export class VolumeService {
	constructor(private ctx: Ctx) {}

	async list(): Promise<Volume[]> {
		const script =
			'Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,VolumeName,DriveType,Size,FreeSpace,FileSystem,ProviderName | ConvertTo-Json -Compress';
		let output = '';
		try {
			output = await runPowerShell(script, 20_000);
		} catch (error) {
			this.ctx.log('Could not enumerate volumes', error);
			return [];
		}
		if (!output) return [];
		let rows: RawVolume[] = [];
		try {
			const parsed = JSON.parse(output);
			rows = Array.isArray(parsed) ? parsed : [parsed];
		} catch {
			return [];
		}
		return rows
			.filter((row) => row.DeviceID)
			.map((row) => {
				const type = Number(row.DriveType ?? 0);
				return {
					letter: String(row.DeviceID),
					label: row.VolumeName || typeLabel(type),
					driveType: type,
					typeLabel: typeLabel(type),
					size: Number(row.Size ?? 0),
					free: Number(row.FreeSpace ?? 0),
					fileSystem: row.FileSystem ?? '',
					provider: row.ProviderName ?? undefined,
					removable: type === 2 || type === 5
				};
			})
			.sort((a, b) => a.letter.localeCompare(b.letter));
	}

	async eject(letter: string): Promise<void> {
		if (!/^[A-Za-z]:$/.test(letter)) throw new Error('Invalid drive letter.');
		const upper = letter.toUpperCase();
		const volumes = await this.list();
		const volume = volumes.find((v) => v.letter.toUpperCase() === upper);
		if (!volume) throw new Error(`Drive ${upper} was not found.`);
		if (volume.driveType === 3) {
			throw new Error('This is a fixed system disk. CloudDock will not eject it.');
		}

		if (volume.driveType === 4) {
			const result = await runCommand('net', ['use', upper, '/delete', '/y'], { timeoutMs: 20_000 });
			if (result.code !== 0) {
				throw new Error(errMessage(result.stderr.trim() || 'Could not disconnect the network drive.'));
			}
			return;
		}

		let ejected = false;
		try {
			const script = `$shell = New-Object -ComObject Shell.Application; $item = $shell.Namespace(17).ParseName('${upper}'); if ($item) { $item.InvokeVerb('Eject'); 'ok' } else { 'missing' }`;
			const output = await runPowerShell(script, 20_000);
			ejected = output.includes('ok');
		} catch (error) {
			this.ctx.log('Shell eject failed; trying mountvol', error);
		}
		if (!ejected) {
			const result = await runCommand('mountvol', [upper, '/P'], { timeoutMs: 20_000 });
			if (result.code !== 0) {
				throw new Error(result.stderr.trim() || 'The drive could not be ejected. Close any open files and retry.');
			}
		}
		for (let i = 0; i < 20; i += 1) {
			await sleep(400);
			const now = await this.list();
			if (!now.some((v) => v.letter.toUpperCase() === upper)) return;
		}
		throw new Error('Windows reported success, but the drive is still present. Close apps using it and try again.');
	}
}
