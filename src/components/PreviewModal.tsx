import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	AlertCircle,
	CheckCircle2,
	Code2,
	Download,
	ExternalLink,
	FileWarning,
	FolderOpen,
	Loader2,
	Maximize2,
	Minus,
	PictureInPicture2,
	Plus,
	RotateCcw,
	Save,
	WrapText
} from 'lucide-react';
import type { PreviewResult } from '@shared/types';
import { useApp } from '../store';
import { api, errorMessage } from '../lib/api';
import { formatBytes } from '../lib/format';
import { Modal, Spinner } from './ui';

const PDF_ZOOMS = [75, 100, 125, 150, 200] as const;
const VIDEO_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

function lineCount(value: string): number {
	return value.length === 0 ? 1 : value.split('\n').length;
}

export function PreviewModal() {
	const preview = useApp((state) => state.preview);
	const setPreview = useApp((state) => state.setPreview);
	const settings = useApp((state) => state.settings);
	const pushToast = useApp((state) => state.pushToast);

	const [data, setData] = useState<PreviewResult | null>(null);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState('');

	const [content, setContent] = useState('');
	const [editable, setEditable] = useState(false);
	const [dirty, setDirty] = useState(false);
	const [saving, setSaving] = useState(false);
	const [savedAt, setSavedAt] = useState<number | null>(null);
	const [docSize, setDocSize] = useState(0);
	const [editorError, setEditorError] = useState('');

	const [pdfZoom, setPdfZoom] = useState<number | 'page-width'>('page-width');
	const [videoRate, setVideoRate] = useState(1);
	const [videoLoop, setVideoLoop] = useState(false);

	const editorRef = useRef<HTMLTextAreaElement>(null);
	const gutterRef = useRef<HTMLDivElement>(null);
	const videoRef = useRef<HTMLVideoElement>(null);
	const closeRequested = useRef(false);

	const editorFontSize = settings?.editorFontSize ?? 13;
	const editorWordWrap = settings?.editorWordWrap ?? true;
	const editorLineNumbers = settings?.editorLineNumbers ?? true;
	const editorAutoSave = settings?.editorAutoSave ?? false;
	const monoFont = settings?.monoFont || "'Cascadia Code', 'JetBrains Mono', Consolas, monospace";

	useEffect(() => {
		if (!preview) {
			setData(null);
			setError('');
			setContent('');
			setEditable(false);
			setDirty(false);
			setSavedAt(null);
			setEditorError('');
			setDocSize(0);
			return;
		}
		let alive = true;
		setLoading(true);
		setData(null);
		setError('');
		setContent('');
		setEditable(false);
		setDirty(false);
		setSavedAt(null);
		setEditorError('');
		setDocSize(0);
		setPdfZoom('page-width');
		setVideoRate(1);
		setVideoLoop(false);

		api.files
			.preview(preview.sourceId, preview.path)
			.then(async (result) => {
				if (!alive) return;
				setData(result);
				setDocSize(result.size);
				if (result.kind !== 'text') return;
				const canEdit = result.editable !== false;
				if (canEdit) {
					try {
						const file = await api.files.readText(preview.sourceId, preview.path);
						if (!alive) return;
						setContent(file.content);
						setDocSize(file.size);
						setEditable(file.editable !== false);
					} catch (readError) {
						if (!alive) return;
						setContent(result.text ?? '');
						setEditable(false);
						setEditorError(errorMessage(readError));
					}
				} else {
					setContent(result.text ?? '');
					setEditable(false);
				}
			})
			.catch((err) => {
				if (alive) setError(errorMessage(err));
			})
			.finally(() => {
				if (alive) setLoading(false);
			});

		return () => {
			alive = false;
		};
	}, [preview?.sourceId, preview?.path]);

	const save = useCallback(
		async (silent = false): Promise<boolean> => {
			if (!preview || !editable || saving) return true;
			if (!dirty) return true;
			setSaving(true);
			setEditorError('');
			try {
				const result = await api.files.writeText(preview.sourceId, preview.path, content);
				setDirty(false);
				setSavedAt(result.updatedAt);
				setDocSize(result.bytes);
				setData((current) => (current ? { ...current, size: result.bytes } : current));
				if (!silent) pushToast('success', `Saved ${preview.name}`);
				return true;
			} catch (err) {
				const message = errorMessage(err);
				setEditorError(message);
				pushToast('error', message);
				return false;
			} finally {
				setSaving(false);
			}
		},
		[preview, editable, saving, dirty, content, pushToast]
	);

	/* Auto-save after the user stops typing. Uploads happen in the background. */
	useEffect(() => {
		if (!editorAutoSave || !editable || !dirty || saving) return;
		const timer = setTimeout(() => {
			void save(true);
		}, 1400);
		return () => clearTimeout(timer);
	}, [editorAutoSave, editable, dirty, saving, content, save]);

	/* Ctrl+S saves the current file from anywhere inside the preview. */
	useEffect(() => {
		if (!preview) return;
		const handler = (event: KeyboardEvent) => {
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
				event.preventDefault();
				void save();
			}
		};
		window.addEventListener('keydown', handler);
		return () => window.removeEventListener('keydown', handler);
	}, [preview, save]);

	const close = useCallback(async () => {
		if (closeRequested.current) return;
		if (dirty && editable) {
			closeRequested.current = true;
			const saved = await save(true);
			closeRequested.current = false;
			if (!saved) return;
		}
		setPreview(null);
	}, [dirty, editable, save, setPreview]);

	useEffect(() => {
		if (!videoRef.current) return;
		videoRef.current.playbackRate = videoRate;
	}, [videoRate, data?.url]);

	const lines = useMemo(() => lineCount(content), [content]);
	const chars = content.length;
	const bytes = useMemo(() => new TextEncoder().encode(content).length, [content]);
	const readOnly = data?.kind === 'text' && !editable;
	const statusLabel = saving
		? 'Uploading changes…'
		: dirty
			? 'Unsaved changes'
			: savedAt
				? 'Saved'
				: 'Ready';

	const isWide = data?.kind === 'pdf' || data?.kind === 'video' || data?.kind === 'text';

	return (
		<Modal
			open={Boolean(preview)}
			onClose={() => void close()}
			title={preview?.name ?? 'Preview'}
			subtitle={
				data
					? `${formatBytes(docSize || data.size)} · ${data.ext.toUpperCase() || 'File'}${data.truncated ? ' · truncated' : ''}`
					: preview?.path
			}
			width={isWide ? 1080 : 960}
			footer={
				<>
					{data?.kind === 'text' && editable ? (
						<span className={`editor-status ${dirty ? 'dirty' : savedAt ? 'saved' : ''}`}>
							{saving ? (
								<Spinner size={12} />
							) : dirty ? (
								<AlertCircle size={12} />
							) : (
								<CheckCircle2 size={12} />
							)}
							{statusLabel}
						</span>
					) : null}
					<div className="modal-foot-spacer" />
					<button
						className="btn ghost"
						onClick={() => {
							if (!preview) return;
							void api.files.open(preview.sourceId, preview.path).catch((err) => pushToast('error', errorMessage(err)));
						}}
					>
						<ExternalLink size={14} /> Open with default app
					</button>
					<button
						className="btn ghost"
						onClick={() => {
							if (!preview) return;
							void api.files
								.reveal(preview.sourceId, preview.path)
								.catch((err) => pushToast('error', errorMessage(err)));
						}}
					>
						<FolderOpen size={14} /> Show in Explorer
					</button>
					{data?.kind === 'text' && editable ? (
						<button className="btn primary" onClick={() => void save()} disabled={saving || !dirty}>
							{saving ? <Spinner size={14} /> : <Save size={14} />}
							{saving ? 'Saving…' : 'Save'}
						</button>
					) : (
						<button
							className="btn primary"
							onClick={async () => {
								if (!preview) return;
								try {
									await api.files.download(preview.sourceId, preview.path);
									pushToast('info', 'Download started');
								} catch (err) {
									pushToast('error', errorMessage(err));
								}
							}}
						>
							<Download size={14} /> Download
						</button>
					)}
				</>
			}
		>
			<div className={`preview-body ${data?.kind === 'text' ? 'preview-body-editor' : ''}`}>
				{loading ? (
					<div className="preview-loading">
						<Spinner size={22} />
						<span>Preparing preview…</span>
					</div>
				) : error ? (
					<div className="preview-error">
						<FileWarning size={26} />
						<strong>Could not preview this file</strong>
						<span>{error}</span>
					</div>
				) : !data ? null : data.kind === 'image' && data.url ? (
					<div className="preview-image">
						<img src={data.url} alt={data.name} />
					</div>
				) : data.kind === 'video' && data.url ? (
					<div className="preview-video-shell">
						<div className="preview-video">
							<video ref={videoRef} src={data.url} controls loop={videoLoop} />
						</div>
						<div className="preview-media-bar">
							<span className="media-label">Playback speed</span>
							<div className="media-rate-group">
								{VIDEO_RATES.map((rate) => (
									<button
										key={rate}
										className={`chip tiny ${videoRate === rate ? 'active' : ''}`}
										onClick={() => setVideoRate(rate)}
									>
										{rate}×
									</button>
								))}
							</div>
							<button
								className={`chip tiny ${videoLoop ? 'active' : ''}`}
								onClick={() => setVideoLoop((value) => !value)}
								title="Loop this video"
							>
								Loop
							</button>
							<button
								className="chip tiny"
								onClick={() => {
									const video = videoRef.current;
									if (!video) return;
									if (document.pictureInPictureElement) {
										void document.exitPictureInPicture().catch(() => undefined);
									} else {
										void video.requestPictureInPicture().catch(() => undefined);
									}
								}}
								title="Picture in picture"
							>
								<PictureInPicture2 size={12} /> PiP
							</button>
							<button
								className="chip tiny"
								onClick={() => {
									const video = videoRef.current;
									if (!video) return;
									if (document.fullscreenElement) void document.exitFullscreen();
									else void video.requestFullscreen();
								}}
							>
								<Maximize2 size={12} /> Fullscreen
							</button>
						</div>
					</div>
				) : data.kind === 'audio' && data.url ? (
					<div className="preview-audio">
						<div className="audio-disc">♪</div>
						<strong>{data.name}</strong>
						<audio src={data.url} controls />
					</div>
				) : data.kind === 'pdf' && data.url ? (
					<div className="preview-pdf-shell">
						<div className="preview-media-bar pdf-bar">
							<span className="media-label">Zoom</span>
							<button
								className={`chip tiny ${pdfZoom === 'page-width' ? 'active' : ''}`}
								onClick={() => setPdfZoom('page-width')}
							>
								Fit width
							</button>
							<button className="chip tiny" onClick={() => setPdfZoom((value) => {

								const current = value === 'page-width' ? 100 : value;
								return Math.max(50, current - 25) as number;
							})} title="Zoom out">
								<Minus size={12} />
							</button>
							<code className="pdf-zoom-value">{pdfZoom === 'page-width' ? 'Fit' : `${pdfZoom}%`}</code>
							<button className="chip tiny" onClick={() => setPdfZoom((value) => {

								const current = value === 'page-width' ? 100 : value;
								return Math.min(400, current + 25) as number;
							})} title="Zoom in">
								<Plus size={12} />
							</button>
							{PDF_ZOOMS.map((zoom) => (
								<button
									key={zoom}
									className={`chip tiny ${pdfZoom === zoom ? 'active' : ''}`}
									onClick={() => setPdfZoom(zoom)}
								>
									{zoom}%
								</button>
							))}
							<button
								className="chip tiny"
								onClick={() => {
									setPdfZoom('page-width');
									const frame = document.querySelector<HTMLIFrameElement>('.preview-pdf iframe');
									frame?.contentWindow?.focus();
								}}
								title="Reset the viewer"
							>
								<RotateCcw size={12} />
							</button>
							<span className="media-hint">The viewer toolbar also offers search, page thumbnails and rotation.</span>
						</div>
						<div className="preview-pdf">
							<iframe
								src={`${data.url}#zoom=${pdfZoom === 'page-width' ? 'page-width' : pdfZoom}&toolbar=1&navpanes=1`}
								title={data.name}
							/>
						</div>
					</div>
				) : data.kind === 'text' ? (
					<div className="editor-shell-wrap">
						{data.truncated ? (
							<div className="preview-truncated">Showing the first 256 KB of this file.</div>
						) : null}
						{editorError ? (
							<div className="preview-truncated warn">
								<AlertCircle size={13} /> {editorError}
							</div>
						) : null}
						{editable ? (
							<>
								<div className="editor-toolbar">
									<span className="editor-toolbar-label">
										<Code2 size={13} /> {data.ext.toUpperCase() || 'TEXT'} · editable
									</span>
									<button
										className={`chip tiny ${editorWordWrap ? 'active' : ''}`}
										onClick={() => {
											if (!settings) return;
											void api.settings
												.set({ editorWordWrap: !editorWordWrap })
												.catch((err) => pushToast('error', errorMessage(err)));
										}}
										title="Toggle line wrapping"
									>
										<WrapText size={12} /> Wrap
									</button>
									<span className="editor-toolbar-hint">
										Ctrl+S saves · edits re-upload in the background
									</span>
								</div>
								<div className={`editor-shell ${editorLineNumbers ? 'with-lines' : ''}`}>
									{editorLineNumbers ? (
										<div className="editor-gutter" ref={gutterRef} aria-hidden>
											{Array.from({ length: lines }, (_, index) => (
												<span key={index}>{index + 1}</span>
											))}
										</div>
									) : null}
									<textarea
										ref={editorRef}
										className={`editor-textarea ${editorWordWrap ? 'wrap' : 'nowrap'}`}
										value={content}
										style={{ fontSize: `${editorFontSize}px`, fontFamily: monoFont }}
										spellCheck={false}
										wrap={editorWordWrap ? 'soft' : 'off'}
										onChange={(event) => {
											setContent(event.target.value);
											setDirty(true);
										}}
										onScroll={(event) => {
											if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop;
										}}
										onKeyDown={(event) => {
											if (event.key === 'Tab') {
												event.preventDefault();
												const target = event.currentTarget;
												const start = target.selectionStart;
												const end = target.selectionEnd;
												const next = `${content.slice(0, start)}  ${content.slice(end)}`;
												setContent(next);
												setDirty(true);
												requestAnimationFrame(() => {
													target.selectionStart = target.selectionEnd = start + 2;
												});
											}
										}}
									/>
								</div>
								<div className="editor-statusbar">
									<span>
										{lines.toLocaleString()} lines · {chars.toLocaleString()} chars · {formatBytes(bytes)}
									</span>
									<span>
										{docSize !== bytes ? `${formatBytes(docSize)} on disk` : 'In sync with the provider'}
									</span>
								</div>
							</>
						) : (
							<div className="preview-text">
								{readOnly ? (
									<div className="preview-truncated">
										<AlertCircle size={13} /> This file opens read-only. {editorError || 'Only text files can be edited.'}
									</div>
								) : null}
								<pre style={{ fontSize: `${editorFontSize}px`, fontFamily: monoFont }}>{content || data.text}</pre>
							</div>
						)}
					</div>
				) : (
					<div className="preview-none">
						<FileWarning size={28} />
						<strong>No inline preview</strong>
						<span>{data.note ?? 'Open this file with its default app instead.'}</span>
					</div>
				)}
			</div>
		</Modal>
	);
}
