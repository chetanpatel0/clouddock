import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import type { Ctx } from './context';
import type { ShellIntegrationStatus } from '../shared/types';
import { runCommand, runPowerShell } from './util';

/**
 * Optional Windows shell integration.
 *
 * Nothing is registered until the user turns it on. When enabled, CloudDock
 * adds a Send To shortcut and per-user "Upload to CloudDock" verbs under
 * HKCU (never HKLM, no machine-wide changes). "Clear registry traces" in
 * Settings removes every key CloudDock created.
 */

const APP_KEY = 'CloudDock';
const APP_EXE = 'CloudDock.exe';

export class ShellIntegrationService {
	constructor(private ctx: Ctx) {}

	private executable(): string {
		const portable = (process.env.PORTABLE_EXECUTABLE_FILE ?? '').trim();
		if (portable) return portable;
		return process.execPath;
	}

	private launchArgs(): string {
		// In development process.execPath is electron.exe, so the app folder has
		// to come first. Packaged builds launch their own executable.
		return app.isPackaged ? '' : `"${app.getAppPath()}" `;
	}

	private sendToShortcut(): string {
		const appData = process.env.APPDATA ?? path.join(process.env.USERPROFILE ?? '', 'AppData', 'Roaming');
		return path.join(appData, 'Microsoft', 'Windows', 'SendTo', `${APP_KEY}.lnk`);
	}

	private keys(): string[] {
		return [
			`HKCU\\Software\\Classes\\*\\shell\\${APP_KEY}`,
			`HKCU\\Software\\Classes\\Directory\\shell\\${APP_KEY}`,
			`HKCU\\Software\\Classes\\Applications\\${APP_EXE}`
		];
	}

	async status(): Promise<ShellIntegrationStatus> {
		const shortcut = this.sendToShortcut();
		const sendTo = fs.existsSync(shortcut);
		const query = await runCommand('reg', ['query', this.keys()[0]], { timeoutMs: 5000 }).catch(() => null);
		const openWith = Boolean(query && query.code === 0);
		return {
			sendTo,
			openWith,
			sendToPath: sendTo ? shortcut : undefined,
			openWithKey: openWith ? this.keys()[0] : undefined
		};
	}

	async apply(patch: { sendTo?: boolean; openWith?: boolean }): Promise<ShellIntegrationStatus> {
		if (patch.sendTo !== undefined) {
			if (patch.sendTo) await this.addSendTo();
			else await this.removeSendTo();
		}
		if (patch.openWith !== undefined) {
			if (patch.openWith) await this.addOpenWith();
			else await this.removeOpenWith();
		}
		const status = await this.status();
		const settings = this.ctx.store.data.settings;
		settings.shellSendTo = status.sendTo;
		settings.shellOpenWith = status.openWith;
		this.ctx.store.save();
		return status;
	}

	private async addSendTo(): Promise<void> {
		const shortcut = this.sendToShortcut();
		await fsp.mkdir(path.dirname(shortcut), { recursive: true });
		const exe = this.executable();
		const script = [
			`$ws = New-Object -ComObject WScript.Shell;`,
			`$s = $ws.CreateShortcut('${shortcut.replace(/'/g, "''")}');`,
			`$s.TargetPath = '${exe.replace(/'/g, "''")}';`,
			`$s.Arguments = '${this.launchArgs().trim().replace(/'/g, "''")} --clouddock-upload';`,
			`$s.WorkingDirectory = '${path.dirname(exe).replace(/'/g, "''")}';`,
			`$s.IconLocation = '${exe.replace(/'/g, "''")},0';`,
			`$s.Description = 'Upload files or folders to CloudDock';`,
			`$s.Save()`
		].join(' ');
		try {
			await runPowerShell(script, 30_000);
		} catch (error) {
			throw new Error(
				error instanceof Error ? error.message : 'Could not create the Send To shortcut.'
			);
		}
	}

	private async removeSendTo(): Promise<void> {
		const shortcut = this.sendToShortcut();
		await fsp.rm(shortcut, { force: true }).catch(() => undefined);
	}

	private async addOpenWith(): Promise<void> {
		const exe = this.executable();
		const icon = `${exe},0`;
		const upload = `"${exe}" ${this.launchArgs()}--clouddock-upload "%1"`;
		const open = `"${exe}" ${this.launchArgs()}--clouddock-open "%1"`;
		const verbs: [string, string, string][] = [
			[`HKCU\\Software\\Classes\\*\\shell\\${APP_KEY}`, 'Upload to CloudDock', upload],
			[`HKCU\\Software\\Classes\\Directory\\shell\\${APP_KEY}`, 'Upload folder to CloudDock', upload],
			[`HKCU\\Software\\Classes\\Drives\\shell\\${APP_KEY}`, 'Upload drive to CloudDock', upload],
			[`HKCU\\Software\\Classes\\Applications\\${APP_EXE}\\shell\\open`, 'Open with CloudDock', open]
		];
		for (const [key, label, command] of verbs) {
			await this.reg(['add', key, '/ve', '/d', label, '/f']);
			await this.reg(['add', key, '/v', 'Icon', '/d', icon, '/f']);
			await this.reg(['add', `${key}\\command`, '/ve', '/d', command, '/f']);
		}
		await this.reg([
			'add',
			`HKCU\\Software\\Classes\\Applications\\${APP_EXE}`,
			'/v',
			'FriendlyAppName',
			'/d',
			'CloudDock',
			'/f'
		]);
		await this.reg([
			'add',
			`HKCU\\Software\\Classes\\Applications\\${APP_EXE}\\SupportedTypes`,
			'/v',
			'*',
			'/t',
			'REG_SZ',
			'/d',
			'',
			'/f'
		]);
		await this.reg(['add', `HKCU\\Software\\Classes\\Applications\\${APP_EXE}\\DefaultIcon`, '/ve', '/d', icon, '/f']);
	}

	private async removeOpenWith(): Promise<void> {
		for (const key of this.keys()) {
			await this.reg(['delete', key, '/f'], true);
		}
		await this.reg(['delete', `HKCU\\Software\\Classes\\Drives\\shell\\${APP_KEY}`, '/f'], true);
	}

	private async reg(args: string[], tolerateMissing = false): Promise<void> {
		const result = await runCommand('reg', args, { timeoutMs: 15_000 }).catch(() => null);
		if (!result) return;
		if (result.code !== 0 && !tolerateMissing) {
			throw new Error(result.stderr.trim() || result.stdout.trim() || 'Windows registry update failed.');
		}
	}

	/** Remove every shell entry CloudDock has ever created. */
	async removeAll(): Promise<void> {
		await this.removeSendTo();
		await this.removeOpenWith();
		const settings = this.ctx.store.data.settings;
		settings.shellSendTo = false;
		settings.shellOpenWith = false;
		this.ctx.store.save();
	}
}
