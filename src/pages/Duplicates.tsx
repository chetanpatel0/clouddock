import { useEffect, useMemo, useState } from 'react';
import {
	CheckCircle2,
	Copy,
	FileWarning,
	FolderOpen,
	RefreshCw,
	Search,
	ShieldCheck,
	Trash2,
	X
} from 'lucide-react';
import type { DuplicateGroup, FileRef } from '@shared/types';
import { useApp } from '../store';
import { api, errorMessage } from '../lib/api';
import { formatBytes, formatNumber, timeAgo } from '../lib/format';
import { ConfirmDialog, EmptyState, ProgressBar, Spinner } from '../components/ui';
import { FileGlyph } from '../components/visuals';

export function DuplicatesPage() {
	const sources = useApp((state) => state.sources);
	const duplicateProgress = useApp((state) => state.duplicateProgress);
	const setDuplicateProgress = useApp((state) => state.setDuplicateProgress);
	const duplicateResult = useApp((state) => state.duplicateResult);
	const setDuplicateResult = useApp((state) => state.setDuplicateResult);
	const pushToast = useApp((state) => state.pushToast);
	const loadStats = useApp((state) => state.loadStats);
	const loadSources = useApp((state) => state.loadSources);
	const setPreview = useApp((state) => state.setPreview);

	const [scanning, setScanning] = useState(false);
	const [scope, setScope] = useState('');
	const [keep, setKeep] = useState<'newest' | 'oldest'>('newest');
	const [selected, setSelected] = useState<Set<string>>(new Set());
	const [confirming, setConfirming] = useState(false);
	const [deleting, setDeleting] = useState(false);

	const localSources = sources.filter((source) => source.kind === 'local' && source.indexStatus !== 'none');

	useEffect(() => {
		const off = api.events.onDuplicateProgress((progress) => setDuplicateProgress(progress));
		return () => off();
	}, [setDuplicateProgress]);

	const groups: DuplicateGroup[] = duplicateResult?.groups ?? [];
	const selectedFiles: FileRef[] = useMemo(() => {
		const refs: FileRef[] = [];
		for (const group of groups) {
			for (const file of group.files) {
				if (selected.has(`${file.sourceId}:${file.path}`)) {
					refs.push({ sourceId: file.sourceId, path: file.path });
				}
			}
		}
		return refs;
	}, [groups, selected]);

	const selectedBytes = useMemo(() => {
		let total = 0;
		for (const group of groups) {
			for (const file of group.files) {
				if (selected.has(`${file.sourceId}:${file.path}`)) total += file.size;
			}
		}
		return total;
	}, [groups, selected]);

	const scan = async () => {
		setScanning(true);
		setSelected(new Set());
		try {
			const result = await api.duplicates.scan(scope || undefined);
			setDuplicateResult(result);
			if (result.cancelled) pushToast('info', 'Duplicate scan cancelled');
			else if (result.groups.length === 0) pushToast('success', 'No duplicates found');
			else
				pushToast(
					'success',
					`${result.groups.length} duplicate groups · ${formatBytes(result.reclaimable)} reclaimable`
				);
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setScanning(false);
			setDuplicateProgress(null);
		}
	};

	const cancel = async () => {
		try {
			await api.duplicates.cancel();
			pushToast('info', 'Cancelling scan…');
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const autoSelect = (mode: 'newest' | 'oldest') => {
		const next = new Set<string>();
		for (const group of groups) {
			const sorted = [...group.files].sort((a, b) => b.modified - a.modified);
			const keepFile = mode === 'newest' ? sorted[0] : sorted[sorted.length - 1];
			for (const file of group.files) {
				const key = `${file.sourceId}:${file.path}`;
				if (key !== `${keepFile.sourceId}:${keepFile.path}`) next.add(key);
			}
		}
		setSelected(next);
		setKeep(mode);
	};

	const doDelete = async () => {
		setDeleting(true);
		try {
			const result = await api.duplicates.delete(selectedFiles);
			if (result.errors.length) {
				pushToast('error', `${result.deleted} deleted, ${result.errors.length} failed`);
			} else {
				pushToast('success', `${result.deleted} duplicate${result.deleted === 1 ? '' : 's'} removed`);
			}
			const removedKeys = new Set(selectedFiles.map((file) => `${file.sourceId}:${file.path}`));
			if (duplicateResult) {
				const nextGroups = duplicateResult.groups
					.map((group) => ({
						...group,
						files: group.files.filter((file) => !removedKeys.has(`${file.sourceId}:${file.path}`))
					}))
					.filter((group) => group.files.length > 1);
				setDuplicateResult({
					...duplicateResult,
					groups: nextGroups,
					reclaimable: nextGroups.reduce((sum, group) => sum + group.size * (group.files.length - 1), 0)
				});
			}
			setSelected(new Set());
			setConfirming(false);
			void loadStats();
			void loadSources();
		} catch (error) {
			pushToast('error', errorMessage(error));
		} finally {
			setDeleting(false);
		}
	};

	const toggleFile = (key: string) => {
		setSelected((current) => {
			const next = new Set(current);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});
	};

	const progressPercent = duplicateProgress
		? duplicateProgress.total > 0
			? Math.round((duplicateProgress.scanned / duplicateProgress.total) * 100)
			: 0
		: 0;

	return (
		<div className="page duplicates-page" data-tour="page-duplicates">
			<div className="page-heading">
				<div>
					<h2>Duplicates</h2>
					<p>Byte-identical copies verified with full SHA-256 — never a size-only match.</p>
				</div>
				<div className="heading-actions">
					<select className="select" value={scope} onChange={(event) => setScope(event.target.value)}>
						<option value="">All local sources</option>
						{localSources.map((source) => (
							<option key={source.id} value={source.id}>
								{source.name}
							</option>
						))}
					</select>
					{scanning ? (
						<button className="btn danger-soft" onClick={cancel}>
							<X size={15} /> Cancel scan
						</button>
					) : (
						<button className="btn primary" onClick={scan} disabled={localSources.length === 0}>
							<RefreshCw size={15} /> Scan for duplicates
						</button>
					)}
				</div>
			</div>

			<div className="dup-pipeline">
				<div className="pipeline-step">
					<span className="step-num">1</span>
					<div>
						<strong>Group by size</strong>
						<span>Only same-size files can be identical.</span>
					</div>
				</div>
				<div className="pipeline-arrow">→</div>
				<div className="pipeline-step">
					<span className="step-num">2</span>
					<div>
						<strong>Sample 64 KB</strong>
						<span>Head and tail hash removes look-alikes.</span>
					</div>
				</div>
				<div className="pipeline-arrow">→</div>
				<div className="pipeline-step">
					<span className="step-num">3</span>
					<div>
						<strong>Full SHA-256</strong>
						<span>Only confirmed copies are offered for deletion.</span>
					</div>
				</div>
			</div>

			{scanning && duplicateProgress ? (
				<div className="panel scan-panel">
					<div className="scan-head">
						<div>
							<strong>
								{duplicateProgress.phase === 'grouping'
									? 'Grouping by size'
									: duplicateProgress.phase === 'sampling'
										? 'Sampling file fingerprints'
										: duplicateProgress.phase === 'verifying'
											? 'Verifying full hashes'
											: 'Finishing'}
							</strong>
							<span className="muted">{duplicateProgress.current}</span>
						</div>
						<span className="scan-count">
							{formatNumber(duplicateProgress.scanned)} / {formatNumber(duplicateProgress.total)}
						</span>
					</div>
					<ProgressBar value={progressPercent} indeterminate={duplicateProgress.total === 0} />
				</div>
			) : null}

			{!duplicateResult && !scanning ? (
				<EmptyState
					icon={<Copy size={30} />}
					title="Find copies wasting space"
					description={
						localSources.length === 0
							? 'Index at least one local source first. Cloud sources are browsed live and are not part of the duplicate scan.'
							: 'Scans every indexed local file. Confirmed matches can be sent to the Recycle Bin in bulk.'
					}
					action={
						localSources.length > 0 ? (
							<button className="btn primary" onClick={scan}>
								<Copy size={16} /> Start a scan
							</button>
						) : (
							<button className="btn ghost" onClick={() => useApp.getState().setAddSourceOpen(true)}>
								<FolderOpen size={16} /> Add a source
							</button>
						)
					}
				/>
			) : groups.length === 0 && duplicateResult ? (
				<div className="dup-clean">
					<div className="dup-clean-icon">
						<CheckCircle2 size={32} />
					</div>
					<h3>No duplicates found</h3>
					<p>
						Scanned {formatNumber(duplicateResult.scanned)} files in{' '}
						{(duplicateResult.durationMs / 1000).toFixed(1)}s. Every file is unique.
					</p>
					<button className="btn ghost" onClick={scan}>
						<RefreshCw size={15} /> Scan again
					</button>
				</div>
			) : (
				<>
					<div className="dup-summary">
						<div className="dup-stat">
							<span className="dup-stat-icon violet">
								<Copy size={18} />
							</span>
							<div>
								<strong>{formatNumber(groups.length)}</strong>
								<span>duplicate groups</span>
							</div>
						</div>
						<div className="dup-stat">
							<span className="dup-stat-icon cyan">
								<ShieldCheck size={18} />
							</span>
							<div>
								<strong>{formatBytes(duplicateResult?.reclaimable ?? 0)}</strong>
								<span>reclaimable</span>
							</div>
						</div>
						<div className="dup-stat">
							<span className="dup-stat-icon green">
								<FileWarning size={18} />
							</span>
							<div>
								<strong>{formatNumber(groups.reduce((sum, group) => sum + group.files.length, 0))}</strong>
								<span>files involved</span>
							</div>
						</div>
						<div className="dup-select">
							<span className="muted">Keep</span>
							<div className="segmented">
								<button className={keep === 'newest' ? 'active' : ''} onClick={() => autoSelect('newest')}>
									Newest
								</button>
								<button className={keep === 'oldest' ? 'active' : ''} onClick={() => autoSelect('oldest')}>
									Oldest
								</button>
							</div>
						</div>
					</div>

					{selected.size > 0 ? (
						<div className="selection-bar sticky">
							<span>
								{selected.size} selected · {formatBytes(selectedBytes)}
							</span>
							<button className="btn ghost small" onClick={() => setSelected(new Set())}>
								Clear
							</button>
							<div className="selection-spacer" />
							<button className="btn danger-soft small" onClick={() => setConfirming(true)}>
								<Trash2 size={14} /> Delete selected
							</button>
						</div>
					) : null}

					<div className="dup-groups">
						{groups.map((group) => {
							const sorted = [...group.files].sort((a, b) => b.modified - a.modified);
							return (
								<section key={group.id} className="dup-group">
									<div className="dup-group-head">
										<div className="dup-group-title">
											<FileGlyph ext={group.files[0].name.split('.').pop() ?? ''} size={17} />
											<strong>{group.files[0].name}</strong>
											<span className="badge">
												{group.files.length} copies · {formatBytes(group.size)} each
											</span>
										</div>
										<span className="mono hash-chip" title={group.hash}>
											SHA-256 {group.hash.slice(0, 12)}…
										</span>
									</div>
									<div className="dup-files">
										{sorted.map((file, index) => {
											const key = `${file.sourceId}:${file.path}`;
											const checked = selected.has(key);
											return (
												<div key={key} className={`dup-file ${checked ? 'checked' : ''}`}>
													<input
														type="checkbox"
														checked={checked}
														onChange={() => toggleFile(key)}
														aria-label={`Select ${file.name}`}
													/>
													<div className="dup-file-main">
														<strong>
															{file.name}
															{index === 0 ? <span className="keep-pill">newest</span> : null}
														</strong>
														<span className="dup-path" title={file.path}>
															{file.sourceName} / {file.path}
														</span>
													</div>
													<span className="dup-date">{timeAgo(file.modified)}</span>
													<button
														className="icon-btn tiny"
														title="Preview"
														onClick={() => setPreview({ sourceId: file.sourceId, path: file.path, name: file.name })}
													>
														<Search size={14} />
													</button>
													<button
														className="icon-btn tiny"
														title="Show in Explorer"
														onClick={() =>
															void api.files
																.reveal(file.sourceId, file.path)
																.catch((error) => pushToast('error', errorMessage(error)))
														}
													>
														<FolderOpen size={14} />
													</button>
												</div>
											);
										})}
									</div>
								</section>
							);
						})}
					</div>
				</>
			)}

			<ConfirmDialog
				open={confirming}
				title="Delete selected duplicates?"
				message={`${selected.size} file${selected.size === 1 ? '' : 's'} (${formatBytes(selectedBytes)}) will be sent to the Recycle Bin. Each match was confirmed with a full SHA-256 hash. At least one copy of every group is left untouched.`}
				confirmLabel={deleting ? 'Deleting…' : 'Delete duplicates'}
				danger
				busy={deleting}
				onConfirm={doDelete}
				onCancel={() => setConfirming(false)}
			/>
		</div>
	);
}

