import { useEffect, useState } from 'react';
import {
	ArrowRight,
	ArrowUpDown,
	Cloud,
	Copy,
	FolderOpen,
	HardDrive,
	Library,
	Plus,
	RefreshCw,
	Server,
	Sparkles
} from 'lucide-react';
import type { SearchResult, Source } from '@shared/types';
import { useApp } from '../store';
import { api } from '../lib/api';
import { formatBytes, formatNumber, providerLabel, timeAgo } from '../lib/format';
import { Badge, ProgressBar, Spinner } from '../components/ui';
import { FileGlyph, SourceGlyph } from '../components/visuals';

function StatCard({
	icon,
	label,
	value,
	sub,
	tone
}: {
	icon: React.ReactNode;
	label: string;
	value: string;
	sub: string;
	tone: string;
}) {
	return (
		<div className={`stat-card tone-${tone}`}>
			<div className="stat-icon">{icon}</div>
			<div className="stat-value">{value}</div>
			<div className="stat-label">{label}</div>
			<div className="stat-sub">{sub}</div>
		</div>
	);
}

export function Overview() {
	const sources = useApp((state) => state.sources);
	const stats = useApp((state) => state.stats);
	const mounts = useApp((state) => state.mounts);
	const indexProgress = useApp((state) => state.indexProgress);
	const setPage = useApp((state) => state.setPage);
	const setAddSourceOpen = useApp((state) => state.setAddSourceOpen);
	const openSource = useApp((state) => state.openSource);
	const setPreview = useApp((state) => state.setPreview);
	const pushToast = useApp((state) => state.pushToast);
	const refreshAll = useApp((state) => state.refreshAll);
	const [recent, setRecent] = useState<SearchResult[]>([]);
	const [refreshing, setRefreshing] = useState(false);

	useEffect(() => {
		let alive = true;
		api.files
			.recent(6)
			.then((items) => {
				if (alive) setRecent(items);
			})
			.catch(() => undefined);
		return () => {
			alive = false;
		};
	}, [stats?.files, sources.length]);

	const indexNow = async (source: Source) => {
		try {
			await api.sources.index(source.id);
			pushToast('info', `Indexing ${source.name}…`);
		} catch (error) {
			pushToast('error', error instanceof Error ? error.message : String(error));
		}
	};

	const refresh = async () => {
		setRefreshing(true);
		await refreshAll();
		setTimeout(() => setRefreshing(false), 500);
	};

	const mix = [
		{ key: 'images', label: 'Images', value: stats?.images ?? 0, color: '#7c6cff' },
		{ key: 'videos', label: 'Video', value: stats?.videos ?? 0, color: '#22d3ee' },
		{ key: 'documents', label: 'Docs', value: stats?.documents ?? 0, color: '#34d399' },
		{ key: 'audio', label: 'Audio', value: stats?.audio ?? 0, color: '#f472b6' },
		{ key: 'code', label: 'Code', value: stats?.code ?? 0, color: '#fbbf24' },
		{ key: 'other', label: 'Other', value: (stats?.archives ?? 0) + (stats?.other ?? 0), color: '#64748b' }
	];
	const mixTotal = mix.reduce((sum, item) => sum + item.value, 0);

	return (
		<div className="page overview" data-tour="page-overview">
			<section className="hero">
				<div className="hero-copy">
					<div className="eyebrow">
						<Sparkles size={13} /> PERSONAL DATA INFRASTRUCTURE
					</div>
					<h2>
						Your files. Every drive. <span className="gradient-text">One place.</span>
					</h2>
					<p>
						Index local disks, connect any cloud, and mount it all as real Windows drive letters.
						No account, no vendor lock-in — your data stays yours.
					</p>
					<div className="hero-actions">
						<button className="btn primary" onClick={() => setAddSourceOpen(true)}>
							<Plus size={16} /> Add a source
						</button>
						<button className="btn ghost" onClick={() => setPage('mounts')}>
							<HardDrive size={16} /> Mount a drive
						</button>
						<button className="btn ghost" onClick={() => setPage('duplicates')}>
							<Copy size={16} /> Find duplicates
						</button>
					</div>
				</div>
				<div className="hero-art" aria-hidden>
					<div className="orbit orbit-1" />
					<div className="orbit orbit-2" />
					<div className="orbit orbit-3" />
					<div className="orbit-core">
						<HardDrive size={26} />
					</div>
					<div className="orbit-node node-1">
						<Cloud size={16} />
					</div>
					<div className="orbit-node node-2">
						<Server size={16} />
					</div>
					<div className="orbit-node node-3">
						<Library size={16} />
					</div>
				</div>
			</section>

			<section className="stat-grid">
				<StatCard
					icon={<FolderOpen size={18} />}
					label="Files indexed"
					value={formatNumber(stats?.files ?? 0)}
					sub={`${stats?.indexedSources ?? 0} of ${sources.length} sources indexed`}
					tone="violet"
				/>
				<StatCard
					icon={<HardDrive size={18} />}
					label="Library size"
					value={formatBytes(stats?.size ?? 0)}
					sub={`${formatNumber(stats?.dirs ?? 0)} folders`}
					tone="cyan"
				/>
				<StatCard
					icon={<Cloud size={18} />}
					label="Cloud sources"
					value={String(stats?.cloudSources ?? 0)}
					sub={sources.filter((source) => source.kind === 'cloud').length ? 'Connected and ready' : 'Any provider, one engine'}
					tone="pink"
				/>
				<StatCard
					icon={<HardDrive size={18} />}
					label="Active mounts"
					value={String(mounts.length)}
					sub={mounts.length ? mounts.map((mount) => mount.letter).join(' · ') : 'No drive letters in use'}
					tone="green"
				/>
			</section>

			<div className="overview-grid">
				<section className="panel sources-panel">
					<div className="panel-head">
						<div>
							<h3>Your sources</h3>
							<p>Local folders, disks and cloud accounts in one index.</p>
						</div>
						<div className="panel-actions">
							<button className="icon-btn" onClick={refresh} aria-label="Refresh">
								{refreshing ? <Spinner size={15} /> : <RefreshCw size={15} />}
							</button>
							<button className="btn ghost small" onClick={() => setAddSourceOpen(true)}>
								<Plus size={14} /> Add
							</button>
						</div>
					</div>

					{sources.length === 0 ? (
						<div className="first-run">
							<div className="first-run-icon">
								<FolderOpen size={26} />
							</div>
							<h4>Start with a folder or a drive</h4>
							<p>
								Add <code>C:\Users\you</code>, an external disk, or a cloud account. CloudDock indexes
								names and sizes, builds search, and can mount any of it as a drive letter.
							</p>
							<div className="first-run-steps">
								<div>
									<span>1</span> Add a local folder or disk
								</div>
								<div>
									<span>2</span> Connect a cloud provider
								</div>
								<div>
									<span>3</span> Mount it as <code>X:</code>
								</div>
							</div>
							<button className="btn primary" onClick={() => setAddSourceOpen(true)}>
								<Plus size={16} /> Add your first source
							</button>
						</div>
					) : (
						<div className="source-grid">
							{sources.map((source) => {
								const progress = indexProgress[source.id];
								const scanning = source.indexStatus === 'scanning';
								return (
									<div key={source.id} className="source-card">
										<div className="source-card-head">
											<SourceGlyph source={source} size="md" />
											<div className="source-card-title">
												<strong>{source.name}</strong>
												<span>{providerLabel(source.provider)}</span>
											</div>
											<Badge tone={source.kind === 'cloud' ? 'cloud' : 'local'}>
												{source.kind === 'cloud' ? 'Cloud' : 'Local'}
											</Badge>
										</div>
										<div className="source-card-stats">
											<div>
												<strong>{formatNumber(source.fileCount)}</strong>
												<span>files</span>
											</div>
											<div>
												<strong>{formatBytes(source.totalSize)}</strong>
												<span>indexed</span>
											</div>
											<div>
												<strong>{source.lastIndexedAt ? timeAgo(source.lastIndexedAt) : '—'}</strong>
												<span>last scan</span>
											</div>
										</div>
										{scanning ? (
											<div className="source-progress">
												<ProgressBar value={0} indeterminate />
												<span>{progress?.current ?? 'Scanning…'}</span>
											</div>
										) : source.indexStatus === 'error' ? (
											<div className="source-error">{source.error ?? 'Index failed'}</div>
										) : null}
										<div className="source-card-actions">
											<button className="btn ghost small" onClick={() => openSource(source.id)}>
												<FolderOpen size={14} /> Browse
											</button>
											<button
												className="btn ghost small"
												onClick={() => indexNow(source)}
												disabled={scanning}
											>
												{scanning ? <Spinner size={13} /> : <RefreshCw size={13} />}
												{source.indexStatus === 'none' ? 'Index now' : 'Re-index'}
											</button>
										</div>
									</div>
								);
							})}
							<button className="source-card add-tile" onClick={() => setAddSourceOpen(true)}>
								<Plus size={20} />
								<span>Connect another source</span>
								<small>Local disk, S3, Drive, WebDAV, SFTP and more</small>
							</button>
						</div>
					)}
				</section>

				<aside className="overview-aside">
					<section className="panel storage-panel">
						<div className="panel-head compact">
							<div>
								<h3>Library mix</h3>
								<p>What your index is made of.</p>
							</div>
						</div>
						{mixTotal === 0 ? (
							<div className="mini-empty">Index a source to see the breakdown.</div>
						) : (
							<>
								<div className="mix-bar">
									{mix.map((item) =>
										item.value > 0 ? (
											<span
												key={item.key}
												style={{
													width: `${(item.value / mixTotal) * 100}%`,
													background: item.color
												}}
											/>
										) : null
									)}
								</div>
								<div className="mix-legend">
									{mix.map((item) => (
										<div key={item.key}>
											<span className="legend-dot" style={{ background: item.color }} />
											<span>{item.label}</span>
											<strong>{formatNumber(item.value)}</strong>
										</div>
									))}
								</div>
							</>
						)}
					</section>

					<section className="panel recent-panel">
						<div className="panel-head compact">
							<div>
								<h3>Recently changed</h3>
								<p>Newest files in the index.</p>
							</div>
							<button className="link-btn" onClick={() => setPage('search')}>
								Search <ArrowRight size={13} />
							</button>
						</div>
						{recent.length === 0 ? (
							<div className="mini-empty">No indexed files yet.</div>
						) : (
							<div className="recent-list">
								{recent.map((file) => (
									<button
										key={`${file.sourceId}:${file.path}`}
										className="recent-row"
										onClick={() =>
											setPreview({ sourceId: file.sourceId, path: file.path, name: file.name })
										}
									>
										<FileGlyph ext={file.ext} size={17} />
										<span className="recent-meta">
											<strong>{file.name}</strong>
											<span>
												{file.sourceName} · {timeAgo(file.modified)}
											</span>
										</span>
										<span className="recent-size">{formatBytes(file.size)}</span>
									</button>
								))}
							</div>
						)}
					</section>
				</aside>
			</div>

			<section className="quick-grid">
				<button className="quick-card" onClick={() => setPage('duplicates')}>
					<div className="quick-icon violet">
						<Copy size={19} />
					</div>
					<div>
						<strong>Reclaim disk space</strong>
						<span>Find byte-identical duplicates with verified hashes.</span>
					</div>
					<ArrowRight size={16} className="quick-arrow" />
				</button>
				<button className="quick-card" onClick={() => setAddSourceOpen(true)}>
					<div className="quick-icon cyan">
						<Cloud size={19} />
					</div>
					<div>
						<strong>Bring in a cloud</strong>
						<span>S3, Google Drive, OneDrive, Dropbox, WebDAV, SFTP, Terabox and 70+ more.</span>
					</div>
					<ArrowRight size={16} className="quick-arrow" />
				</button>
				<button className="quick-card" onClick={() => setPage('mounts')}>
					<div className="quick-icon green">
						<ArrowUpDown size={19} />
					</div>
					<div>
						<strong>Mount a drive letter</strong>
						<span>Cloud or local, available in Explorer and every app.</span>
					</div>
					<ArrowRight size={16} className="quick-arrow" />
				</button>
			</section>
		</div>
	);
}
