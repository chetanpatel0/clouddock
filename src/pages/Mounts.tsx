import { useEffect, useMemo, useState } from 'react';
import {
	AlertTriangle,
	ArrowRight,
	CheckCircle2,
	Cloud,
	Download,
	ExternalLink,
	FolderOpen,
	HardDrive,
	Info,
	LogOut,
	Network,
	Pencil,
	Plus,
	RefreshCw,
	Server,
	Unplug,
	Usb
} from 'lucide-react';
import type { EngineStatus, Mount, MountInput, Volume } from '@shared/types';
import { useApp } from '../store';
import { api, errorMessage } from '../lib/api';
import { driveLetter, formatBytes, pct, providerLabel, timeAgo } from '../lib/format';
import { Badge, EmptyState, Modal, Spinner, Toggle } from '../components/ui';
import { SourceGlyph } from '../components/visuals';

type MountKind = 'cloud' | 'local' | 'network';

const LETTERS = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export function MountsPage() {
	const sources = useApp((state) => state.sources);
	const mounts = useApp((state) => state.mounts);
	const setMounts = useApp((state) => state.setMounts);
	const pushToast = useApp((state) => state.pushToast);
	const loadMounts = useApp((state) => state.loadMounts);
	const engine = useApp((state) => state.engine);
	const loadEngine = useApp((state) => state.loadEngine);
	const mountActivity = useApp((state) => state.mountActivity);

	const [volumes, setVolumes] = useState<Volume[]>([]);
	const [loadVolumes, setLoadVolumes] = useState(true);
	const [kind, setKind] = useState<MountKind>('cloud');
	const [sourceId, setSourceId] = useState('');
	const [letter, setLetter] = useState('');
	const [label, setLabel] = useState('');
	const [target, setTarget] = useState('');
	const [username, setUsername] = useState('');
	const [password, setPassword] = useState('');
	const [mounting, setMounting] = useState(false);
	const [busyId, setBusyId] = useState<string | null>(null);
	const [ejecting, setEjecting] = useState<string | null>(null);
	const [unmountingAll, setUnmountingAll] = useState(false);
	const [installing, setInstalling] = useState(false);
	const [renaming, setRenaming] = useState<Mount | null>(null);
	const [renameValue, setRenameValue] = useState('');
	const [renamingBusy, setRenamingBusy] = useState(false);

	const cloudSources = sources.filter((source) => source.kind === 'cloud');
	const localSources = sources.filter((source) => source.kind === 'local');
	const winfsp = engine?.winfsp.installed ?? false;

	useEffect(() => {
		void loadMounts();
		void loadEngine();
	}, []);

	useEffect(() => {
		const off = api.events.onMounts((next) => setMounts(next));
		return () => off();
	}, [setMounts]);

	useEffect(() => {
		void refreshVolumes();
	}, []);

	useEffect(() => {
		if (kind === 'cloud' && !sourceId && cloudSources[0]) setSourceId(cloudSources[0].id);
		if (kind === 'local' && !sourceId && localSources[0]) setSourceId(localSources[0].id);
	}, [kind, sources.length]);

	async function refreshVolumes() {
		setLoadVolumes(true);
		try {
			setVolumes(await api.mounts.volumes());
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setLoadVolumes(false);
		}
	}

	const mountLetters = useMemo(() => new Set(mounts.map((mount) => mount.letter)), [mounts]);
	const physicalLetters = useMemo(() => new Set(volumes.map((volume) => volume.letter)), [volumes]);
	const usedLetters = useMemo(() => new Set([...mountLetters, ...physicalLetters]), [mountLetters, physicalLetters]);
	const nextFree = LETTERS.find((item) => !usedLetters.has(`${item}:`)) ?? 'Z';

	const selectedSource =
		kind === 'cloud'
			? cloudSources.find((source) => source.id === sourceId)
			: kind === 'local'
				? localSources.find((source) => source.id === sourceId)
				: undefined;

	const targetSummary =
		kind === 'cloud'
			? selectedSource?.root ?? ''
			: kind === 'local'
				? selectedSource?.root ?? ''
				: target;

	const suggestedLabel = selectedSource
		? `${kind === 'cloud' ? providerLabel(selectedSource.provider) : 'Local folder'} · ${selectedSource.name}`
		: kind === 'network' && target.trim()
			? target.trim().split(/[\\/]/).filter(Boolean).pop() ?? ''
			: '';

	const submit = async () => {
		if (mounting) return;
		const input: MountInput =
			kind === 'network'
				? {
						type: 'netuse',
						letter: letter ? `${letter}:` : undefined,
						target: target.trim(),
						label: label.trim() || undefined,
						username: username.trim() || undefined,
						password: password || undefined
					}
				: {
						type: kind === 'cloud' ? 'rclone' : 'subst',
						sourceId,
						letter: letter ? `${letter}:` : undefined,
						label: label.trim() || undefined
					};
		if (kind !== 'network' && !sourceId) {
			pushToast('error', kind === 'cloud' ? 'Connect a cloud source first.' : 'Add a local source first.');
			return;
		}
		if (kind === 'network' && !target.trim()) {
			pushToast('error', 'Enter a share path such as \\\\server\\share.');
			return;
		}
		if (kind === 'cloud' && !winfsp) {
			pushToast('error', 'Install WinFsp once to mount cloud drives. The installer button is on this page.');
			return;
		}
		setMounting(true);
		try {
			const mount = await api.mounts.mount(input);
			pushToast('success', `${mount.letter} is mounted`);
			await loadMounts();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setMounting(false);
		}
	};

	const unmount = async (mount: Mount) => {
		setBusyId(mount.id);
		try {
			await api.mounts.unmount(mount.id);
			await loadMounts();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setBusyId(null);
		}
	};

	const unmountAll = async () => {
		if (unmountingAll || mounts.length === 0) return;
		setUnmountingAll(true);
		try {
			await api.mounts.unmountAll();
			await loadMounts();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setUnmountingAll(false);
		}
	};

	const startRename = (mount: Mount) => {
		setRenaming(mount);
		setRenameValue(mount.label || mount.sourceName);
	};

	const submitRename = async () => {
		if (!renaming) return;
		setRenamingBusy(true);
		try {
			await api.mounts.update(renaming.id, { label: renameValue });
			await loadMounts();
			pushToast('success', 'Drive renamed');
			setRenaming(null);
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setRenamingBusy(false);
		}
	};

	const eject = async (volume: Volume) => {
		setEjecting(volume.letter);
		try {
			await api.mounts.eject(volume.letter);
			pushToast('success', `${volume.letter} ejected`);
			await refreshVolumes();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setEjecting(null);
		}
	};

	const installWinFsp = async () => {
		setInstalling(true);
		try {
			await api.mounts.installWinFsp();
			pushToast('info', 'Finish the WinFsp installer, then press Refresh.');
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setInstalling(false);
		}
	};

	const refreshAll = async () => {
		await Promise.all([loadMounts(), loadEngine(), refreshVolumes()]);
	};

	return (
		<div className="page mounts-page" data-tour="page-mounts">
			<div className="page-heading">
				<div>
					<h2>Mounts</h2>
					<p>Present any source as a real Windows drive letter.</p>
				</div>
				<div className="heading-actions">
					<button className="btn ghost" onClick={refreshAll}>
						<RefreshCw size={15} /> Refresh
					</button>
				</div>
			</div>

			<div className="mount-status-grid">
				<div className={`engine-card ${winfsp ? 'ok' : 'warn'}`}>
					<div className="engine-icon">{winfsp ? <CheckCircle2 size={20} /> : <AlertTriangle size={20} />}</div>
					<div className="engine-copy">
						<strong>WinFsp {winfsp ? 'installed' : 'not installed'}</strong>
						<span>
							{winfsp
								? 'Cloud drives can mount as drive letters.'
								: 'One-time admin install. Local (subst) and network mounts work without it.'}
						</span>
					</div>
					{winfsp ? (
						<Badge tone="green">Ready</Badge>
					) : (
						<div className="settings-actions">
							<button
								className="btn ghost small"
								onClick={() => void api.app.openExternal('https://winfsp.dev/rel/')}
								title="Open the official WinFsp release page in your browser"
							>
								<ExternalLink size={13} /> Manual download
							</button>
							<button className="btn primary small" onClick={installWinFsp} disabled={installing}>
								{installing ? <Spinner size={14} /> : <Download size={14} />} Install WinFsp
							</button>
						</div>
					)}
				</div>
				<div className={`engine-card ${engine?.rclone.available ? 'ok' : 'warn'}`}>
					<div className="engine-icon">{engine?.rclone.available ? <CheckCircle2 size={20} /> : <Download size={20} />}</div>
					<div className="engine-copy">
						<strong>Cloud engine {engine?.rclone.available ? 'ready' : 'not installed'}</strong>
						<span className="mono small-text">
							{engine?.rclone.version ?? 'rclone-extra powers 75 providers and cloud mounts'}
						</span>
					</div>
					{engine?.rclone.available ? (
						<Badge tone="green">Ready</Badge>
					) : (
						<button className="btn ghost small" onClick={() => useApp.getState().setPage('settings')}>
							Set up
						</button>
					)}
				</div>
			</div>

			<div className="mount-layout">
				<section className="panel mount-form-panel">
					<div className="panel-head compact">
						<div>
							<h3>New mount</h3>
							<p>Cloud, local folder or network share.</p>
						</div>
					</div>

					<div className="mount-kind-tabs">
						<button className={`mount-kind ${kind === 'cloud' ? 'active' : ''}`} onClick={() => { setKind('cloud'); setSourceId(''); }}>
							<Cloud size={17} />
							<span>
								<strong>Cloud drive</strong>
								<small>rclone + WinFsp</small>
							</span>
						</button>
						<button className={`mount-kind ${kind === 'local' ? 'active' : ''}`} onClick={() => { setKind('local'); setSourceId(''); }}>
							<HardDrive size={17} />
							<span>
								<strong>Local folder</strong>
								<small>subst, no admin</small>
							</span>
						</button>
						<button className={`mount-kind ${kind === 'network' ? 'active' : ''}`} onClick={() => setKind('network')}>
							<Network size={17} />
							<span>
								<strong>Network share</strong>
								<small>SMB / WebDAV</small>
							</span>
						</button>
					</div>

					<div className="mount-form">
						{kind === 'network' ? (
							<>
								<label className="field">
									<span>Share path</span>
									<input
										value={target}
										onChange={(event) => setTarget(event.target.value)}
										placeholder="\\\\server\\share"
										spellCheck={false}
									/>
								</label>
								<div className="field-row">
									<label className="field">
										<span>Username (optional)</span>
										<input
											value={username}
											onChange={(event) => setUsername(event.target.value)}
											placeholder="DOMAIN\\user"
											autoComplete="off"
										/>
									</label>
									<label className="field">
										<span>Password (optional)</span>
										<input
											type="password"
											value={password}
											onChange={(event) => setPassword(event.target.value)}
											autoComplete="new-password"
										/>
									</label>
								</div>
							</>
						) : (
							<label className="field">
								<span>Source</span>
								<select
									className="select"
									value={sourceId}
									onChange={(event) => setSourceId(event.target.value)}
								>
									<option value="">
										{kind === 'cloud' ? 'Choose a cloud source…' : 'Choose a local source…'}
									</option>
									{(kind === 'cloud' ? cloudSources : localSources).map((source) => (
										<option key={source.id} value={source.id}>
											{source.name} · {source.root}
										</option>
									))}
								</select>
							</label>
						)}

						<label className="field">
							<span>Explorer drive name</span>
							<input
								value={label}
								onChange={(event) => setLabel(event.target.value)}
								placeholder={suggestedLabel || 'Google Drive · My Drive'}
								maxLength={32}
								spellCheck={false}
							/>
							<small>
								Shown as the volume name in Windows Explorer. Leave blank to use the real provider and
								source name.
							</small>
						</label>

						{kind === 'cloud' && cloudSources.length === 0 ? (
							<div className="inline-hint">
								<Info size={14} />
								<span>
									No cloud sources yet.{' '}
									<button className="link-btn" onClick={() => useApp.getState().setAddSourceOpen(true)}>
										Connect one
									</button>
								</span>
							</div>
						) : null}
						{kind === 'local' && localSources.length === 0 ? (
							<div className="inline-hint">
								<Info size={14} />
								<span>
									No local sources yet.{' '}
									<button className="link-btn" onClick={() => useApp.getState().setAddSourceOpen(true)}>
										Add a folder
									</button>
								</span>
							</div>
						) : null}

						<div className="field-row">
							<label className="field">
								<span>Drive letter</span>
								<select className="select" value={letter} onChange={(event) => setLetter(event.target.value)}>
									<option value="">Auto ({nextFree}:)</option>
									{LETTERS.filter((item) => !usedLetters.has(`${item}:`)).map((item) => (
										<option key={item} value={item}>
											{item}:
										</option>
									))}
								</select>
							</label>
							<label className="field">
								<span>Mount type</span>
								<input
									value={kind === 'cloud' ? 'rclone mount (read-write)' : kind === 'local' ? 'subst junction' : 'net use'}
									readOnly
									className="readonly"
								/>
							</label>
						</div>

						<div className="mount-preview">
							<div className="mount-preview-letter">{letter || nextFree}:</div>
							<ArrowRight size={15} />
							<div className="mount-preview-target">
								<strong>{kind === 'network' ? target || '\\\\server\\share' : targetSummary || 'Select a source'}</strong>
								<span>{kind === 'cloud' ? 'Streams on demand' : kind === 'local' ? 'Same files, new letter' : 'Network mapping'}</span>
							</div>
						</div>

						<button className="btn primary wide" onClick={submit} disabled={mounting}>
							{mounting ? <Spinner /> : <Plus size={16} />}
							{mounting ? 'Mounting…' : 'Mount drive'}
						</button>
						{kind === 'cloud' && !winfsp ? (
							<p className="form-note">
								Cloud mounts need WinFsp. Local folder mounts work right now without it.
							</p>
						) : null}
					</div>
				</section>

				<section className="panel mounts-panel">
					<div className="panel-head compact">
						<div>
							<h3>Active mounts</h3>
							<p>{mounts.length === 0 ? 'No drive letters in use.' : `${mounts.length} drive${mounts.length === 1 ? '' : 's'} mounted`}</p>
						</div>
						<div className="mounts-head-actions">
							{mounts.length > 0 ? (
								<button
									className="btn danger-soft small"
									onClick={() => void unmountAll()}
									disabled={unmountingAll}
									title="Unmount every drive immediately. Open Explorer copies stop; files already uploaded are untouched."
								>
									{unmountingAll ? <Spinner size={13} /> : <Unplug size={13} />}
									Unmount all
								</button>
							) : null}
							<Badge tone={mounts.length ? 'green' : 'default'}>{mounts.length} active</Badge>
						</div>
					</div>

					{mounts.length === 0 ? (
						<div className="mini-empty tall">
							<Unplug size={22} />
							<span>Mounts appear here with their drive letter and type.</span>
						</div>
					) : (
						<div className="mount-list">
							{mounts.map((mount) => {
								const source = sources.find((item) => item.id === mount.sourceId);
								const activity = mountActivity.find((item) => item.mountId === mount.id);
								return (
									<div key={mount.id} className="mount-row">
										<div className="mount-letter">{driveLetter(mount.letter)}</div>
										<div className="mount-info">
											<strong title={mount.label || mount.sourceName}>{mount.label || mount.sourceName}</strong>
											<span>
												{mount.sourceName}
												{' · '}
												{mount.type === 'rclone' ? 'Cloud · rclone' : mount.type === 'subst' ? 'Local · subst' : 'Network · net use'}
												{' · '}
												{mount.target}
											</span>
											{activity?.active ? (
												<span className="mount-live" title={activity.files.map((file) => file.name).join('\n')}>
													<Download size={10} />
													{activity.files.length > 0
														? `Copying ${activity.percent}%`
														: 'Finishing upload'}
													{activity.speed > 0 ? ` · ${formatBytes(activity.speed)}/s` : ''}
													{activity.eta > 0 ? ` · ${activity.eta}s left` : ''}
												</span>
											) : null}
										</div>
										{mount.type === 'rclone' && mount.quotaTotal ? (
											<div
												className="mount-quota"
												title={`${formatBytes(mount.quotaUsed ?? 0)} of ${formatBytes(mount.quotaTotal)} used`}
											>
												<div className="mount-quota-bar">
													<i style={{ width: `${pct(mount.quotaUsed ?? 0, mount.quotaTotal)}%` }} />
												</div>
												<span>
													{formatBytes(
														mount.quotaFree ?? Math.max(0, mount.quotaTotal - (mount.quotaUsed ?? 0))
													)}{' '}
													free of {formatBytes(mount.quotaTotal)}
												</span>
											</div>
										) : null}
										{mount.status === 'error' ? (
											<Badge tone="red">Error</Badge>
										) : (
											<Badge tone="green">Mounted</Badge>
										)}
										<span className="mount-age">{timeAgo(mount.createdAt)}</span>
										<div className="mount-actions">
											<button
												className="icon-btn tiny"
												title="Rename drive"
												onClick={() => startRename(mount)}
											>
												<Pencil size={14} />
											</button>
											<button
												className="icon-btn tiny"
												title="Open in Explorer"
												onClick={() =>
													void api.mounts.open(mount.letter).catch((error) => pushToast('error', errorMessage(error)))
												}
											>
												<ExternalLink size={14} />
											</button>
											<button
												className="btn ghost small"
												onClick={() => unmount(mount)}
												disabled={busyId === mount.id}
											>
												{busyId === mount.id ? <Spinner size={13} /> : <Unplug size={13} />}
												Unmount
											</button>
										</div>
										{source ? (
											<div className="mount-source-badge">
												<SourceGlyph source={source} size="sm" />
											</div>
										) : null}
									</div>
								);
							})}
						</div>
					)}
				</section>
			</div>

			<section className="panel volumes-panel">
				<div className="panel-head compact">
					<div>
						<h3>Physical volumes</h3>
						<p>Drives Windows reports right now. Removable media can be ejected safely.</p>
					</div>
					<button className="icon-btn" onClick={refreshVolumes} title="Refresh volumes">
						{loadVolumes ? <Spinner size={15} /> : <RefreshCw size={15} />}
					</button>
				</div>
				{loadVolumes && volumes.length === 0 ? (
					<div className="mini-empty tall">
						<Spinner size={18} />
						<span>Reading volumes…</span>
					</div>
				) : volumes.length === 0 ? (
					<div className="mini-empty tall">No volumes found.</div>
				) : (
					<div className="volume-grid">
						{volumes.map((volume) => (
							<div key={volume.letter} className={`volume-card ${volume.removable ? 'removable' : ''}`}>
								<div className="volume-head">
									<span className="volume-icon">
										{volume.driveType === 2 ? <Usb size={18} /> : volume.driveType === 4 ? <Network size={18} /> : <HardDrive size={18} />}
									</span>
									<div className="volume-title">
										<strong>{volume.letter}</strong>
										<span>{volume.label}</span>
									</div>
									<Badge tone={volume.removable ? 'amber' : 'default'}>{volume.typeLabel}</Badge>
								</div>
								{volume.size > 0 ? (
									<>
										<div className="volume-meter">
											<div style={{ width: `${pct(volume.size - volume.free, volume.size)}%` }} />
										</div>
										<div className="volume-stats">
											<span>{formatBytes(volume.free)} free</span>
											<span>{formatBytes(volume.size)} total</span>
										</div>
									</>
								) : (
									<div className="volume-stats">
										<span>{volume.fileSystem || 'Unknown filesystem'}</span>
										<span>{volume.provider ?? ''}</span>
									</div>
								)}
								<div className="volume-actions">
									<button className="btn ghost small" onClick={() => api.mounts.open(volume.letter)}>
										<FolderOpen size={13} /> Open
									</button>
									{volume.driveType !== 3 ? (
										<button
											className="btn danger-soft small"
											onClick={() => eject(volume)}
											disabled={ejecting === volume.letter}
										>
											{ejecting === volume.letter ? <Spinner size={13} /> : <LogOut size={13} />}
											{volume.driveType === 4 ? 'Disconnect' : 'Eject'}
										</button>
									) : null}
								</div>
							</div>
						))}
					</div>
				)}
			</section>

			<Modal
				open={Boolean(renaming)}
				onClose={() => setRenaming(null)}
				title="Rename drive"
				subtitle={renaming ? `${renaming.letter} · ${renaming.sourceName}` : undefined}
				width={460}
				footer={
					<>
						<button className="btn ghost" onClick={() => setRenaming(null)} disabled={renamingBusy}>
							Cancel
						</button>
						<button
							className="btn primary"
							onClick={() => void submitRename()}
							disabled={renamingBusy || !renameValue.trim()}
						>
							{renamingBusy ? <Spinner size={14} /> : <Pencil size={14} />} Save name
						</button>
					</>
				}
			>
				<div className="stack">
					<label className="field">
						<span>Explorer drive name</span>
						<input
							autoFocus
							value={renameValue}
							onChange={(event) => setRenameValue(event.target.value)}
							onKeyDown={(event) => event.key === 'Enter' && void submitRename()}
							maxLength={32}
							spellCheck={false}
						/>
						<small>
							{mounts.find((mount) => mount.id === renaming?.id)?.type === 'rclone'
								? 'Cloud drives remount on the same letter so Explorer shows the new name.'
								: 'Windows controls the volume label for this mount type; CloudDock will use this name.'}
						</small>
					</label>
					<p className="muted small">Up to 32 characters. Windows does not allow \ / : * ? " &lt; &gt; |.</p>
				</div>
			</Modal>

			<div className="mount-note">
				<Info size={15} />
				<div>
					<strong>Why WinFsp?</strong> Windows has no in-box user-mode filesystem. WinFsp is the standard
					driver rclone and other cloud tools use to show a cloud remote as a normal drive. It is a one-time
					install; local folder mounts (<code>subst</code>) never need it.
				</div>
			</div>
		</div>
	);
}
