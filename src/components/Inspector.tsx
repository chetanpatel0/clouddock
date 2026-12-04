import {
	CalendarClock,
	Cloud,
	Copy,
	Download,
	ExternalLink,
	FolderOpen,
	HardDrive,
	Info,
	Pencil,
	RefreshCw,
	Tag,
	Trash2,
	X
} from 'lucide-react';
import type { FileEntry, Source } from '@shared/types';
import { useApp } from '../store';
import { api } from '../lib/api';
import { formatBytes, formatDate, kindLabel, providerLabel } from '../lib/format';
import { FileVisual, kindOf, SourceGlyph } from './visuals';
import { Badge, Spinner } from './ui';

function fullPath(source: Source, path: string): string {
	if (!path) return source.root;
	return source.kind === 'local'
		? `${source.root}\\${path.replace(/\//g, '\\')}`
		: `${source.root}/${path}`;
}

export function Inspector({
	source,
	selected,
	scanning,
	onOpen,
	onDownload,
	onReveal,
	onRename,
	onDelete,
	onIndex
}: {
	source: Source;
	selected: FileEntry[];
	scanning: boolean;
	onOpen: (entry: FileEntry) => void;
	onDownload: (entry: FileEntry) => void;
	onReveal: (entry: FileEntry) => void;
	onRename: (entry: FileEntry) => void;
	onDelete: () => void;
	onIndex: () => void;
}) {
	const saveSettings = useApp((state) => state.saveSettings);
	const pushToast = useApp((state) => state.pushToast);
	const single = selected.length === 1 ? selected[0] : null;
	const kind = single ? (single.isDir ? 'folder' : kindOf(single.ext)) : 'other';
	const path = single ? fullPath(source, single.path) : '';

	const copy = async (value: string) => {
		try {
			await navigator.clipboard.writeText(value);
			pushToast('success', 'Copied to clipboard');
		} catch {
			pushToast('error', 'Could not copy to the clipboard');
		}
	};

	return (
		<aside className="inspector">
			<div className="inspector-head">
				<div>
					<span className="inspector-kicker">Inspector</span>
					<strong>{selected.length > 1 ? `${selected.length} items` : single ? 'File details' : 'Location'}</strong>
				</div>
				<button
					className="icon-btn tiny"
					onClick={() => void saveSettings({ inspectorOpen: false })}
					title="Hide inspector"
					aria-label="Hide inspector"
				>
					<X size={14} />
				</button>
			</div>

			<div className="inspector-scroll">
				{selected.length === 0 ? (
					<>
						<div className="inspector-source">
							<SourceGlyph source={source} size="lg" />
							<div>
								<h3>{source.name}</h3>
								<span>
									{providerLabel(source.provider)} · {source.kind === 'cloud' ? 'Cloud' : 'Local'}
								</span>
							</div>
							<Badge tone={source.kind === 'cloud' ? 'cloud' : 'local'}>
								{source.kind === 'cloud' ? <Cloud size={10} /> : <HardDrive size={10} />}
								{source.kind === 'cloud' ? 'Cloud' : 'Local'}
							</Badge>
						</div>

						<section className="inspector-section">
							<h4>Details</h4>
							<div className="inspector-kv">
								<span>Location</span>
								<button className="inspector-path" title={source.root} onClick={() => void copy(source.root)}>
									<code>{source.root}</code>
									<Copy size={11} />
								</button>
							</div>
							<div className="inspector-kv">
								<span>Indexed files</span>
								<strong>{source.fileCount.toLocaleString()}</strong>
							</div>
							<div className="inspector-kv">
								<span>Indexed size</span>
								<strong>{formatBytes(source.totalSize)}</strong>
							</div>
							<div className="inspector-kv">
								<span>Last scan</span>
								<strong>{source.lastIndexedAt ? formatDate(source.lastIndexedAt) : 'Never'}</strong>
							</div>
							<div className="inspector-kv">
								<span>Status</span>
								<Badge
									tone={
										source.indexStatus === 'ready'
											? 'green'
											: source.indexStatus === 'error'
												? 'red'
												: source.indexStatus === 'scanning'
													? 'amber'
													: 'default'
									}
								>
									{source.indexStatus === 'ready' ? 'Indexed' : source.indexStatus}
								</Badge>
							</div>
						</section>

						<section className="inspector-section">
							<h4>Actions</h4>
							<div className="inspector-actions">
								<button className="btn ghost small" onClick={onIndex} disabled={scanning}>
									{scanning ? <Spinner size={13} /> : <RefreshCw size={13} />}
									{source.indexStatus === 'none' ? 'Index this location' : 'Re-index'}
								</button>
								{source.kind === 'local' ? (
									<button
										className="btn ghost small"
										onClick={() =>
											void api.app
												.openExternal(`file:///${source.root.replace(/\\/g, '/')}`)
												.catch(() => undefined)
										}
									>
										<FolderOpen size={13} /> Open folder
									</button>
								) : null}
							</div>
						</section>

						<section className="inspector-section">
							<h4>Tips</h4>
							<div className="inspector-tip">
								<Info size={14} />
								<span>Select a file to see its metadata, preview and actions here.</span>
							</div>
							<div className="inspector-tip">
								<Tag size={14} />
								<span>Cloud locations are read live; index them to include them in global search.</span>
							</div>
						</section>
					</>
				) : (
					<>
						<div className={`inspector-preview kind-${kind}`}>
							{single ? (
								<FileVisual
									sourceId={source.id}
									path={single.path}
									ext={single.ext}
									isDir={single.isDir}
									iconSize={54}
								/>
							) : (
								<span className="inspector-multi">{selected.length}</span>
							)}
						</div>

						{single ? (
							<div className="inspector-title">
								<h3 title={single.name}>{single.name}</h3>
								<span>
									{single.isDir ? 'Folder' : kindLabel(kindOf(single.ext))}
									{!single.isDir ? ` · ${formatBytes(single.size)}` : ''}
								</span>
							</div>
						) : (
							<div className="inspector-title">
								<h3>{selected.length} items selected</h3>
								<span>{formatBytes(selected.reduce((sum, entry) => sum + entry.size, 0))} total</span>
							</div>
						)}

						<section className="inspector-section">
							<h4>Details</h4>
							{single ? (
								<>
									<div className="inspector-kv">
										<span>Type</span>
										<strong>{single.isDir ? 'Folder' : single.ext ? single.ext.toUpperCase() : 'File'}</strong>
									</div>
									<div className="inspector-kv">
										<span>Size</span>
										<strong>{single.isDir ? '—' : formatBytes(single.size)}</strong>
									</div>
									<div className="inspector-kv">
										<span>Modified</span>
										<strong>{formatDate(single.modified)}</strong>
									</div>
									<div className="inspector-kv">
										<span>Source</span>
										<strong>{source.name}</strong>
									</div>
									<div className="inspector-kv column">
										<span>Path</span>
										<button className="inspector-path" title={path} onClick={() => void copy(path)}>
											<code>{single.path || '/'}</code>
											<Copy size={11} />
										</button>
									</div>
								</>
							) : (
								<>
									<div className="inspector-kv">
										<span>Items</span>
										<strong>{selected.length}</strong>
									</div>
									<div className="inspector-kv">
										<span>Total size</span>
										<strong>{formatBytes(selected.reduce((sum, entry) => sum + entry.size, 0))}</strong>
									</div>
									<div className="inspector-kv">
										<span>Source</span>
										<strong>{source.name}</strong>
									</div>
									<div className="inspector-kv">
										<span>Folders</span>
										<strong>{selected.filter((entry) => entry.isDir).length}</strong>
									</div>
								</>
							)}
						</section>

						<section className="inspector-section">
							<h4>Actions</h4>
							<div className="inspector-actions">
								{single ? (
									<button className="btn ghost small" onClick={() => onOpen(single)}>
										{single.isDir ? <FolderOpen size={13} /> : <ExternalLink size={13} />}
										{single.isDir ? 'Open folder' : 'Preview'}
									</button>
								) : null}
								{selected.some((entry) => !entry.isDir) ? (
									<button
										className="btn ghost small"
										onClick={() => selected.filter((entry) => !entry.isDir).forEach(onDownload)}
									>
										<Download size={13} /> Download
									</button>
								) : null}
								{single ? (
									<>
										<button className="btn ghost small" onClick={() => onReveal(single)}>
											<ExternalLink size={13} /> Show in Explorer
										</button>
										<button className="btn ghost small" onClick={() => onRename(single)}>
											<Pencil size={13} /> Rename
										</button>
									</>
								) : null}
								<button className="btn danger-soft small" onClick={onDelete}>
									<Trash2 size={13} /> Delete
								</button>
							</div>
						</section>

						<section className="inspector-section inspector-dates">
							<h4>Dates</h4>
							<div className="inspector-kv">
								<span>
									<CalendarClock size={12} /> Modified
								</span>
								<strong>{single ? formatDate(single.modified) : '—'}</strong>
							</div>
							<div className="inspector-kv">
								<span>Source added</span>
								<strong>{formatDate(source.createdAt)}</strong>
							</div>
						</section>
					</>
				)}
			</div>
		</aside>
	);
}
