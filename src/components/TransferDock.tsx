import { useEffect, useMemo, useRef, useState } from 'react';
import {
	ArrowDownToLine,
	ArrowUpDown,
	ArrowUpFromLine,
	Copy,
	GripVertical,
	HardDriveDownload,
	Minimize2,
	Pause,
	Play,
	RotateCcw,
	X
} from 'lucide-react';
import type { MountActivity, TransferJob } from '@shared/types';
import { useApp } from '../store';
import { api, errorMessage } from '../lib/api';
import { formatBytes, formatEta } from '../lib/format';
import { ProgressBar } from './ui';

const ACTIVE = new Set<TransferJob['status']>(['running', 'queued', 'paused']);
/** Hover this long before the extra file and cloud-path details appear. */
const DETAIL_HOVER_DELAY_MS = 1400;
const DETAIL_ITEM_LIMIT = 6;

function directionIcon(job: TransferJob) {
	if (job.direction === 'download') return <ArrowDownToLine size={13} />;
	if (job.direction === 'copy' || job.direction === 'move') return <Copy size={13} />;
	return <ArrowUpFromLine size={13} />;
}

function directionLabel(job: TransferJob): string {
	if (job.direction === 'download') return 'Download';
	if (job.direction === 'copy') return 'Copy';
	if (job.direction === 'move') return 'Move';
	return 'Upload';
}

function statusLabel(job: TransferJob): string {
	if (job.status === 'done') return 'Done';
	if (job.status === 'error') return 'Failed';
	if (job.status === 'paused') return 'Paused';
	if (job.status === 'cancelled') return 'Cancelled';
	if (job.status === 'queued') return 'Queued';
	return `${job.percent}%`;
}

/** Best-known source and destination for a job, including the cloud path. */
function transferRoute(job: TransferJob): { from: string; to: string } {
	const remote = job.meta?.remotePath || job.remotePath || '';
	const local =
		job.meta?.localPath || job.localPath || job.meta?.localSource || '';
	if (job.direction === 'download') {
		return { from: remote || job.sourceName, to: local || 'This PC' };
	}
	if (job.direction === 'copy' || job.direction === 'move') {
		// Cross-location copies keep the source-relative path in remotePath and
		// the target folder in remoteDir. Plain local copies instead store the
		// absolute source and destination in localSource/localPath.
		if (job.meta?.targetSourceId || job.meta?.remoteDir !== undefined) {
			return {
				from: remote || job.sourceName,
				to: job.meta?.remoteDir || 'Target folder'
			};
		}
		return {
			from: job.meta?.localSource || local || job.sourceName,
			to: job.meta?.localPath || 'Target folder'
		};
	}
	return { from: local || job.sourceName, to: remote || 'Cloud destination' };
}

function mountPhaseLabel(activity: MountActivity): string {
	if (activity.phase === 'writing') return 'Writing to local cache';
	if (activity.phase === 'queued') {
		return activity.queuedFiles > 0
			? `Queued for upload · ${activity.queuedFiles} file${activity.queuedFiles === 1 ? '' : 's'}`
			: 'Queued for upload';
	}
	if (activity.phase === 'uploading') return 'Uploading to the provider';
	return 'Finishing and cleaning the cache';
}

function overall(jobs: TransferJob[]): { percent: number; done: number; total: number; speed: number; eta: number } {
	const active = jobs.filter((job) => ACTIVE.has(job.status));
	const total = active.reduce((sum, job) => sum + Math.max(job.bytesTotal, job.bytesDone), 0);
	const done = active.reduce((sum, job) => sum + job.bytesDone, 0);
	const speed = active.reduce((sum, job) => sum + (job.speed || 0), 0);
	const percent = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
	const remaining = Math.max(0, total - done);
	return { percent, done, total, speed, eta: speed > 0 ? Math.round(remaining / speed) : 0 };
}

export function TransferDock({
	detached = false,
	onContentVisible
}: {
	detached?: boolean;
	/** Tells the detached window whether the dock currently has anything to show. */
	onContentVisible?: (visible: boolean) => void;
}) {
	const settings = useApp((state) => state.settings);
	const transfers = useApp((state) => state.transfers);
	const mountActivity = useApp((state) => state.mountActivity);
	const dockDismissedAt = useApp((state) => state.dockDismissedAt);
	const dismissDock = useApp((state) => state.dismissDock);
	const setPage = useApp((state) => state.setPage);
	const saveSettings = useApp((state) => state.saveSettings);
	const pushToast = useApp((state) => state.pushToast);

	const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
	const [mountDockClosed, setMountDockClosed] = useState(false);
	const [detailsOpen, setDetailsOpen] = useState(false);
	const dragOffset = useRef({ x: 0, y: 0 });
	const moved = useRef(false);
	const dragCleanup = useRef<(() => void) | null>(null);
	const detailTimer = useRef<number | null>(null);

	const clearDetailTimer = () => {
		if (detailTimer.current !== null) {
			window.clearTimeout(detailTimer.current);
			detailTimer.current = null;
		}
	};

	// Hovering is a deliberate gesture, so the dock stays compact until the
	// pointer has rested on it for a moment. This keeps file names and cloud
	// paths out of the way during normal glanceable progress checks.
	const beginHoverDetails = () => {
		if (detailsOpen || detailTimer.current !== null) return;
		detailTimer.current = window.setTimeout(() => {
			detailTimer.current = null;
			setDetailsOpen(true);
		}, DETAIL_HOVER_DELAY_MS);
	};

	const endHoverDetails = () => {
		clearDetailTimer();
		setDetailsOpen(false);
	};

	useEffect(
		() => () => {
			clearDetailTimer();
		},
		[]
	);

	const activeMounts = useMemo(
		() => mountActivity.filter((activity) => activity.active),
		[mountActivity]
	);

	// A new burst of Explorer activity reopens the dock after it was closed.
	useEffect(() => {
		if (activeMounts.length === 0) setMountDockClosed(false);
	}, [activeMounts.length]);

	const visible = useMemo(
		() => (dockDismissedAt ? transfers.filter((job) => job.createdAt > dockDismissedAt) : transfers),
		[transfers, dockDismissedAt]
	);

	const active = useMemo(
		() =>
			visible
				.filter((job) => ACTIVE.has(job.status))
				.sort((a, b) => {
					if (a.status !== b.status) return a.status === 'running' ? -1 : 1;
					return b.createdAt - a.createdAt;
				}),
		[visible]
	);

	// Expire the short "finished" tail even when nothing else re-renders.
	const [tick, setTick] = useState(0);
	const recent = useMemo(() => {
		const cutoff = Date.now() - 8000;
		return visible.filter(
			(job) => (job.status === 'done' || job.status === 'error') && (job.finishedAt ?? 0) > cutoff
		);
	}, [visible, tick]);
	useEffect(() => {
		if (recent.length === 0) return;
		const timer = window.setInterval(() => setTick((value) => value + 1), 1000);
		return () => window.clearInterval(timer);
	}, [recent.length]);

	// Stop any drag listeners if the dock unmounts mid-drag. This is what keeps
	// the cursor from being stuck in a grabbing state after a fast close.
	useEffect(
		() => () => {
			dragCleanup.current?.();
		},
		[]
	);

	const showMounts = Boolean(
		settings && settings.mountActivityDock !== false && activeMounts.length > 0 && !mountDockClosed
	);
	const contentVisible = Boolean(
		settings &&
			((settings.floatingTransfers &&
				(active.length > 0 || (!settings.floatingAutoHide && recent.length > 0))) ||
				showMounts)
	);
	useEffect(() => {
		onContentVisible?.(contentVisible);
	}, [contentVisible, onContentVisible]);

	// If the dock auto-hides while the pointer is over it, no pointerleave is
	// delivered. Collapse the details so the next appearance starts compact.
	useEffect(() => {
		if (!contentVisible && detailsOpen) {
			clearDetailTimer();
			setDetailsOpen(false);
		}
	}, [contentVisible, detailsOpen]);

	if (!settings) return null;
	if (!settings.floatingTransfers && !showMounts) return null;
	// Auto-hide means the dock disappears as soon as the queue is empty instead
	// of holding the last finished job on screen for a few seconds. Mount
	// activity keeps it open until Explorer's copy finishes.
	if (active.length === 0 && !showMounts && (settings.floatingAutoHide || recent.length === 0)) {
		return null;
	}

	const jobs = active.length ? active : recent;
	const aggregate = overall(jobs);
	const mountSpeed = activeMounts.reduce((sum, activity) => sum + activity.speed, 0);
	const mountPercent = activeMounts.length
		? Math.round(
				activeMounts.reduce((sum, activity) => sum + activity.percent, 0) / activeMounts.length
			)
		: 0;
	const displayPercent = active.length ? aggregate.percent : mountPercent;
	const minimized = settings.floatingMinimized;
	const ball = Math.max(88, Math.min(190, settings.floatingSize));
	const width =
		settings.floatingWidth > 0
			? Math.max(340, Math.min(620, settings.floatingWidth))
			: Math.max(360, Math.min(620, Math.round(ball * 2.7)));
	const opacity = Math.max(0.4, Math.min(1, settings.floatingOpacity / 100));
	const fontScale = Math.max(85, Math.min(150, settings.floatingFontScale)) / 100;
	const density = settings.floatingDensity ?? 'cozy';
	const positioned = settings.floatingX >= 0 && settings.floatingY >= 0;
	const style = {
		'--dock-accent': settings.floatingColor || settings.accent,
		'--dock-font-scale': fontScale,
		'--dock-ball-font-scale': fontScale * (ball / 118),
		'--dock-radius': `${settings.floatingRadius}px`,
		'--dock-gap': density === 'compact' ? '4px' : density === 'roomy' ? '10px' : '7px',
		'--dock-pad': density === 'compact' ? '7px' : density === 'roomy' ? '13px' : '10px',
		'--dock-item-pad': density === 'compact' ? '4px 6px' : density === 'roomy' ? '9px 10px' : '6px 8px',
		'--dock-row-gap': density === 'compact' ? '3px' : density === 'roomy' ? '7px' : '5px',
		opacity
	} as React.CSSProperties;

	const positionStyle: React.CSSProperties = positioned
		? { left: settings.floatingX, top: settings.floatingY, right: 'auto', bottom: 'auto' }
		: { right: 22, bottom: 22 };
	if (drag) {
		positionStyle.left = drag.x;
		positionStyle.top = drag.y;
		positionStyle.right = 'auto';
		positionStyle.bottom = 'auto';
	}

	const beginDrag = (event: React.PointerEvent) => {
		if (event.button !== 0) return;
		clearDetailTimer();
		dragCleanup.current?.();
		moved.current = false;

		// In the detached window the whole window moves. Screen coordinates are
		// absolute, so the latest pointer position can be coalesced into one
		// animation frame without accumulating dropped IPC deltas.
		if (detached) {
			const node = event.currentTarget as HTMLElement;
			const startX = event.screenX;
			const startY = event.screenY;
			const grabX = event.clientX;
			const grabY = event.clientY;
			let targetX = startX - grabX;
			let targetY = startY - grabY;
			let frame = 0;
			let active = true;

			const onMove = (move: PointerEvent) => {
				if (!active) return;
				if (Math.abs(move.screenX - startX) > 3 || Math.abs(move.screenY - startY) > 3) {
					moved.current = true;
				}
				targetX = move.screenX - grabX;
				targetY = move.screenY - grabY;
				if (frame) return;
				frame = requestAnimationFrame(() => {
					frame = 0;
					if (active) void api.dock.moveTo(targetX, targetY);
				});
			};
			const cleanup = () => {
				if (!active) return;
				active = false;
				if (frame) cancelAnimationFrame(frame);
				frame = 0;
				node.removeEventListener('pointermove', onMove);
				node.removeEventListener('pointerup', cleanup);
				node.removeEventListener('pointercancel', cleanup);
				node.removeEventListener('lostpointercapture', cleanup);
				window.removeEventListener('blur', cleanup);
				document.body.classList.remove('dock-dragging');
				try {
					if (node.hasPointerCapture?.(event.pointerId)) node.releasePointerCapture(event.pointerId);
				} catch {
					/* capture already released */
				}
				dragCleanup.current = null;
				void api.dock.moveEnd();
			};

			dragCleanup.current = cleanup;
			node.addEventListener('pointermove', onMove);
			node.addEventListener('pointerup', cleanup);
			node.addEventListener('pointercancel', cleanup);
			node.addEventListener('lostpointercapture', cleanup);
			window.addEventListener('blur', cleanup);
			try {
				node.setPointerCapture(event.pointerId);
			} catch {
				/* capture is an enhancement, listeners still work */
			}
			document.body.classList.add('dock-dragging');
			return;
		}

		const target = event.currentTarget as HTMLElement;
		const rect = (target.closest('.transfer-dock') as HTMLElement)?.getBoundingClientRect();
		if (!rect) return;
		dragOffset.current = { x: event.clientX - rect.left, y: event.clientY - rect.top };
		let latest = { x: rect.left, y: rect.top };
		let frame = 0;
		let active = true;
		setDrag(latest);

		const apply = () => {
			frame = 0;
			if (active) setDrag(latest);
		};
		const onMove = (move: PointerEvent) => {
			if (!active) return;
			if (Math.abs(move.clientX - event.clientX) > 3 || Math.abs(move.clientY - event.clientY) > 3) {
				moved.current = true;
			}
			const node = document.querySelector('.transfer-dock') as HTMLElement | null;
			const box = node?.getBoundingClientRect();
			const w = box?.width ?? width;
			const h = box?.height ?? 120;
			latest = {
				x: Math.max(6, Math.min(window.innerWidth - w - 6, move.clientX - dragOffset.current.x)),
				y: Math.max(6, Math.min(window.innerHeight - h - 6, move.clientY - dragOffset.current.y))
			};
			if (!frame) frame = requestAnimationFrame(apply);
		};
		const cleanup = (commit: boolean) => {
			if (!active) return;
			active = false;
			if (frame) cancelAnimationFrame(frame);
			frame = 0;
			target.removeEventListener('pointermove', onMove);
			target.removeEventListener('pointerup', onUp);
			target.removeEventListener('pointercancel', onCancel);
			target.removeEventListener('lostpointercapture', onCancel);
			window.removeEventListener('blur', onCancel);
			document.body.classList.remove('dock-dragging');
			try {
				if (target.hasPointerCapture?.(event.pointerId)) target.releasePointerCapture(event.pointerId);
			} catch {
				/* capture already released */
			}
			dragCleanup.current = null;
			setDrag(null);
			if (commit && moved.current) {
				void saveSettings({ floatingX: latest.x, floatingY: latest.y });
			}
		};
		const onUp = () => cleanup(true);
		const onCancel = () => cleanup(false);

		dragCleanup.current = () => cleanup(false);
		target.addEventListener('pointermove', onMove);
		target.addEventListener('pointerup', onUp);
		target.addEventListener('pointercancel', onCancel);
		target.addEventListener('lostpointercapture', onCancel);
		window.addEventListener('blur', onCancel);
		try {
			target.setPointerCapture(event.pointerId);
		} catch {
			/* capture is an enhancement, listeners still work */
		}
		document.body.classList.add('dock-dragging');
	};

	const act = async (action: () => Promise<unknown>, message?: string) => {
		try {
			await action();
			if (message) pushToast('info', message);
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const openTransfers = () => {
		if (detached) void api.dock.openMain();
		else setPage(active.length === 0 && showMounts ? 'mounts' : 'transfers');
	};

	const closeDock = () => {
		dismissDock();
		if (showMounts) setMountDockClosed(true);
		if (detached) void api.dock.visible(false);
	};

	if (minimized) {
		return (
			<button
				className={`transfer-ball ${detached ? 'detached' : ''}`}
				style={{ ...style, ...positionStyle, width: ball, height: ball }}
				onPointerDown={beginDrag}
				onClick={() => {
					if (moved.current) return;
					void saveSettings({ floatingMinimized: false });
				}}
				title={
					active.length
						? `${active.length} active transfer${active.length === 1 ? '' : 's'} · ${displayPercent}%`
						: showMounts
							? `${activeMounts.length} mounted drive${activeMounts.length === 1 ? '' : 's'} active · ${displayPercent}%`
							: `Transfers finished · ${displayPercent}%`
				}
			>
				<svg viewBox="0 0 44 44" className="transfer-ball-ring" aria-hidden>
					<circle className="ring-track" cx="22" cy="22" r="19" pathLength={100} />
					<circle
						className="ring-fill"
						cx="22"
						cy="22"
						r="19"
						pathLength={100}
						strokeDasharray={`${displayPercent} 100`}
					/>
				</svg>
				<span className="transfer-ball-copy">
					<strong>{displayPercent}%</strong>
					<small>
						{active.length
							? `${formatBytes(Math.max(0, aggregate.total - aggregate.done))} left`
							: showMounts
								? `${formatBytes(mountSpeed)}/s`
								: 'done'}
					</small>
				</span>
				{active.some((job) => job.status === 'paused') ? (
					<span className="transfer-ball-paused" title="Paused">
						<Pause size={10} />
					</span>
				) : null}
			</button>
		);
	}

	return (
		<section
			className={`transfer-dock ${detached ? 'detached' : ''} ${detailsOpen ? 'details-open' : ''}`}
			style={{ ...style, ...positionStyle, width }}
			aria-label="Transfers"
			onPointerEnter={beginHoverDetails}
			onPointerLeave={endHoverDetails}
		>
			<header className="transfer-dock-head" onPointerDown={beginDrag}>
				<GripVertical size={13} className="dock-grip" />
				<div className="transfer-dock-title">
					<ArrowUpDown size={13} />
					<strong>
						{active.length
							? `${active.length} transfer${active.length === 1 ? '' : 's'}`
							: showMounts
								? `${activeMounts.length} mounted drive${activeMounts.length === 1 ? '' : 's'}`
								: 'Transfers finished'}
					</strong>
				</div>
				<span className="transfer-dock-pct">{displayPercent}%</span>
				<button
					className="dock-btn"
					title="Minimize to a progress ball"
					onPointerDown={(event) => event.stopPropagation()}
					onClick={() => void saveSettings({ floatingMinimized: true })}
				>
					<Minimize2 size={13} />
				</button>
				<button
					className="dock-btn"
					title="Open the Transfers page"
					onPointerDown={(event) => event.stopPropagation()}
					onClick={openTransfers}
				>
					<ArrowUpDown size={13} />
				</button>
				<button
					className="dock-btn"
					title="Close the transfer popup"
					aria-label="Close the transfer popup"
					onPointerDown={(event) => event.stopPropagation()}
					onClick={closeDock}
				>
					<X size={13} />
				</button>
			</header>

			{jobs.length > 0 ? (
				<div className="transfer-dock-overall">
					<ProgressBar value={aggregate.percent} />
					<div className="transfer-dock-stats">
						<span>{formatBytes(aggregate.done)} of {formatBytes(aggregate.total)}</span>
						{settings.floatingShowSpeed && aggregate.speed > 0 ? <span>{formatBytes(aggregate.speed)}/s</span> : null}
						{settings.floatingShowEta && aggregate.eta > 0 ? <span>{formatEta(aggregate.eta)} left</span> : null}
					</div>
				</div>
			) : showMounts ? (
				<div className="transfer-dock-overall">
					<ProgressBar
						value={mountPercent}
						indeterminate={activeMounts.some(
							(activity) => activity.phase === 'writing' || activity.phase === 'queued'
						)}
					/>
					<div className="transfer-dock-stats">
						<span>
							{activeMounts.length} mounted drive{activeMounts.length === 1 ? '' : 's'} ·
							{' '}
							{activeMounts.every((activity) => activity.phase === 'uploading')
								? 'uploading'
								: activeMounts.some((activity) => activity.phase === 'writing')
									? 'writing to cache'
									: activeMounts.some((activity) => activity.phase === 'queued')
										? 'queued'
										: 'finishing'}
						</span>
						{settings.floatingShowSpeed && mountSpeed > 0 ? <span>{formatBytes(mountSpeed)}/s</span> : null}
					</div>
				</div>
			) : null}

			{showMounts ? (
				<div className="mount-activity-list">
					<div className="mount-activity-head">
						<HardDriveDownload size={12} />
						<span>Explorer drive activity</span>
					</div>
					{activeMounts.map((activity) => (
						<div key={activity.mountId} className="mount-activity-item">
							<div className="mount-activity-line">
								<strong>{activity.letter}</strong>
								<span className="mount-activity-name" title={activity.sourceName}>
									{activity.sourceName}
								</span>
								<span className="mount-activity-pct">
									{activity.phase === 'writing' || activity.phase === 'queued'
										? '…'
										: `${Math.round(activity.percent)}%`}
								</span>
							</div>
							<ProgressBar
								value={activity.percent}
								indeterminate={
									activity.phase === 'writing' ||
									(activity.phase === 'queued' && activity.percent === 0)
								}
							/>
							{activity.files.slice(0, 3).map((file, index) => (
								<div key={`${activity.mountId}-${index}-${file.name}`} className="mount-activity-file">
									<span title={file.name}>{file.name}</span>
									<span>
										{file.state === 'queued'
											? 'queued'
											: `${formatBytes(file.bytes)} / ${formatBytes(file.size)}`}
									</span>
								</div>
							))}
							<div className="mount-activity-stats">
								<span>{mountPhaseLabel(activity)}</span>
								{settings.floatingShowSpeed && activity.speed > 0 ? (
									<span>{formatBytes(activity.speed)}/s</span>
								) : null}
								{settings.floatingShowEta && activity.eta > 0 ? (
									<span>{formatEta(activity.eta)} left</span>
								) : null}
								{activity.queuedFiles > 0 && activity.phase === 'uploading' ? (
									<span>+{activity.queuedFiles} queued</span>
								) : null}
							</div>
						</div>
					))}
				</div>
			) : null}

			<div className="transfer-dock-list">
				{jobs.slice(0, 4).map((job) => (
					<div key={job.id} className={`transfer-dock-job ${job.status}`}>
						<div className="transfer-dock-job-head">
							<span className="transfer-dock-kind" title={job.direction}>
								{directionIcon(job)}
							</span>
							<span className="transfer-dock-name" title={job.fileName}>
								{job.fileName}
								{job.encrypted ? <span className="lock-mini" title="Encrypted">🔒</span> : null}
							</span>
							<span className="transfer-dock-job-pct">
								{job.status === 'queued' ? 'queued' : job.status === 'paused' ? 'paused' : `${job.percent}%`}
							</span>
						</div>
						<ProgressBar value={job.status === 'done' ? 100 : job.percent} />
						<div className="transfer-dock-job-foot">
							<span>
								{job.status === 'done'
									? formatBytes(job.bytesTotal)
									: job.status === 'error'
										? job.error || 'Failed'
										: `${formatBytes(job.bytesDone)} / ${formatBytes(job.bytesTotal)}`}
								{settings.floatingShowFiles && job.meta?.folder && job.filesTotal
									? ` · ${job.filesDone ?? 0}/${job.filesTotal} files`
									: ''}
							</span>
							{settings.floatingShowSpeed && job.status === 'running' && job.speed > 0 ? (
								<span>{formatBytes(job.speed)}/s</span>
							) : null}
							<span className="transfer-dock-buttons">
								{job.status === 'running' || job.status === 'queued' ? (
									<button
										className="dock-btn"
										title="Pause"
										onClick={() => void act(() => api.transfers.pause(job.id))}
									>
										<Pause size={12} />
									</button>
								) : null}
								{job.status === 'paused' ? (
									<button
										className="dock-btn"
										title="Resume"
										onClick={() => void act(() => api.transfers.resume(job.id), 'Resuming…')}
									>
										<Play size={12} />
									</button>
								) : null}
								{job.status === 'error' ? (
									<button
										className="dock-btn"
										title="Retry"
										onClick={() => void act(() => api.transfers.retry(job.id), 'Retrying…')}
									>
										<RotateCcw size={12} />
									</button>
								) : null}
								{ACTIVE.has(job.status) ? (
									<button
										className="dock-btn danger"
										title="Cancel"
										onClick={() => void act(() => api.transfers.cancel(job.id))}
									>
										<X size={12} />
									</button>
								) : null}
							</span>
						</div>
					</div>
				))}
				{jobs.length > 4 ? <div className="transfer-dock-more">+{jobs.length - 4} more</div> : null}
			</div>

			{detailsOpen ? (
				<div className="transfer-dock-details">
					{showMounts ? (
						<div className="dock-detail-group">
							<div className="dock-detail-group-title">
								<HardDriveDownload size={11} />
								<span>Mounted drive details</span>
							</div>
							{activeMounts.slice(0, DETAIL_ITEM_LIMIT).map((activity) => (
								<div key={`mount-detail-${activity.mountId}`} className="transfer-dock-detail">
									<div className="transfer-dock-detail-title">
										<span>
											{activity.letter} · {activity.sourceName}
										</span>
										<span>
											{activity.phase === 'writing' || activity.phase === 'queued'
												? '…'
												: `${Math.round(activity.percent)}%`}
										</span>
									</div>
									<div
										className="transfer-dock-detail-path"
										title={activity.target || activity.sourceName}
									>
										<span>{activity.target || activity.sourceName}</span>
									</div>
									<div className="transfer-dock-detail-facts">
										<span>
											Phase <b>{mountPhaseLabel(activity)}</b>
										</span>
										<span>
											Speed <b>{activity.speed > 0 ? `${formatBytes(activity.speed)}/s` : 'idle'}</b>
										</span>
										<span>
											ETA <b>{activity.eta > 0 ? formatEta(activity.eta) : '—'}</b>
										</span>
										<span>
											Queued <b>{activity.queuedFiles}</b>
										</span>
									</div>
									{activity.files.slice(0, DETAIL_ITEM_LIMIT).map((file, index) => (
										<div
											key={`mount-detail-${activity.mountId}-${index}-${file.name}`}
											className="transfer-dock-detail-file"
										>
											<span title={file.name}>{file.name}</span>
											<span>
												{file.state === 'queued'
													? 'queued'
													: `${formatBytes(file.bytes)} / ${formatBytes(file.size)}`}
											</span>
										</div>
									))}
								</div>
							))}
							{activeMounts.length > DETAIL_ITEM_LIMIT ? (
								<div className="transfer-dock-more">
									+{activeMounts.length - DETAIL_ITEM_LIMIT} more drive
									{activeMounts.length - DETAIL_ITEM_LIMIT === 1 ? '' : 's'}
								</div>
							) : null}
						</div>
					) : null}

					{jobs.length > 0 ? (
						<div className="dock-detail-group">
							<div className="dock-detail-group-title">
								<ArrowUpDown size={11} />
								<span>Transfer details</span>
							</div>
							{jobs.slice(0, DETAIL_ITEM_LIMIT).map((job) => {
								const route = transferRoute(job);
								return (
									<div
										key={`job-detail-${job.id}`}
										className={`transfer-dock-detail ${job.status}`}
									>
										<div className="transfer-dock-detail-title">
											<span>
												{directionLabel(job)} · {job.fileName}
											</span>
											<span>{statusLabel(job)}</span>
										</div>
										<div
											className="transfer-dock-detail-path"
											title={`${route.from} → ${route.to}`}
										>
											<span>{route.from}</span>
											<span className="dock-detail-arrow">→</span>
											<span>{route.to}</span>
										</div>
										<div className="transfer-dock-detail-facts">
											<span>
												Progress <b>{job.percent}%</b>
											</span>
											<span>
												Data <b>{formatBytes(job.bytesDone)} / {formatBytes(job.bytesTotal)}</b>
											</span>
											{job.status === 'running' && job.speed > 0 ? (
												<span>
													Speed <b>{formatBytes(job.speed)}/s</b>
												</span>
											) : null}
											{job.status === 'running' && job.eta > 0 ? (
												<span>
													ETA <b>{formatEta(job.eta)}</b>
												</span>
											) : null}
											{job.meta?.folder && job.filesTotal ? (
												<span>
													Files <b>{job.filesDone ?? 0} / {job.filesTotal}</b>
												</span>
											) : null}
											{job.encrypted ? (
												<span>
													Vault <b>encrypted</b>
												</span>
											) : null}
											<span>
												Source <b>{job.sourceName}</b>
											</span>
										</div>
										{job.status === 'error' && job.error ? (
											<div className="transfer-dock-detail-error">{job.error}</div>
										) : null}
									</div>
								);
							})}
							{jobs.length > DETAIL_ITEM_LIMIT ? (
								<div className="transfer-dock-more">
									+{jobs.length - DETAIL_ITEM_LIMIT} more transfer
									{jobs.length - DETAIL_ITEM_LIMIT === 1 ? '' : 's'}
								</div>
							) : null}
						</div>
					) : null}
				</div>
			) : null}
		</section>
	);
}
