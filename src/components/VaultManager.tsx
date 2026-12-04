import { useEffect, useState } from 'react';
import {
	Check,
	KeyRound,
	Lock,
	LockOpen,
	RefreshCw,
	ShieldCheck,
	Trash2
} from 'lucide-react';
import type { Source, VaultInfo } from '@shared/types';
import { useApp } from '../store';
import { api, errorMessage } from '../lib/api';
import { providerLabel, timeAgo } from '../lib/format';
import { Badge, ConfirmDialog, Modal, Spinner } from './ui';
import { SourceGlyph } from './visuals';

type Mode = 'create' | 'unlock' | 'change' | 'destroy';

export function VaultManager() {
	const sources = useApp((state) => state.sources);
	const loadSources = useApp((state) => state.loadSources);
	const pushToast = useApp((state) => state.pushToast);
	const settings = useApp((state) => state.settings);

	const [infos, setInfos] = useState<Record<string, VaultInfo>>({});
	const [loading, setLoading] = useState(false);
	const [mode, setMode] = useState<Mode | null>(null);
	const [target, setTarget] = useState<Source | null>(null);
	const [password, setPassword] = useState('');
	const [confirmPassword, setConfirmPassword] = useState('');
	const [oldPassword, setOldPassword] = useState('');
	const [vaultFolder, setVaultFolder] = useState('');
	const [busy, setBusy] = useState(false);

	const refresh = async () => {
		setLoading(true);
		try {
			const entries = await Promise.all(
				sources.map(async (source) => {
					try {
						return [source.id, await api.sources.vault(source.id)] as const;
					} catch {
						return null;
					}
				})
			);
			const next: Record<string, VaultInfo> = {};
			for (const entry of entries) {
				if (entry) next[entry[0]] = entry[1];
			}
			setInfos(next);
		} finally {
			setLoading(false);
		}
	};

	useEffect(() => {
		void refresh();
	}, [sources.length, sources.map((source) => `${source.id}:${Boolean(source.encryption?.enabled)}`).join('|')]);

	const openMode = (source: Source, next: Mode) => {
		setTarget(source);
		setMode(next);
		setPassword('');
		setConfirmPassword('');
		setOldPassword('');
		setVaultFolder(source.encryption?.vaultPath || settings?.encryptionVaultName || 'CloudDockVault');
	};

	const close = () => {
		if (busy) return;
		setMode(null);
		setTarget(null);
	};

	const submit = async () => {
		if (!target || !mode) return;
		setBusy(true);
		try {
			if (mode === 'create') {
				if (password.length < 8) throw new Error('Use at least 8 characters for the vault password.');
				if (password !== confirmPassword) throw new Error('The two passwords do not match.');
				await api.sources.createVault(target.id, password, vaultFolder.trim() || undefined);
				pushToast('success', `Encrypted vault created for ${target.name}. Save this password somewhere safe — it cannot be recovered.`);
			} else if (mode === 'unlock') {
				await api.sources.unlockVault(target.id, password);
				pushToast('success', 'Vault unlocked for this session.');
			} else if (mode === 'change') {
				if (password.length < 8) throw new Error('Use at least 8 characters for the new password.');
				if (password !== confirmPassword) throw new Error('The two new passwords do not match.');
				await api.sources.changeVaultPassword(target.id, oldPassword, password);
				pushToast('success', 'Vault password changed.');
			} else if (mode === 'destroy') {
				await api.sources.destroyVault(target.id);
				pushToast('success', 'Vault removed. The remote vault folder was deleted.');
			}
			setMode(null);
			setTarget(null);
			await loadSources();
			await refresh();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setBusy(false);
		}
	};

	const lock = async (source: Source) => {
		try {
			await api.sources.lockVault(source.id);
			pushToast('info', 'Vault locked.');
			await refresh();
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const vaultSources = sources.filter((source) => source.encryption?.enabled);
	const otherSources = sources.filter((source) => !source.encryption?.enabled);

	return (
		<section className="panel settings-card span-2">
			<div className="settings-head">
				<div className="settings-icon violet">
					<ShieldCheck size={18} />
				</div>
				<div>
					<h3>Encryption vaults</h3>
					<p>Optional per-location rclone crypt. Providers only ever see ciphertext.</p>
				</div>
				<Badge tone={vaultSources.length ? 'green' : 'default'}>
					{vaultSources.length} vault{vaultSources.length === 1 ? '' : 's'}
				</Badge>
				<button className="icon-btn" onClick={() => void refresh()} title="Refresh vault status">
					{loading ? <Spinner size={14} /> : <RefreshCw size={14} />}
				</button>
			</div>
			<div className="settings-body">
				<p className="form-note">
					A vault is a folder inside a location that stores rclone-encrypted names and content. Create one per
					location, then choose the vault, encrypt in the current folder, or keep files unencrypted when you
					upload. Passwords are never stored by CloudDock; rclone keeps an obscured copy in the local config, and
					only a salted verifier is kept in CloudDock's data.
				</p>

				{vaultSources.length === 0 ? (
					<div className="empty-inline">No encrypted vaults yet.</div>
				) : (
					<div className="vault-list">
						{vaultSources.map((source) => {
							const info = infos[source.id];
							const locked = info ? info.locked : true;
							return (
								<div key={source.id} className="vault-row">
									<SourceGlyph source={source} size="sm" />
									<div className="vault-main">
										<strong>{source.name}</strong>
										<span>
											{providerLabel(source.provider)} · {info?.path ?? source.encryption?.vaultPath ?? 'CloudDockVault'}
											{info ? ` · ${info.files} encrypted file${info.files === 1 ? '' : 's'}` : ''}
											{source.encryption?.lastUnlockedAt
												? ` · last unlocked ${timeAgo(source.encryption.lastUnlockedAt)}`
												: ''}
										</span>
									</div>
									<Badge tone={locked ? 'amber' : 'green'}>{locked ? 'Locked' : 'Unlocked'}</Badge>
									<div className="vault-actions">
										{locked ? (
											<button className="btn ghost small" onClick={() => openMode(source, 'unlock')}>
												<LockOpen size={13} /> Unlock
											</button>
										) : (
											<button className="btn ghost small" onClick={() => void lock(source)}>
												<Lock size={13} /> Lock
											</button>
										)}
										<button className="btn ghost small" onClick={() => openMode(source, 'change')}>
											<KeyRound size={13} /> Password
										</button>
										<button className="btn danger-soft small" onClick={() => openMode(source, 'destroy')}>
											<Trash2 size={13} /> Remove
										</button>
									</div>
								</div>
							);
						})}
					</div>
				)}

				{otherSources.length > 0 ? (
					<div className="vault-create-block">
						<div className="customize-label">Create a vault</div>
						<div className="vault-create-list">
							{otherSources.map((source) => (
								<button key={source.id} className="vault-create-row" onClick={() => openMode(source, 'create')}>
									<SourceGlyph source={source} size="sm" />
									<span>
										<strong>{source.name}</strong>
										<small>{providerLabel(source.provider)}</small>
									</span>
									<span className="vault-create-action">
										<ShieldCheck size={13} /> Set up
									</span>
								</button>
							))}
						</div>
					</div>
				) : null}
			</div>

			<Modal
				open={mode !== null}
				onClose={close}
				title={
					mode === 'create'
						? 'Create an encryption vault'
						: mode === 'unlock'
							? 'Unlock encrypted vault'
							: mode === 'change'
								? 'Change vault password'
								: 'Remove encryption vault'
				}
				subtitle={target ? `${target.name} · ${providerLabel(target.provider)}` : undefined}
				width={480}
				footer={
					<>
						<button className="btn ghost" onClick={close} disabled={busy}>
							Cancel
						</button>
						<button
							className={`btn ${mode === 'destroy' ? 'danger' : 'primary'}`}
							onClick={() => void submit()}
							disabled={
								busy ||
								!target ||
								(mode === 'create' && (!password || !confirmPassword)) ||
								(mode === 'unlock' && !password) ||
								(mode === 'change' && (!oldPassword || !password || !confirmPassword))
							}
						>
							{busy ? <Spinner /> : mode === 'destroy' ? <Trash2 size={14} /> : <Check size={14} />}
							{mode === 'create'
								? 'Create vault'
								: mode === 'unlock'
									? 'Unlock'
									: mode === 'change'
										? 'Change password'
										: 'Remove vault'}
						</button>
					</>
				}
			>
				<div className="stack">
					{mode === 'create' ? (
						<>
							<p className="muted small">
								Files uploaded into this vault are encrypted on this PC before reaching {target ? providerLabel(target.provider) : 'the provider'}. The password cannot be recovered if lost.
							</p>
							<label className="field">
								<span>Vault folder name</span>
								<input value={vaultFolder} onChange={(event) => setVaultFolder(event.target.value)} spellCheck={false} />
								<small>Created inside the location. Hidden from normal index scans.</small>
							</label>
							<label className="field">
								<span>Vault password</span>
								<input
									type="password"
									value={password}
									onChange={(event) => setPassword(event.target.value)}
									autoComplete="new-password"
								/>
								<small>At least 8 characters. Save it somewhere safe.</small>
							</label>
							<label className="field">
								<span>Confirm password</span>
								<input
									type="password"
									value={confirmPassword}
									onChange={(event) => setConfirmPassword(event.target.value)}
									autoComplete="new-password"
								/>
							</label>
						</>
					) : mode === 'unlock' ? (
						<label className="field">
							<span>Vault password</span>
							<input
								autoFocus
								type="password"
								value={password}
								onChange={(event) => setPassword(event.target.value)}
								onKeyDown={(event) => event.key === 'Enter' && password && void submit()}
							/>
							<small>Unlocked for this session only.</small>
						</label>
					) : mode === 'change' ? (
						<>
							<label className="field">
								<span>Current password</span>
								<input
									type="password"
									value={oldPassword}
									onChange={(event) => setOldPassword(event.target.value)}
								/>
							</label>
							<label className="field">
								<span>New password</span>
								<input
									type="password"
									value={password}
									onChange={(event) => setPassword(event.target.value)}
									autoComplete="new-password"
								/>
							</label>
							<label className="field">
								<span>Confirm new password</span>
								<input
									type="password"
									value={confirmPassword}
									onChange={(event) => setConfirmPassword(event.target.value)}
									autoComplete="new-password"
								/>
							</label>
						</>
					) : (
						<div className="danger-callout">
							<Trash2 size={16} />
							<div>
								<strong>This deletes the encrypted folder from {target?.name ?? 'the location'}.</strong>
								<span>
									Every encrypted file inside the vault is removed from the provider, and the local crypt key is
									deleted. This cannot be undone. Plain files elsewhere in the location are untouched.
								</span>
							</div>
						</div>
					)}
				</div>
			</Modal>
		</section>
	);
}
