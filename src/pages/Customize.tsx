import { useEffect, useRef, useState } from 'react';
import {
	Check,
	Contrast,
	Eye,
	Focus,
	Gauge,
	Grid3X3,
	Image as ImageIcon,
	LayoutPanelLeft,
	Monitor,
	Moon,
	Move,
	Palette,
	PanelRight,
	RotateCcw,
	Sidebar as SidebarIcon,
	SlidersHorizontal,
	Sparkles,
	Type
} from 'lucide-react';
import type { CardStyle, Density, Settings, ThemeId } from '@shared/types';
import { useApp } from '../store';
import { api } from '../lib/api';
import { Spinner, Toggle } from '../components/ui';

const DEFAULT_SETTINGS: Partial<Settings> = {
	accent: '#2499ff',
	theme: 'dark',
	density: 'cozy',
	radius: 8,
	fontFamily: "'Inter', 'Segoe UI Variable Text', 'Segoe UI', system-ui, -apple-system, sans-serif",
	fontSize: 14,
	fontSizeSmall: 12,
	fontSizeHeading: 20,
	fontSizeDisplay: 28,
	lineHeight: 1.5,
	letterSpacing: 0,
	fontWeight: 400,
	sidebarFontSize: 13,
	fileFontSize: 13,
	monoFont: "'Cascadia Code', 'JetBrains Mono', Consolas, ui-monospace, monospace",
	sidebarWidth: 248,
	inspectorWidth: 300,
	inspectorOpen: true,
	gridSize: 168,
	cardStyle: 'glass',
	topbarHeight: 52,
	contentWidth: 0,
	panelPadding: 16,
	rowHeight: 0,
	controlHeight: 0,
	borderWidth: 1,
	iconScale: 100,
	motionSpeed: 160,
	hoverLift: 2,
	panelOpacity: 100,
	panelBlur: 0,
	glowEffects: true,
	background: '',
	backgroundBlur: 0,
	backgroundOpacity: 100,
	backgroundDim: 0,
	backgroundFixed: true,
	backgroundPosition: 'center',
	backgroundSizeMode: 'cover',
	customCss: '',
	reduceMotion: false
};

const THEMES: { id: ThemeId; label: string; note: string; swatch: [string, string, string] }[] = [
	{ id: 'dark', label: 'Classic', note: 'The classic indigo-charcoal shell', swatch: ['#1b1b26', '#111119', '#2499ff'] },
	{ id: 'midnight', label: 'Midnight', note: 'Deep blue-black, high contrast', swatch: ['#0b0d14', '#070910', '#38bdf8'] },
	{ id: 'noir', label: 'Noir', note: 'Neutral graphite with no tint', swatch: ['#18181b', '#0f0f11', '#f4f4f5'] },
	{ id: 'slate', label: 'Slate', note: 'Cool blue-grey daylight tones', swatch: ['#1e293b', '#0f172a', '#38bdf8'] },
	{ id: 'nord', label: 'Nord', note: 'Arctic blues and muted frost', swatch: ['#2e3440', '#242933', '#88c0d0'] },
	{ id: 'mocha', label: 'Mocha', note: 'Warm cocoa and soft cream', swatch: ['#2a2320', '#1e1917', '#f5a97f'] },
	{ id: 'light', label: 'Daylight', note: 'Bright paper UI for sunny rooms', swatch: ['#f4f5f9', '#ffffff', '#2499ff'] }
];

const THEME_BASE: Record<ThemeId, string> = {
	dark: '#1b1b26',
	midnight: '#0b0d14',
	noir: '#18181b',
	slate: '#1e293b',
	nord: '#2e3440',
	mocha: '#2a2320',
	light: '#f4f5f9'
};

const ACCENTS = [
	'#2499ff',
	'#8b5cf6',
	'#22d3ee',
	'#34d399',
	'#f472b6',
	'#fb923c',
	'#eab308',
	'#f87171',
	'#a3e635',
	'#f5f5f5'
];

const FONTS = [
	{ label: 'Inter / system', value: "'Inter', 'Segoe UI Variable Text', 'Segoe UI', system-ui, -apple-system, sans-serif" },
	{ label: 'Segoe UI', value: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif" },
	{ label: 'Mono', value: "'Cascadia Code', 'JetBrains Mono', Consolas, ui-monospace, monospace" },
	{ label: 'Serif', value: "Georgia, 'Times New Roman', serif" },
	{ label: 'Rounded', value: "'Nunito', 'Segoe UI Variable Display', system-ui, sans-serif" }
];

const BACKGROUNDS = [
	{ label: 'None', value: '' },
	{ label: 'Aurora', value: 'radial-gradient(1200px 620px at 12% -10%, rgba(36,153,255,.22), transparent 60%), radial-gradient(900px 520px at 92% 8%, rgba(139,92,246,.16), transparent 62%)' },
	{ label: 'Ember', value: 'radial-gradient(1100px 600px at 10% 0%, rgba(251,146,60,.16), transparent 58%), radial-gradient(900px 600px at 100% 100%, rgba(244,114,182,.12), transparent 60%)' },
	{ label: 'Mint', value: 'radial-gradient(1000px 600px at 0% 0%, rgba(52,211,153,.16), transparent 60%), radial-gradient(900px 600px at 100% 100%, rgba(34,211,238,.12), transparent 62%)' },
	{ label: 'Grid', value: 'linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px)' }
];

const DENSITIES: { id: Density; label: string; note: string }[] = [
	{ id: 'compact', label: 'Compact', note: 'More rows, less air' },
	{ id: 'cozy', label: 'Cozy', note: 'The default balance' },
	{ id: 'comfortable', label: 'Comfortable', note: 'Roomy, touch friendly' }
];

const CARD_STYLES: { id: CardStyle; label: string; note: string }[] = [
	{ id: 'glass', label: 'Glass', note: 'Soft translucency and lift' },
	{ id: 'flat', label: 'Flat', note: 'Solid panels, crisp edges' }
];

/* ---------- contrast helpers ---------- */

function channel(value: number): number {
	const v = value / 255;
	return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
	const clean = hex.replace('#', '');
	const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
	const r = parseInt(full.slice(0, 2), 16);
	const g = parseInt(full.slice(2, 4), 16);
	const b = parseInt(full.slice(4, 6), 16);
	return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: string, b: string): number {
	const l1 = luminance(a);
	const l2 = luminance(b);
	return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function hexToHsl(hex: string): [number, number, number] {
	const clean = hex.replace('#', '');
	const r = parseInt(clean.slice(0, 2), 16) / 255;
	const g = parseInt(clean.slice(2, 4), 16) / 255;
	const b = parseInt(clean.slice(4, 6), 16) / 255;
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const l = (max + min) / 2;
	if (max === min) return [0, 0, l];
	const d = max - min;
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	let h = 0;
	if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
	else if (max === g) h = (b - r) / d + 2;
	else h = (r - g) / d + 4;
	return [h * 60, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
	const c = (1 - Math.abs(2 * l - 1)) * s;
	const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
	const m = l - c / 2;
	let r = 0;
	let g = 0;
	let b = 0;
	if (h < 60) [r, g, b] = [c, x, 0];
	else if (h < 120) [r, g, b] = [x, c, 0];
	else if (h < 180) [r, g, b] = [0, c, x];
	else if (h < 240) [r, g, b] = [0, x, c];
	else if (h < 300) [r, g, b] = [x, 0, c];
	else [r, g, b] = [c, 0, x];
	const to = (value: number) =>
		Math.max(0, Math.min(255, Math.round((value + m) * 255)))
			.toString(16)
			.padStart(2, '0');
	return `#${to(r)}${to(g)}${to(b)}`;
}

/** Nudge an accent until it is readable on the theme surface and on white. */
function readableAccent(accent: string, base: string): string {
	const [h, s, l] = hexToHsl(accent);
	const darkSurface = luminance(base) < 0.4;
	let best = accent;
	let bestScore = Infinity;
	for (let step = 0; step <= 40; step += 1) {
		const lightness = Math.max(0.12, Math.min(0.82, l + (step - 20) * 0.03));
		const candidate = hslToHex(h, Math.max(0.35, Math.min(1, s)), lightness);
		const onSurface = contrast(candidate, base);
		const onWhite = contrast(candidate, '#ffffff');
		const score = (onSurface < 3.2 ? (3.2 - onSurface) * 10 : 0) + (onWhite < 3 ? (3 - onWhite) * 10 : 0);
		if (score < bestScore) {
			bestScore = score;
			best = candidate;
		}
		if (darkSurface && onSurface >= 3.2 && onWhite >= 3) return candidate;
		if (!darkSurface && onSurface >= 3.2 && onWhite >= 3) return candidate;
	}
	return best;
}

function Slider({
	label,
	value,
	min,
	max,
	step = 1,
	unit,
	zeroLabel,
	onChange
}: {
	label: string;
	value: number;
	min: number;
	max: number;
	step?: number;
	unit?: string;
	zeroLabel?: string;
	onChange: (value: number) => void;
}) {
	return (
		<label className="customize-slider">
			<span className="customize-slider-head">
				<span>{label}</span>
				<strong>
					{value === 0 && zeroLabel ? zeroLabel : `${value}${unit ?? ''}`}
				</strong>
			</span>
			<input
				type="range"
				min={min}
				max={max}
				step={step}
				value={value}
				onChange={(event) => onChange(Number(event.target.value))}
			/>
			<span className="customize-slider-scale">
				<span>{min === 0 && zeroLabel ? zeroLabel : `${min}${unit ?? ''}`}</span>
				<span>
					{max}
					{unit ?? ''}
				</span>
			</span>
		</label>
	);
}

export function CustomizePage() {
	const settings = useApp((state) => state.settings);
	const saveSettings = useApp((state) => state.saveSettings);
	const pushToast = useApp((state) => state.pushToast);
	const [picking, setPicking] = useState(false);
	const pending = useRef<Partial<Settings>>({});
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(
		() => () => {
			if (timer.current) clearTimeout(timer.current);
		},
		[]
	);

	if (!settings) {
		return (
			<div className="page">
				<div className="page-heading">
					<div>
						<h2>Customize</h2>
						<p>Loading your palette…</p>
					</div>
				</div>
				<div className="panel settings-loading">
					<Spinner size={18} />
					<span>Reading settings…</span>
				</div>
			</div>
		);
	}

	// Range inputs fire continuously; paint immediately, then persist once the
	// drag settles so the pointer never waits on an IPC round-trip.
	const preview = (patch: Partial<Settings>) => {
		useApp.setState((state) =>
			state.settings ? { settings: { ...state.settings, ...patch } } : {}
		);
		pending.current = { ...pending.current, ...patch };
		if (timer.current) clearTimeout(timer.current);
		timer.current = setTimeout(() => {
			const next = pending.current;
			pending.current = {};
			void saveSettings(next);
		}, 120);
	};

	const set = (patch: Partial<Settings>) => {
		void saveSettings(patch);
	};

	const reset = () => {
		void saveSettings(DEFAULT_SETTINGS);
		pushToast('success', 'Appearance reset to CloudDock defaults');
	};

	const pickBackground = async () => {
		setPicking(true);
		try {
			const file = await api.settings.pickFile([
				{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'] }
			]);
			if (!file) return;
			const url = `url("${file.replace(/\\/g, '/').replace(/"/g, '%22')}")`;
			set({ background: url });
			pushToast('success', 'Background image applied');
		} catch {
			pushToast('error', 'Could not read that image.');
		} finally {
			setPicking(false);
		}
	};

	const base = THEME_BASE[settings.theme] ?? THEME_BASE.dark;
	const onSurface = contrast(settings.accent, base);
	const onWhite = contrast(settings.accent, '#ffffff');
	const contrastOk = onSurface >= 3 && onWhite >= 3;
	const fixContrast = () => {
		const fixed = readableAccent(settings.accent, base);
		void saveSettings({ accent: fixed });
		pushToast('success', `Accent adjusted to ${fixed.toUpperCase()} for readable contrast`);
	};

	return (
		<div className="page customize-page" data-tour="page-customize">
			<div className="page-heading">
				<div>
					<h2>Customize</h2>
					<p>Every token is yours: palette, type, density, layout, background and raw CSS.</p>
				</div>
				<div className="heading-actions">
					<button className="btn ghost" onClick={reset}>
						<RotateCcw size={15} /> Reset appearance
					</button>
				</div>
			</div>

			<div className="customize-grid">
				<section className="panel customize-card span-2">
					<div className="customize-card-head">
						<span className="settings-icon violet">
							<Moon size={18} />
						</span>
						<div>
							<h3>Theme</h3>
							<p>Complete palettes, not just an accent swap. Changes apply instantly.</p>
						</div>
						<span className="badge">{THEMES.find((theme) => theme.id === settings.theme)?.label}</span>
					</div>
					<div className="theme-grid">
						{THEMES.map((theme) => (
							<button
								key={theme.id}
								className={`theme-card ${settings.theme === theme.id ? 'active' : ''}`}
								onClick={() => set({ theme: theme.id })}
							>
								<span className="theme-preview" style={{ background: theme.swatch[0] }}>
									<span className="theme-preview-side" style={{ background: theme.swatch[1] }} />
									<span className="theme-preview-body">
										<span className="theme-preview-line" style={{ background: theme.swatch[2] }} />
										<span className="theme-preview-line faint" />
										<span className="theme-preview-line faint short" />
										<span className="theme-preview-chip" style={{ background: theme.swatch[2] }} />
									</span>
								</span>
								<span className="theme-card-copy">
									<strong>
										{theme.label}
										{settings.theme === theme.id ? <Check size={13} /> : null}
									</strong>
									<small>{theme.note}</small>
								</span>
							</button>
						))}
					</div>
					<div className="customize-row">
						<div className="customize-row-copy">
							<strong>Accent colour</strong>
							<span>Used for selection, focus rings, links and progress.</span>
						</div>
						<div className="accent-controls">
							<label className="accent-picker">
								<input
									type="color"
									value={settings.accent}
									onChange={(event) => preview({ accent: event.target.value })}
								/>
								<code>{settings.accent.toUpperCase()}</code>
							</label>
							<div className="accent-row">
								{ACCENTS.map((color) => (
									<button
										key={color}
										className={`accent-swatch ${settings.accent.toLowerCase() === color ? 'active' : ''}`}
										style={{ background: color }}
										onClick={() => set({ accent: color })}
										aria-label={`Accent ${color}`}
									>
										{settings.accent.toLowerCase() === color ? <Check size={14} /> : null}
									</button>
								))}
							</div>
						</div>
					</div>
					<div className={`contrast-check ${contrastOk ? 'ok' : 'warn'}`}>
						<Contrast size={15} />
						<div>
							<strong>
								{contrastOk ? 'Contrast looks good' : 'Accent may disappear into the background'}
							</strong>
							<span>
								Accent on {THEMES.find((theme) => theme.id === settings.theme)?.label ?? 'theme'} surface:{' '}
								{onSurface.toFixed(1)}:1 · on white controls: {onWhite.toFixed(1)}:1. Aim for 3:1 or higher.
							</span>
						</div>
						{!contrastOk ? (
							<button className="btn ghost small" onClick={fixContrast}>
								<Focus size={13} /> Fix accent
							</button>
						) : null}
					</div>
				</section>

				<section className="panel customize-card">
					<div className="customize-card-head">
						<span className="settings-icon cyan">
							<Type size={18} />
						</span>
						<div>
							<h3>Typography</h3>
							<p>Families, sizes, weight and rhythm down to the file list.</p>
						</div>
					</div>
					<div className="customize-stack">
						<label className="field">
							<span>Font family</span>
							<select
								className="select"
								value={FONTS.some((font) => font.value === settings.fontFamily) ? settings.fontFamily : 'custom'}
								onChange={(event) => {
									if (event.target.value !== 'custom') set({ fontFamily: event.target.value });
								}}
							>
								{FONTS.map((font) => (
									<option key={font.label} value={font.value}>
										{font.label}
									</option>
								))}
								<option value="custom">Custom (edit below)</option>
							</select>
						</label>
						<label className="field">
							<span>Custom font stack</span>
							<input
								value={settings.fontFamily}
								onChange={(event) => preview({ fontFamily: event.target.value })}
								spellCheck={false}
							/>
							<small>Any CSS font-family list. Installed fonts only.</small>
						</label>
						<label className="field">
							<span>Monospace font stack</span>
							<input
								value={settings.monoFont}
								onChange={(event) => preview({ monoFont: event.target.value })}
								spellCheck={false}
							/>
						</label>
						<Slider
							label="Base font size"
							value={settings.fontSize}
							min={11}
							max={20}
							unit="px"
							onChange={(value) => preview({ fontSize: value })}
						/>
						<Slider
							label="Small text"
							value={settings.fontSizeSmall}
							min={9}
							max={18}
							unit="px"
							onChange={(value) => preview({ fontSizeSmall: value })}
						/>
						<Slider
							label="Headings"
							value={settings.fontSizeHeading}
							min={14}
							max={36}
							unit="px"
							onChange={(value) => preview({ fontSizeHeading: value })}
						/>
						<Slider
							label="Display titles"
							value={settings.fontSizeDisplay}
							min={18}
							max={56}
							unit="px"
							onChange={(value) => preview({ fontSizeDisplay: value })}
						/>
						<Slider
							label="Sidebar text"
							value={settings.sidebarFontSize}
							min={10}
							max={18}
							unit="px"
							onChange={(value) => preview({ sidebarFontSize: value })}
						/>
						<Slider
							label="File name text"
							value={settings.fileFontSize}
							min={10}
							max={20}
							unit="px"
							onChange={(value) => preview({ fileFontSize: value })}
						/>
						<Slider
							label="Line height"
							value={settings.lineHeight}
							min={1}
							max={2.2}
							step={0.05}
							onChange={(value) => preview({ lineHeight: value })}
						/>
						<Slider
							label="Letter spacing"
							value={settings.letterSpacing}
							min={-1}
							max={3}
							step={0.1}
							unit="px"
							onChange={(value) => preview({ letterSpacing: value })}
						/>
						<Slider
							label="Font weight"
							value={settings.fontWeight}
							min={300}
							max={800}
							step={50}
							onChange={(value) => preview({ fontWeight: value })}
						/>
					</div>
				</section>

				<section className="panel customize-card">
					<div className="customize-card-head">
						<span className="settings-icon pink">
							<LayoutPanelLeft size={18} />
						</span>
						<div>
							<h3>Density &amp; shape</h3>
							<p>Row height, corner radius and panel material.</p>
						</div>
					</div>
					<div className="customize-stack">
						<div className="customize-label">Density</div>
						<div className="option-row">
							{DENSITIES.map((density) => (
								<button
									key={density.id}
									className={`option-tile ${settings.density === density.id ? 'active' : ''}`}
									onClick={() => set({ density: density.id })}
								>
									<strong>{density.label}</strong>
									<small>{density.note}</small>
								</button>
							))}
						</div>
						<div className="customize-label">Panel style</div>
						<div className="option-row">
							{CARD_STYLES.map((style) => (
								<button
									key={style.id}
									className={`option-tile ${settings.cardStyle === style.id ? 'active' : ''}`}
									onClick={() => set({ cardStyle: style.id })}
								>
									<strong>{style.label}</strong>
									<small>{style.note}</small>
								</button>
							))}
						</div>
						<Slider
							label="Corner radius"
							value={settings.radius}
							min={0}
							max={32}
							unit="px"
							onChange={(value) => preview({ radius: value })}
						/>
						<Slider
							label="Row height"
							value={settings.rowHeight}
							min={0}
							max={56}
							unit="px"
							zeroLabel="Auto"
							onChange={(value) => preview({ rowHeight: value })}
						/>
						<Slider
							label="Control height"
							value={settings.controlHeight}
							min={0}
							max={52}
							unit="px"
							zeroLabel="Auto"
							onChange={(value) => preview({ controlHeight: value })}
						/>
						<Slider
							label="Border width"
							value={settings.borderWidth}
							min={0}
							max={4}
							unit="px"
							onChange={(value) => preview({ borderWidth: value })}
						/>
						<Slider
							label="Icon scale"
							value={settings.iconScale}
							min={70}
							max={150}
							unit="%"
							onChange={(value) => preview({ iconScale: value })}
						/>
					</div>
				</section>

				<section className="panel customize-card">
					<div className="customize-card-head">
						<span className="settings-icon amber">
							<SidebarIcon size={18} />
						</span>
						<div>
							<h3>Layout</h3>
							<p>Sidebar, inspector and content width.</p>
						</div>
					</div>
					<div className="customize-stack">
						<Slider
							label="Sidebar width"
							value={settings.sidebarWidth}
							min={190}
							max={440}
							unit="px"
							onChange={(value) => preview({ sidebarWidth: value })}
						/>
						<Slider
							label="Inspector width"
							value={settings.inspectorWidth}
							min={230}
							max={600}
							unit="px"
							onChange={(value) => preview({ inspectorWidth: value })}
						/>
						<Slider
							label="Grid tile size"
							value={settings.gridSize}
							min={90}
							max={360}
							unit="px"
							onChange={(value) => preview({ gridSize: value })}
						/>
						<Slider
							label="Top bar height"
							value={settings.topbarHeight}
							min={40}
							max={92}
							unit="px"
							onChange={(value) => preview({ topbarHeight: value })}
						/>
						<Slider
							label="Content max width"
							value={settings.contentWidth}
							min={0}
							max={2200}
							step={20}
							unit="px"
							onChange={(value) => preview({ contentWidth: value })}
						/>
						<Slider
							label="Panel padding"
							value={settings.panelPadding}
							min={8}
							max={36}
							unit="px"
							onChange={(value) => preview({ panelPadding: value })}
						/>
						<div className="customize-row compact-row">
							<div className="customize-row-copy">
								<strong>File inspector</strong>
								<span>Show the details panel beside the file browser.</span>
							</div>
							<Toggle checked={settings.inspectorOpen} onChange={(value) => set({ inspectorOpen: value })} />
						</div>
					</div>
				</section>

				<section className="panel customize-card">
					<div className="customize-card-head">
						<span className="settings-icon green">
							<ImageIcon size={18} />
						</span>
						<div>
							<h3>Background</h3>
							<p>A gradient, image or pattern behind the whole workspace.</p>
						</div>
					</div>
					<div className="customize-stack">
						<div className="background-row">
							{BACKGROUNDS.map((item) => (
								<button
									key={item.label}
									className={`background-tile ${settings.background === item.value ? 'active' : ''}`}
									style={{ background: item.value || 'var(--app-box)' }}
									onClick={() => set({ background: item.value })}
								>
									<span>{item.label}</span>
								</button>
							))}
						</div>
						<label className="field">
							<span>CSS background value</span>
							<textarea
								rows={3}
								value={settings.background}
								onChange={(event) => preview({ background: event.target.value })}
								placeholder='e.g. url("C:/Pictures/wallpaper.jpg") or linear-gradient(...)'
								spellCheck={false}
							/>
							<small>Accepts any CSS background: gradient, URL, colour or pattern.</small>
						</label>
						<button className="btn ghost" onClick={pickBackground} disabled={picking}>
							{picking ? <Spinner size={14} /> : <ImageIcon size={15} />} Choose an image…
						</button>
						<Slider
							label="Background blur"
							value={settings.backgroundBlur}
							min={0}
							max={40}
							unit="px"
							onChange={(value) => preview({ backgroundBlur: value })}
						/>
						<Slider
							label="Background opacity"
							value={settings.backgroundOpacity}
							min={0}
							max={100}
							unit="%"
							onChange={(value) => preview({ backgroundOpacity: value })}
						/>
						<Slider
							label="Dark overlay"
							value={settings.backgroundDim}
							min={0}
							max={95}
							unit="%"
							onChange={(value) => preview({ backgroundDim: value })}
						/>
						<div className="customize-grid-inner">
							<label className="mini-field">
								<span>Position</span>
								<select
									value={settings.backgroundPosition}
									onChange={(event) => set({ backgroundPosition: event.target.value })}
								>
									{['center', 'top', 'bottom', 'left', 'right', 'top left', 'top right', 'bottom left', 'bottom right'].map(
										(value) => (
											<option key={value} value={value}>
												{value}
											</option>
										)
									)}
								</select>
							</label>
							<label className="mini-field">
								<span>Scale</span>
								<select
									value={settings.backgroundSizeMode}
									onChange={(event) =>
										set({ backgroundSizeMode: event.target.value as Settings['backgroundSizeMode'] })
									}
								>
									<option value="cover">Cover</option>
									<option value="contain">Contain</option>
									<option value="auto">Original size</option>
									<option value="tile">Tile</option>
								</select>
							</label>
						</div>
						<label className="check-row compact">
							<input
								type="checkbox"
								checked={settings.backgroundFixed}
								onChange={(event) => set({ backgroundFixed: event.target.checked })}
							/>
							<span>Keep the background fixed while content scrolls</span>
						</label>
					</div>
				</section>

				<section className="panel customize-card">
					<div className="customize-card-head">
						<span className="settings-icon violet">
							<Gauge size={18} />
						</span>
						<div>
							<h3>Motion &amp; effects</h3>
							<p>Speed, lift, transparency and panel blur.</p>
						</div>
					</div>
					<div className="customize-stack">
						<div className="customize-row compact-row">
							<div className="customize-row-copy">
								<strong>Reduce motion</strong>
								<span>Disable transitions, hover lifts and animated spinners.</span>
							</div>
							<Toggle checked={settings.reduceMotion} onChange={(value) => set({ reduceMotion: value })} />
						</div>
						<div className="customize-row compact-row">
							<div className="customize-row-copy">
								<strong>Glow effects</strong>
								<span>Accent halos around active controls and focus rings.</span>
							</div>
							<Toggle checked={settings.glowEffects} onChange={(value) => set({ glowEffects: value })} />
						</div>
						<Slider
							label="Transition speed"
							value={settings.motionSpeed}
							min={0}
							max={200}
							unit="ms"
							onChange={(value) => preview({ motionSpeed: value })}
						/>
						<Slider
							label="Hover lift"
							value={settings.hoverLift}
							min={0}
							max={10}
							unit="px"
							onChange={(value) => preview({ hoverLift: value })}
						/>
						<Slider
							label="Panel opacity"
							value={settings.panelOpacity}
							min={40}
							max={100}
							unit="%"
							onChange={(value) => preview({ panelOpacity: value })}
						/>
						<Slider
							label="Panel blur"
							value={settings.panelBlur}
							min={0}
							max={40}
							unit="px"
							onChange={(value) => preview({ panelBlur: value })}
						/>
						<div className="customize-preview-strip">
							<span className="preview-dot" />
							<span className="preview-line" />
							<span className="preview-line short" />
							<span className="preview-pill">Preview</span>
						</div>
						<p className="form-note">
							The preview strip uses the current accent, radius and density tokens, so you can judge the feel before
							you close this page.
						</p>
					</div>
				</section>

				<section className="panel customize-card">
					<div className="customize-card-head">
						<span className="settings-icon cyan">
							<Move size={18} />
						</span>
						<div>
							<h3>Floating transfers</h3>
							<p>The dock that follows you across every page and stays on top while minimized.</p>
						</div>
					</div>
					<div className="customize-stack">
						<div className="customize-row compact-row">
							<div className="customize-row-copy">
								<strong>Show floating transfers</strong>
								<span>Appears whenever something is queued or running.</span>
							</div>
							<Toggle checked={settings.floatingTransfers} onChange={(value) => set({ floatingTransfers: value })} />
						</div>
						<Slider
							label="Progress ball size"
							value={settings.floatingSize}
							min={70}
							max={160}
							unit="px"
							onChange={(value) => preview({ floatingSize: value })}
						/>
						<Slider
							label="Dock opacity"
							value={settings.floatingOpacity}
							min={40}
							max={100}
							unit="%"
							onChange={(value) => preview({ floatingOpacity: value })}
						/>
						<label className="field">
							<span>Dock accent</span>
							<div className="accent-picker inline">
								<input
									type="color"
									value={settings.floatingColor || settings.accent}
									onChange={(event) => preview({ floatingColor: event.target.value })}
								/>
								<code>{(settings.floatingColor || settings.accent).toUpperCase()}</code>
								<button className="link-btn" onClick={() => set({ floatingColor: '' })}>
									Use accent
								</button>
							</div>
						</label>
						<div className="customize-grid-inner">
							<label className="check-row compact">
								<input
									type="checkbox"
									checked={settings.floatingShowSpeed}
									onChange={(event) => set({ floatingShowSpeed: event.target.checked })}
								/>
								<span>Show speed</span>
							</label>
							<label className="check-row compact">
								<input
									type="checkbox"
									checked={settings.floatingShowEta}
									onChange={(event) => set({ floatingShowEta: event.target.checked })}
								/>
								<span>Show time left</span>
							</label>
							<label className="check-row compact">
								<input
									type="checkbox"
									checked={settings.floatingShowFiles}
									onChange={(event) => set({ floatingShowFiles: event.target.checked })}
								/>
								<span>Show file counts</span>
							</label>
							<label className="check-row compact">
								<input
									type="checkbox"
									checked={settings.floatingAutoHide}
									onChange={(event) => set({ floatingAutoHide: event.target.checked })}
								/>
								<span>Auto-hide when the queue is empty</span>
							</label>
						</div>
						<button
							className="btn ghost small"
							onClick={() =>
								set({
									floatingX: -1,
									floatingY: -1,
									floatingScreenX: -1,
									floatingScreenY: -1,
									floatingMinimized: false
								})
							}
						>
							<RotateCcw size={13} /> Reset dock position
						</button>
					</div>
				</section>

				<section className="panel customize-card span-2">
					<div className="customize-card-head">
						<span className="settings-icon amber">
							<Eye size={18} />
						</span>
						<div>
							<h3>Readability guard</h3>
							<p>Keep text and controls legible on any wallpaper or theme.</p>
						</div>
						<span className={`badge ${contrastOk ? 'green' : 'amber'}`}>{contrastOk ? 'Readable' : 'Needs attention'}</span>
					</div>
					<div className="customize-stack">
						<div className="contrast-preview">
							<span className="contrast-chip primary">Primary</span>
							<span className="contrast-chip subtle">Secondary</span>
							<span className="contrast-chip outline">Outline</span>
							<span className="contrast-chip danger">Danger</span>
						</div>
						<div className="customize-grid-inner">
							<Slider
								label="Border width"
								value={settings.borderWidth}
								min={0}
								max={4}
								unit="px"
								onChange={(value) => preview({ borderWidth: value })}
							/>
							<Slider
								label="Panel opacity"
								value={settings.panelOpacity}
								min={40}
								max={100}
								unit="%"
								onChange={(value) => preview({ panelOpacity: value })}
							/>
						</div>
						<p className="form-note">
							When the accent sits too close to the theme surface, CloudDock warns here and can nudge it to a
							readable lightness. Custom CSS can still override everything below.
						</p>
					</div>
				</section>

				<section className="panel customize-card span-2">
					<div className="customize-card-head">
						<span className="settings-icon cyan">
							<Sparkles size={18} />
						</span>
						<div>
							<h3>Custom CSS</h3>
							<p>Last word on every pixel. Selectors use the CloudDock token names.</p>
						</div>
						<span className="badge">{(settings.customCss.match(/\{/g) ?? []).length} rules</span>
					</div>
					<div className="customize-stack">
						<textarea
							className="custom-css-editor"
							rows={10}
							value={settings.customCss}
							onChange={(event) => preview({ customCss: event.target.value })}
							placeholder={`.sidebar {\n  background: #0d0d14;\n}\n.file-card {\n  border-color: var(--accent);\n}`}
							spellCheck={false}
						/>
						<div className="customize-css-help">
							<code>--accent</code>
							<code>--app</code>
							<code>--sidebar</code>
							<code>--app-box</code>
							<code>--ink</code>
							<code>--radius</code>
							<code>--font-size</code>
							<code>--line-height</code>
							<code>--panel-opacity</code>
							<code>--bg-blur</code>
							<span>are all live variables.</span>
						</div>
					</div>
				</section>
			</div>

			<div className="customize-footer">
				<Monitor size={15} />
				<span>
					Layout tokens are stored in <code>CloudDockData/config.json</code> and travel with your portable profile.
					Use <strong>Settings → Backup</strong> to move them to another PC.
				</span>
				<PanelRight size={15} />
				<Grid3X3 size={15} />
				<Palette size={15} />
			</div>
		</div>
	);
}
