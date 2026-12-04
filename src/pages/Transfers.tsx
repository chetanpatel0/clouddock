import { useEffect } from 'react';
import {
	ArrowDownToLine,
	ArrowUpFromLine,
	CheckCircle2,
	Copy,
	FolderOpen,
	RefreshCw,
	RotateCcw,
	Trash2,
	X,
	XCircle
} from 'lucide-react';
import type { TransferJob } from '@shared/types';
import { useApp } from '../store';
import { api, errorMessage } from '../lib/api';
import { formatBytes, formatEta, timeAgo } from '../lib/format';
import { Badge, EmptyState, ProgressBar, Spinner } from '../components/ui';

const STATUS_TONE: Record<TransferJob['status'], string> = {
	queued: 'default',
	running: 'violet',
	paused: 'amber',
	done: 'green',
	error: 'red',
	cancelled: 'amber'
};

export function TransfersPage() {
	const transfers = useApp((state) => state.transfers);
	const loadTransfers = useApp((state) => state.loadTransfers);
	const applyTransfer = useApp((state) => state.applyTransfer);
	const pushToast = useApp((state) => state.pushToast);

	useEffect(() => {
		void loadTransfers();
		const off = api.events.onTransfer((job) => applyTransfer(job));
		return () => off();
	}, []);

	const active = transfers.filter((job) => job.status === 'running' || job.status === 'queued');
	const history = transfers.filter((job) => job.status !== 'running' && job.status !== 'queued');
	const doneBytes = history.filter((job) => job.status === 'done').reduce((sum, job) => sum + job.bytesDone, 0);

	const cancel = async (job: TransferJob) => {
		try {
			await api.transfers.cancel(job.id);
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const retry = async (job: TransferJob) => {
		try {
			await api.transfers.retry(job.id);
			pushToast('info', `Retrying ${job.fileName}…`);
			setTimeout(() => void loadTransfers(), 600);
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const clear = async () => {
		try {
			await api.transfers.clear();
			await loadTransfers();
			pushToast('success', 'Transfer history cleared');
		} catch (error) {
			pushToast('error', errorMessage(error));
		}
	};

	const openLocal = (job: TransferJob) => {
		if (!job.localPath) return;
		const full = job.localPath;
		const slash = Math.max(full.lastIndexOf('\\'), full.lastIndexOf('/'));
		void api.app.openExternal(`file:///${full.slice(0, slash).replace(/\\/g, '/')}`).catch(() => undefined);
	};

	return (
		<div className="page transfers-page" data-tour="page-transfers">
			<div className="page-heading">
				<div>
					<h2>Transfers</h2>
					<p>Uploads, downloads and local copies with live progress.</p>
				</div>
				<div className="heading-actions">
					<button className="btn ghost" onClick={() => void loadTransfers()}>
						<RefreshCw size={15} /> Refresh
					</button>
					{history.length > 0 ? (
						<button className="btn ghost" onClick={clear}>
							<Trash2 size={15} /> Clear history
						</button>
					) : null}
				</div>
			</div>

			<div className="transfer-summary">
				<div className="transfer-stat">
					<ArrowUpFromLine size={18} />
					<div>
						<strong>{active.length}</strong>
						<span>in progress</span>
					</div>
				</div>
				<div className="transfer-stat">
					<CheckCircle2 size={18} />
					<div>
						<strong>{history.filter((job) => job.status === 'done').length}</strong>
						<span>completed</span>
					</div>
				</div>
				<div className="transfer-stat">
					<ArrowDownToLine size={18} />
					<div>
						<strong>{formatBytes(doneBytes)}</strong>
						<span>transferred</span>
					</div>
				</div>
			</div>

			<section className="panel">
				<div className="panel-head compact">
					<div>
						<h3>Active</h3>
						<p>Queued and running jobs.</p>
					</div>
					{active.length > 0 ? <Spinner size={16} /> : <Badge tone="default">Idle</Badge>}
				</div>
				{active.length === 0 ? (
					<div className="mini-empty tall">
						<ArrowUpFromLine size={20} />
						<span>No transfers running. Upload, download or copy a file to see it here.</span>
					</div>
				) : (
					<div className="transfer-list">
						{active.map((job) => (
							<div key={job.id} className="transfer-row running">
								<span className="transfer-dir">
									{job.direction === 'upload' ? <ArrowUpFromLine size={17} /> : job.direction === 'download' ? <ArrowDownToLine size={17} /> : <Copy size={17} />}
								</span>
								<div className="transfer-main">
									<div className="transfer-title">
										<strong>{job.fileName}</strong>
										<span className="muted">
											{job.direction} · {job.sourceName}
										</span>
									</div>
									<div className="transfer-progress">
										<ProgressBar value={job.percent} />
										<div className="transfer-meta">
											<span>
												{formatBytes(job.bytesDone)} / {formatBytes(job.bytesTotal)}
											</span>
											<span>{job.percent}%</span>
											{job.speed > 0 ? <span>{formatBytes(job.speed)}/s</span> : null}
											{job.eta > 0 ? <span>ETA {formatEta(job.eta)}</span> : null}
										</div>
									</div>
								</div>
								<button className="icon-btn" title="Cancel" onClick={() => cancel(job)}>
									<X size={15} />
								</button>
							</div>
						))}
					</div>
				)}
			</section>

			<section className="panel">
				<div className="panel-head compact">
					<div>
						<h3>History</h3>
						<p>Last {history.length} finished transfers.</p>
					</div>
				</div>
				{history.length === 0 ? (
					<div className="mini-empty tall">Nothing finished yet.</div>
				) : (
					<div className="transfer-table">
						<div className="transfer-head">
							<span>File</span>
							<span>Direction</span>
							<span>Size</span>
							<span>Status</span>
							<span>When</span>
							<span />
						</div>
						{history.map((job) => (
							<div key={job.id} className="transfer-tr">
								<span className="transfer-file">
									<strong title={job.fileName}>{job.fileName}</strong>
									<small>{job.sourceName}</small>
								</span>
								<span className="muted">{job.direction}</span>
								<span className="mono">{formatBytes(job.bytesDone || job.bytesTotal)}</span>
								<span>
									<Badge tone={STATUS_TONE[job.status]}>
										{job.status === 'done' ? <CheckCircle2 size={11} /> : null}
										{job.status === 'error' ? <XCircle size={11} /> : null}
										{job.status}
									</Badge>
									{job.error ? <span className="transfer-error" title={job.error}>{job.error}</span> : null}
								</span>
								<span className="muted">{timeAgo(job.finishedAt ?? job.createdAt)}</span>
								<span className="transfer-actions">
									{job.status === 'error' ? (
										<button className="icon-btn tiny" title="Retry" onClick={() => retry(job)}>
											<RotateCcw size={14} />
										</button>
									) : null}
									{job.localPath && job.status === 'done' ? (
										<button className="icon-btn tiny" title="Show saved file" onClick={() => openLocal(job)}>
											<FolderOpen size={14} />
										</button>
									) : null}
								</span>
							</div>
						))}
					</div>
				)}
			</section>
		</div>
	);
}
