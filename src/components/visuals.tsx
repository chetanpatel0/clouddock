import { useEffect, useState } from 'react';
import {
	Archive,
	Cloud,
	File,
	FileCode2,
	FileText,
	Film,
	Folder,
	HardDrive,
	Image as ImageIcon,
	Music
} from 'lucide-react';
import type { FileKind, Source } from '@shared/types';
import { kindForExtension, PROVIDER_MAP } from '@shared/providers';
import { api } from '../lib/api';

export function kindOf(ext: string): FileKind {
	return kindForExtension(ext) as FileKind;
}

export function KindIcon({ kind, size = 18 }: { kind: FileKind | 'folder'; size?: number }) {
	switch (kind) {
		case 'folder':
			return <Folder size={size} />;
		case 'image':
			return <ImageIcon size={size} />;
		case 'video':
			return <Film size={size} />;
		case 'audio':
			return <Music size={size} />;
		case 'document':
			return <FileText size={size} />;
		case 'archive':
			return <Archive size={size} />;
		case 'code':
			return <FileCode2 size={size} />;
		default:
			return <File size={size} />;
	}
}

export function FileGlyph({
	ext,
	isDir,
	size = 20
}: {
	ext: string;
	isDir?: boolean;
	size?: number;
}) {
	const kind = isDir ? 'folder' : kindOf(ext);
	return (
		<span className={`file-glyph kind-${kind}`}>
			<KindIcon kind={kind} size={size} />
		</span>
	);
}

export function FileVisual({
	sourceId,
	path,
	ext,
	isDir,
	iconSize = 26
}: {
	sourceId: string;
	path: string;
	ext: string;
	isDir?: boolean;
	iconSize?: number;
}) {
	const kind = isDir ? 'folder' : kindOf(ext);
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		setUrl(null);
		if (isDir || (kind !== 'image' && kind !== 'video')) return;
		let alive = true;
		api.files
			.thumb(sourceId, path)
			.then((value) => {
				if (alive) setUrl(value);
			})
			.catch(() => undefined);
		return () => {
			alive = false;
		};
	}, [sourceId, path, isDir, kind]);

	if (url) {
		return (
			<div className={`file-thumb kind-${kind}`}>
				<img src={url} alt="" loading="lazy" draggable={false} />
				{kind === 'video' ? <span className="thumb-play">▶</span> : null}
			</div>
		);
	}
	return (
		<div className={`file-thumb placeholder kind-${kind}`}>
			<KindIcon kind={kind} size={iconSize} />
		</div>
	);
}

export function SourceGlyph({ source, size = 'md' }: { source: Source; size?: 'sm' | 'md' | 'lg' }) {
	if (source.kind === 'local') {
		return (
			<span className={`source-glyph local ${size}`} style={{ color: source.color }}>
				<HardDrive size={size === 'lg' ? 22 : size === 'sm' ? 14 : 17} />
			</span>
		);
	}
	const def = PROVIDER_MAP[source.provider];
	return (
		<span
			className={`source-glyph cloud ${size}`}
			style={{ color: source.color, background: `${source.color}1f`, borderColor: `${source.color}33` }}
		>
			{def?.short ?? <Cloud size={16} />}
		</span>
	);
}

export function KindDot({ kind }: { kind: FileKind }) {
	return <span className={`kind-dot kind-${kind}`} />;
}
