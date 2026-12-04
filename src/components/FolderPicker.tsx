import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Folder, FolderOpen, HardDrive, Loader2 } from 'lucide-react';
import type { FileEntry } from '@shared/types';
import { api, errorMessage } from '../lib/api';
import { Modal } from './ui';

interface FolderPickerProps {
	open: boolean;
	sourceId: string;
	sourceName: string;
	initialPath?: string;
	title?: string;
	onClose: () => void;
	onPick: (path: string) => void;
}

function cleanPath(value: string): string {
	return (value || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

/**
 * Explorer-style remote folder browser. Used anywhere CloudDock needs a
 * destination inside a location instead of asking people to type a path.
 */
export function FolderPicker({
	open,
	sourceId,
	sourceName,
	initialPath = '',
	title = 'Choose a folder',
	onClose,
	onPick
}: FolderPickerProps) {
	const [path, setPath] = useState('');
	const [entries, setEntries] = useState<FileEntry[]>([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState('');
	const [manual, setManual] = useState('');

	useEffect(() => {
		if (!open) return;
		setPath(cleanPath(initialPath));
		setError('');
	}, [open, initialPath, sourceId]);

	useEffect(() => {
		if (!open || !sourceId) return;
		let alive = true;
		setLoading(true);
		setError('');
		api.files
			.list(sourceId, path)
			.then((items) => {
				if (!alive) return;
				setEntries(
					items
						.filter((item) => item.isDir)
						.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
				);
			})
			.catch((loadError) => {
				if (alive) setError(errorMessage(loadError));
			})
			.finally(() => {
				if (alive) setLoading(false);
			});
		return () => {
			alive = false;
		};
	}, [open, sourceId, path]);

	const crumbs = useMemo(() => (path ? path.split('/').filter(Boolean) : []), [path]);

	const go = (next: string) => {
		setPath(cleanPath(next));
		setManual('');
	};

	const useFolder = () => {
		onPick(cleanPath(manual.trim() || path));
		onClose();
	};

	return (
		<Modal
			open={open}
			onClose={onClose}
			title={title}
			subtitle={`${sourceName}${path ? ` / ${path}` : ''}`}
			width={640}
			footer={
				<>
					<span className="folder-picker-current">
						<FolderOpen size={14} />
						<code>{cleanPath(manual.trim() || path) || '/'}</code>
					</span>
					<div className="modal-foot-spacer" />
					<button className="btn ghost" onClick={onClose}>
						Cancel
					</button>
					<button className="btn primary" onClick={useFolder} disabled={!sourceId}>
						Use this folder
					</button>
				</>
			}
		>
			<div className="folder-picker">
				<div className="folder-picker-crumbs">
					<button className="crumb root" onClick={() => go('')} title="Location root">
						<HardDrive size={13} /> {sourceName}
					</button>
					{crumbs.map((segment, index) => {
						const target = crumbs.slice(0, index + 1).join('/');
						return (
							<span key={target} className="crumb-wrap">
								<ChevronRight size={13} />
								<button className="crumb" onClick={() => go(target)}>
									{segment}
								</button>
							</span>
						);
					})}
				</div>

				<div className="folder-picker-list">
					{loading ? (
						<div className="folder-picker-empty">
							<Loader2 size={18} className="spin" /> Reading folders…
						</div>
					) : error ? (
						<div className="folder-picker-empty error">{error}</div>
					) : entries.length === 0 ? (
						<div className="folder-picker-empty">
							<Folder size={18} /> No subfolders here. Use this folder or type a new path below.
						</div>
					) : (
						entries.map((entry) => (
							<button key={entry.path} className="folder-picker-row" onClick={() => go(entry.path)}>
								<Folder size={16} />
								<span>{entry.name}</span>
								<ChevronRight size={14} className="folder-picker-go" />
							</button>
						))
					)}
				</div>

				<label className="field compact">
					<span>Or enter a path directly</span>
					<input
						value={manual}
						onChange={(event) => setManual(event.target.value)}
						placeholder={path ? `${path}/New folder` : 'e.g. Photos/2026'}
						spellCheck={false}
					/>
				</label>
			</div>
		</Modal>
	);
}
