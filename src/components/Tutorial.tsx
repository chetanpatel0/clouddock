import { useEffect, useMemo, useRef, useState } from 'react';
import {
	ArrowUpDown,
	Check,
	CheckCircle2,
	ChevronLeft,
	ChevronRight,
	Cloud,
	Copy,
	FolderOpen,
	Globe2,
	HardDriveDownload,
	MousePointer2,
	Palette,
	Search,
	Settings,
	ShieldCheck,
	Sparkles,
	X
} from 'lucide-react';
import type { Page } from '@shared/types';
import { useApp } from '../store';

type Icon = typeof Cloud;
type Placement = 'top' | 'bottom' | 'left' | 'right' | 'center';
type TourSetup = 'local' | 'cloud-list' | 'cloud-terabox';

interface TourStep {
	id: string;
	eyebrow: string;
	title: string;
	text: string;
	icon: Icon;
	page?: Page;
	target?: string;
	placement?: Placement;
	setup?: TourSetup;
	note?: string;
}

const STEPS: TourStep[] = [
	{
		id: 'welcome',
		eyebrow: 'Guided tour',
		title: 'Every drive, one calm window',
		text:
			'This tour points at the real CloudDock interface and moves through it with you. Nothing you see is a screenshot, and nothing is connected until you choose to connect it.',
		icon: Sparkles,
		page: 'overview',
		note: 'Use ← and → to move, Esc to leave. You can replay the tour from Settings whenever you like.'
	},
	{
		id: 'overview',
		eyebrow: 'Overview',
		title: 'Your library at a glance',
		text:
			'Totals, source health, storage mix and shortcuts live here. As soon as a folder or cloud account is indexed, this page fills in without copying a single file.',
		icon: Sparkles,
		page: 'overview',
		target: '[data-tour="page-overview"] .hero',
		placement: 'bottom'
	},
	{
		id: 'locations',
		eyebrow: 'Sidebar',
		title: 'Locations are the map',
		text:
			'Every local disk, folder or cloud account appears here with its own index and health dot. Right-click a location to rename, re-index or manage it.',
		icon: FolderOpen,
		page: 'overview',
		target: '[data-tour="locations"]',
		placement: 'right'
	},
	{
		id: 'search',
		eyebrow: 'Top bar',
		title: 'Search from anywhere',
		text:
			'Ctrl+K focuses this box from any page. It searches names and paths across every indexed location, then opens the full Search page with your query.',
		icon: Search,
		page: 'overview',
		target: '[data-tour="global-search"]',
		placement: 'bottom'
	},
	{
		id: 'files',
		eyebrow: 'Files',
		title: 'Browse, preview and move',
		text:
			'Files is a real two-pane browser: list or grid, previews, uploads, downloads, rename, copy, move and delete. Cloud locations behave like local folders here.',
		icon: FolderOpen,
		page: 'files',
		target:
			'[data-tour="page-files"] .files-commandbar, [data-tour="page-files"] .page-heading',
		placement: 'bottom'
	},
	{
		id: 'search-page',
		eyebrow: 'Search',
		title: 'Narrow the whole index',
		text:
			'Type here to filter instantly, then narrow by kind, size, date or source. Results point back to their location, so opening one takes you straight to the folder.',
		icon: Search,
		page: 'search',
		target: '[data-tour="page-search"] .search-hero, [data-tour="page-search"] .page-heading',
		placement: 'bottom'
	},
	{
		id: 'duplicates',
		eyebrow: 'Duplicates',
		title: 'Reclaim space with proof',
		text:
			'CloudDock compares full SHA-256 hashes, never just names or sizes. Review each group, keep the copy you trust, then remove the rest.',
		icon: Copy,
		page: 'duplicates',
		target: '[data-tour="page-duplicates"] .page-heading',
		placement: 'bottom'
	},
	{
		id: 'mounts',
		eyebrow: 'Mounts',
		title: 'A cloud drive with a letter',
		text:
			'Mount any source as a Windows drive letter and open it from Explorer or any app. Cloud writes show their real cache, upload and finish phases.',
		icon: HardDriveDownload,
		page: 'mounts',
		target: '[data-tour="page-mounts"] .page-heading',
		placement: 'bottom'
	},
	{
		id: 'transfers',
		eyebrow: 'Transfers',
		title: 'The full queue and history',
		text:
			'Every upload, download, copy and mount write lands here. Pause, resume, cancel or retry a job, and open the destination when it finishes.',
		icon: ArrowUpDown,
		page: 'transfers',
		target: '[data-tour="page-transfers"] .page-heading',
		placement: 'bottom'
	},
	{
		id: 'customize',
		eyebrow: 'Customize',
		title: 'Make the window yours',
		text:
			'Theme, accent, background, type, density, radius, motion and the floating transfer dock are all adjustable. Changes apply immediately and persist.',
		icon: Palette,
		page: 'customize',
		target: '[data-tour="page-customize"] .page-heading',
		placement: 'bottom'
	},
	{
		id: 'settings',
		eyebrow: 'Settings',
		title: 'Engine, browser and safety',
		text:
			'This section chooses the sign-in browser and profile. Below it you will find app lock, encryption vaults, backups, indexing and maintenance.',
		icon: Settings,
		page: 'settings',
		target: '[data-tour="settings-browsers"]',
		placement: 'right'
	},
	{
		id: 'add-source',
		eyebrow: 'Add location',
		title: 'One front door for everything',
		text:
			'Local folder or disk indexes in place. Cloud provider opens the full rclone catalogue. This is the same dialog as Ctrl+Shift+N and the sidebar button.',
		icon: MousePointer2,
		page: 'overview',
		target: '[data-tour="source-tabs"]',
		placement: 'bottom',
		setup: 'local'
	},
	{
		id: 'provider-grid',
		eyebrow: 'Providers',
		title: 'Pick any cloud backend',
		text:
			'Search by name, then filter by setup style. Terabox, Google Drive, Dropbox, OneDrive, MEGA, S3, WebDAV and dozens more run through the same auditable engine.',
		icon: Cloud,
		target: '[data-tour="provider-grid"]',
		placement: 'top',
		setup: 'cloud-list'
	},
	{
		id: 'provider-setup',
		eyebrow: 'Provider setup',
		title: 'The guide sits beside the form',
		text:
			'Every provider gets its own setup steps and limitations. Here Terabox uses a cookie session; Drive and MEGA use a browser OAuth token. Nothing is granted until you finish signing in.',
		icon: ShieldCheck,
		target: '[data-tour="provider-setup"] .provider-setup-head',
		placement: 'bottom',
		setup: 'cloud-terabox'
	},
	{
		id: 'browser-chooser',
		eyebrow: 'Sign-in browser',
		title: 'Only browsers you actually have',
		text:
			'CloudDock lists its own Chromium plus every installed PC browser it can verify. Pick CloudDock Browser or Chrome to continue. If a portable browser is missing, press Rescan or choose its .exe.',
		icon: Globe2,
		target: '[data-tour="browser-chooser"]',
		placement: 'top',
		setup: 'cloud-terabox',
		note:
			'Tokens are captured by CloudDock either way. Terabox in an external browser needs the ndus cookie pasted back, and Terabox in the built-in browser can import cookies directly.'
	},
	{
		id: 'ready',
		eyebrow: 'Ready',
		title: 'Start with one location',
		text:
			'Add a folder, a whole disk or a cloud account. Once it is indexed, Files, Search, Duplicates, Mounts and Transfers all work from the same local-first library.',
		icon: CheckCircle2,
		page: 'overview',
		target: '[data-tour="add-location"]',
		placement: 'right',
		note: 'Shortcuts: Ctrl+Shift+N adds a location, Ctrl+K searches, Ctrl+, opens Settings, Ctrl+1…8 changes page.'
	}
];

interface Spot {
	x: number;
	y: number;
	width: number;
	height: number;
}

interface TipPosition {
	left: number;
	top: number;
	width: number;
	placement: Placement;
}

function setupDetail(setup: TourSetup): { mode: 'local' | 'cloud'; providerId: string | null } {
	if (setup === 'local') return { mode: 'local', providerId: null };
	if (setup === 'cloud-terabox') return { mode: 'cloud', providerId: 'terabox' };
	return { mode: 'cloud', providerId: null };
}

function tellAddSource(setup: TourSetup) {
	window.dispatchEvent(
		new CustomEvent('clouddock:tour-setup', { detail: setupDetail(setup) })
	);
}

export function Tutorial() {
	const open = useApp((state) => state.tutorialOpen);
	const setOpen = useApp((state) => state.setTutorialOpen);
	const settings = useApp((state) => state.settings);
	const saveSettings = useApp((state) => state.saveSettings);
	const setPage = useApp((state) => state.setPage);
	const setAddSourceOpen = useApp((state) => state.setAddSourceOpen);
	const [index, setIndex] = useState(0);
	const [spot, setSpot] = useState<Spot | null>(null);
	const [tipHeight, setTipHeight] = useState(230);
	const openedAddSource = useRef(false);
	const tipRef = useRef<HTMLElement>(null);
	const step = STEPS[index];
	const last = index === STEPS.length - 1;

	const close = () => {
		setOpen(false);
		if (openedAddSource.current) {
			openedAddSource.current = false;
			setAddSourceOpen(false);
		}
		if (settings && !settings.tutorialSeen) void saveSettings({ tutorialSeen: true });
	};

	useEffect(() => {
		if (!open) return;
		setIndex(0);
		openedAddSource.current = false;
	}, [open]);

	// Move to the real page and, for the setup steps, open the real dialog.
	useEffect(() => {
		if (!open) return;
		let timer = 0;
		if (step.page) setPage(step.page);
		if (step.setup) {
			const state = useApp.getState();
			if (!state.addSourceOpen) {
				openedAddSource.current = true;
				state.setAddSourceOpen(true);
			}
			timer = window.setTimeout(() => {
				if (useApp.getState().addSourceOpen) tellAddSource(step.setup!);
			}, 240);
		}
		if (step.id === 'ready' && openedAddSource.current) {
			openedAddSource.current = false;
			setAddSourceOpen(false);
		}
		return () => window.clearTimeout(timer);
	}, [open, index, step, setPage, setAddSourceOpen]);

	// Follow the target through layout, scrolling, modal animations and window
	// resizes. A short retry window covers the dialog opening on a slower PC.
	useEffect(() => {
		if (!open) return;
		setSpot(null);
		if (!step.target) return;

		let cancelled = false;
		let timer = 0;
		let attempts = 0;
		let element: Element | null = null;
		let observer: ResizeObserver | null = null;

		const measure = () => {
			if (cancelled || !element) return;
			const rect = element.getBoundingClientRect();
			setSpot({
				x: rect.left,
				y: rect.top,
				width: rect.width,
				height: rect.height
			});
		};

		const find = () => {
			if (cancelled) return;
			element = document.querySelector(step.target!);
			if (element) {
				element.scrollIntoView({ block: 'center', inline: 'nearest' });
				requestAnimationFrame(measure);
				observer = new ResizeObserver(measure);
				observer.observe(element);
				return;
			}
			if (attempts++ < 45) timer = window.setTimeout(find, 80);
		};

		find();
		window.addEventListener('resize', measure);
		document.addEventListener('scroll', measure, true);
		return () => {
			cancelled = true;
			window.clearTimeout(timer);
			observer?.disconnect();
			window.removeEventListener('resize', measure);
			document.removeEventListener('scroll', measure, true);
		};
	}, [open, index, step]);

	useEffect(() => {
		if (!open) return;
		if (!tipRef.current) return;
		const node = tipRef.current;
		const update = () => setTipHeight(node.offsetHeight);
		update();
		const observer = new ResizeObserver(update);
		observer.observe(node);
		return () => observer.disconnect();
	}, [open, index, spot]);

	const position = useMemo<TipPosition>(() => {
		const width = Math.min(376, window.innerWidth - 28);
		const margin = 14;
		if (!spot) {
			return {
				left: Math.max(margin, (window.innerWidth - width) / 2),
				top: Math.max(margin, (window.innerHeight - tipHeight) / 2),
				width,
				placement: 'center'
			};
		}

		let placement: Placement = step.placement ?? 'bottom';
		if (!step.placement) {
			if (spot.x < 280 && spot.x + spot.width < 460) placement = 'right';
			else if (window.innerHeight - (spot.y + spot.height) > tipHeight + 40) placement = 'bottom';
			else if (spot.y > tipHeight + 40) placement = 'top';
			else placement = 'right';
		}

		const gap = 14;
		let left = spot.x + spot.width / 2 - width / 2;
		let top = spot.y + spot.height + gap;

		if (placement === 'top') top = spot.y - tipHeight - gap;
		if (placement === 'left') left = spot.x - width - gap;
		if (placement === 'right') left = spot.x + spot.width + gap;
		if (placement === 'center') {
			left = (window.innerWidth - width) / 2;
			top = (window.innerHeight - tipHeight) / 2;
		}

		left = Math.min(window.innerWidth - width - margin, Math.max(margin, left));
		top = Math.min(window.innerHeight - tipHeight - margin, Math.max(margin, top));
		if (placement === 'top' && spot.y - tipHeight - gap < margin) placement = 'bottom';
		if (placement === 'bottom' && top + tipHeight > window.innerHeight - margin) {
			placement = 'top';
			top = Math.max(margin, spot.y - tipHeight - gap);
		}

		return { left, top, width, placement };
	}, [spot, step.placement, tipHeight]);

	useEffect(() => {
		if (!open) return;
		const handler = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				close();
			}
			if (event.key === 'ArrowRight') {
				event.preventDefault();
				if (last) close();
				else setIndex((current) => Math.min(STEPS.length - 1, current + 1));
			}
			if (event.key === 'ArrowLeft') {
				event.preventDefault();
				setIndex((current) => Math.max(0, current - 1));
			}
		};
		window.addEventListener('keydown', handler);
		return () => window.removeEventListener('keydown', handler);
	}, [open, last, settings]);

	if (!open) return null;

	const StepIcon = step.icon;

	return (
		<div className="tour-layer" aria-live="polite">
			{spot ? (
				<div
					className="tour-spot"
					style={{
						left: spot.x - 4,
						top: spot.y - 4,
						width: spot.width + 8,
						height: spot.height + 8
					}}
				/>
			) : (
				<div className="tour-dim" />
			)}

			<section
				ref={tipRef}
				key={step.id}
				className={`tour-tip tour-${position.placement}`}
				style={{ left: position.left, top: position.top, width: position.width }}
				role="dialog"
				aria-label="CloudDock guided tour"
			>
				<header className="tour-head">
					<span className="tour-mark">
						<StepIcon size={17} />
					</span>
					<div className="tour-title">
						<span className="tour-eyebrow">
							{step.eyebrow} · {index + 1} of {STEPS.length}
						</span>
						<h3>{step.title}</h3>
					</div>
					<button className="icon-btn tiny tour-close" onClick={close} aria-label="Close tour">
						<X size={14} />
					</button>
				</header>

				<p className="tour-text">{step.text}</p>
				{step.note ? <p className="tour-note">{step.note}</p> : null}

				<div className="tour-dots" role="tablist" aria-label="Tour steps">
					{STEPS.map((item, stepIndex) => (
						<button
							key={item.id}
							role="tab"
							aria-selected={stepIndex === index}
							aria-label={`${stepIndex + 1}. ${item.title}`}
							title={`${stepIndex + 1}. ${item.title}`}
							className={`tour-dot ${stepIndex === index ? 'active' : ''} ${
								stepIndex < index ? 'done' : ''
							}`}
							onClick={() => setIndex(stepIndex)}
						>
							{stepIndex < index ? <Check size={9} /> : null}
						</button>
					))}
				</div>

				<footer className="tour-foot">
					<button className="link-btn tour-skip" onClick={close}>
						Skip tour
					</button>
					<div className="tour-foot-spacer" />
					<button
						className="btn ghost small"
						onClick={() => setIndex((current) => Math.max(0, current - 1))}
						disabled={index === 0}
					>
						<ChevronLeft size={13} /> Back
					</button>
					<button
						className="btn primary small"
						onClick={() => {
							if (last) close();
							else setIndex((current) => Math.min(STEPS.length - 1, current + 1));
						}}
					>
						{last ? (
							<>
								<CheckCircle2 size={13} /> Finish
							</>
						) : (
							<>
								Next <ChevronRight size={13} />
							</>
						)}
					</button>
				</footer>
			</section>
		</div>
	);
}
