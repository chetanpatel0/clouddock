import { useEffect, useMemo, useRef, useState } from 'react';
import {
	CalendarClock,
	ChevronDown,
	Copy,
	Eye,
	Filter,
	FolderOpen,
	Layers,
	ListFilter,
	Search,
	SlidersHorizontal,
	X
} from 'lucide-react';
import type { FileKind, SearchFilters, SearchNameMode, SearchResult, SearchSort } from '@shared/types';
import { useApp } from '../store';
import { api, errorMessage } from '../lib/api';
import { formatBytes, formatDate, kindLabel } from '../lib/format';
import { EmptyState, Spinner } from '../components/ui';
import { FileGlyph, KindDot } from '../components/visuals';

const KINDS: { id: FileKind; label: string }[] = [
	{ id: 'image', label: 'Images' },
	{ id: 'video', label: 'Video' },
	{ id: 'audio', label: 'Audio' },
	{ id: 'document', label: 'Documents' },
	{ id: 'archive', label: 'Archives' },
	{ id: 'code', label: 'Code' },
	{ id: 'other', label: 'Other' }
];

const SIZES: { label: string; min?: number; max?: number }[] = [
	{ label: 'Any size' },
	{ label: 'Under 1 MB', max: 1024 ** 2 },
	{ label: '1–50 MB', min: 1024 ** 2, max: 50 * 1024 ** 2 },
	{ label: '50–500 MB', min: 50 * 1024 ** 2, max: 500 * 1024 ** 2 },
	{ label: 'Over 500 MB', min: 500 * 1024 ** 2 }
];

const AGES: { label: string; days?: number }[] = [
	{ label: 'Any time' },
	{ label: 'Last 24 hours', days: 1 },
	{ label: 'Last 7 days', days: 7 },
	{ label: 'Last 30 days', days: 30 },
	{ label: 'Last 90 days', days: 90 },
	{ label: 'Last year', days: 365 },
	{ label: 'Older than a year', days: -365 }
];

const NAME_MODES: { id: SearchNameMode; label: string; hint: string }[] = [
	{ id: 'contains', label: 'Contains', hint: 'Anywhere in the name' },
	{ id: 'startsWith', label: 'Starts with', hint: 'Prefix match' },
	{ id: 'endsWith', label: 'Ends with', hint: 'Suffix and extension match' },
	{ id: 'exact', label: 'Exact', hint: 'Whole name must match' },
	{ id: 'regex', label: 'Regex', hint: 'JavaScript regular expression' }
];

const SORTS: { id: SearchSort; label: string }[] = [
	{ id: 'relevance', label: 'Relevance' },
	{ id: 'name', label: 'Name' },
	{ id: 'size', label: 'Size' },
	{ id: 'modified', label: 'Modified' },
	{ id: 'source', label: 'Source' }
];

function parseList(value: string): string[] {
	return value
		.split(/[,\s]+/)
		.map((item) => item.trim().replace(/^\./, '').toLowerCase())
		.filter(Boolean)
		.slice(0, 100);
}

function dateStart(value: string): number | undefined {
	if (!value) return undefined;
	const time = new Date(`${value}T00:00:00`).getTime();
	return Number.isFinite(time) ? time : undefined;
}

function dateEnd(value: string): number | undefined {
	if (!value) return undefined;
	const time = new Date(`${value}T23:59:59.999`).getTime();
	return Number.isFinite(time) ? time : undefined;
}

export function SearchPage() {
	const sources = useApp((state) => state.sources);
	const query = useApp((state) => state.searchQuery);
	const setQuery = useApp((state) => state.setSearchQuery);
	const setPreview = useApp((state) => state.setPreview);
	const openSource = useApp((state) => state.openSource);
	const pushToast = useApp((state) => state.pushToast);
	const stats = useApp((state) => state.stats);

	const [results, setResults] = useState<SearchResult[]>([]);
	const [loading, setLoading] = useState(false);
	const [sourceIds, setSourceIds] = useState<string[]>([]);
	const [kinds, setKinds] = useState<FileKind[]>([]);
	const [sizeIndex, setSizeIndex] = useState(0);
	const [ageIndex, setAgeIndex] = useState(0);
	const [customMin, setCustomMin] = useState('');
	const [customMax, setCustomMax] = useState('');
	const [after, setAfter] = useState('');
	const [before, setBefore] = useState('');
	const [nameMode, setNameMode] = useState<SearchNameMode>('contains');
	const [caseSensitive, setCaseSensitive] = useState(false);
	const [matchPath, setMatchPath] = useState(false);
	const [pathContains, setPathContains] = useState('');
	const [pathExcludes, setPathExcludes] = useState('');
	const [extensions, setExtensions] = useState('');
	const [excludeExtensions, setExcludeExtensions] = useState('');
	const [includeDirs, setIncludeDirs] = useState(false);
	const [dirsOnly, setDirsOnly] = useState(false);
	const [minDepth, setMinDepth] = useState('');
	const [maxDepth, setMaxDepth] = useState('');
	const [includeHidden, setIncludeHidden] = useState(false);
	const [sort, setSort] = useState<SearchSort>('relevance');
	const [limit, setLimit] = useState(300);
	const [grouped, setGrouped] = useState(true);
	const [showFilters, setShowFilters] = useState(false);
	const [elapsed, setElapsed] = useState(0);
	const inputRef = useRef<HTMLInputElement>(null);

	const filters = useMemo<SearchFilters>(() => {
		const size = SIZES[sizeIndex];
		const minCustom = Number(customMin);
		const maxCustom = Number(customMax);
		const age = AGES[ageIndex];
		let modifiedAfter = dateStart(after);
		let modifiedBefore = dateEnd(before);
		if (age.days && age.days > 0) modifiedAfter = Date.now() - age.days * 86400_000;
		if (age.days && age.days < 0) modifiedBefore = Date.now() + age.days * 86400_000;
		return {
			sourceIds: sourceIds.length ? sourceIds : undefined,
			kinds: kinds.length ? kinds : undefined,
			minSize: Number.isFinite(minCustom) && customMin ? Math.round(minCustom * 1024 ** 2) : size.min,
			maxSize: Number.isFinite(maxCustom) && customMax ? Math.round(maxCustom * 1024 ** 2) : size.max,
			modifiedAfter,
			modifiedBefore,
			nameMode,
			caseSensitive,
			searchPath: matchPath,
			pathContains: pathContains.trim() || undefined,
			pathExcludes: pathExcludes.trim() || undefined,
			extensions: parseList(extensions).length ? parseList(extensions) : undefined,
			excludeExtensions: parseList(excludeExtensions).length ? parseList(excludeExtensions) : undefined,
			includeDirs,
			dirsOnly,
			minDepth: minDepth === '' ? undefined : Math.max(0, Number(minDepth)),
			maxDepth: maxDepth === '' ? undefined : Math.max(0, Number(maxDepth)),
			includeHiddenSources: includeHidden,
			sort,
			limit
		};
	}, [
		sourceIds,
		kinds,
		sizeIndex,
		ageIndex,
		customMin,
		customMax,
		after,
		before,
		nameMode,
		caseSensitive,
		matchPath,
		pathContains,
		pathExcludes,
		extensions,
		excludeExtensions,
		includeDirs,
		dirsOnly,
		minDepth,
		maxDepth,
		includeHidden,
		sort,
		limit
	]);

	const activeFilters =
		(kinds.length > 0 ? 1 : 0) +
		(sizeIndex > 0 || customMin || customMax ? 1 : 0) +
		(ageIndex > 0 || after || before ? 1 : 0) +
		(sourceIds.length > 0 ? 1 : 0) +
		(nameMode !== 'contains' || caseSensitive || matchPath ? 1 : 0) +
		(pathContains || pathExcludes ? 1 : 0) +
		(extensions || excludeExtensions ? 1 : 0) +
		(includeDirs || dirsOnly || minDepth !== '' || maxDepth !== '' ? 1 : 0) +
		(includeHidden ? 1 : 0) +
		(sort !== 'relevance' ? 1 : 0);

	useEffect(() => {
		inputRef.current?.focus();
	}, []);

	useEffect(() => {
		const timer = setTimeout(() => {
			setLoading(true);
			const started = performance.now();
			api.files
				.search(query, filters)
				.then((items) => setResults(items))
				.catch((error) => pushToast('error', errorMessage(error)))
				.finally(() => {
					setElapsed(performance.now() - started);
					setLoading(false);
				});
		}, 140);
		return () => clearTimeout(timer);
	}, [query, filters, stats?.files]);

	const groupedResults = useMemo(() => {
		const map = new Map<FileKind, SearchResult[]>();
		for (const result of results) {
			const list = map.get(result.kind) ?? [];
			list.push(result);
			map.set(result.kind, list);
		}
		return [...map.entries()].sort((a, b) => b[1].length - a[1].length);
	}, [results]);

	const totalSize = results.reduce((sum, result) => sum + result.size, 0);
	const indexedSources = sources.filter((source) => !source.hidden || includeHidden);

	const toggleKind = (kind: FileKind) => {
		setKinds((current) =>
			current.includes(kind) ? current.filter((item) => item !== kind) : [...current, kind]
		);
	};

	const toggleSource = (id: string) => {
		setSourceIds((current) =>
			current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
		);
	};

	const clearFilters = () => {
		setKinds([]);
		setSizeIndex(0);
		setAgeIndex(0);
		setCustomMin('');
		setCustomMax('');
		setAfter('');
		setBefore('');
		setSourceIds([]);
		setNameMode('contains');
		setCaseSensitive(false);
		setMatchPath(false);
		setPathContains('');
		setPathExcludes('');
		setExtensions('');
		setExcludeExtensions('');
		setIncludeDirs(false);
		setDirsOnly(false);
		setMinDepth('');
		setMaxDepth('');
		setIncludeHidden(false);
		setSort('relevance');
		setLimit(300);
	};

	const openResultFolder = (item: SearchResult) => {
		openSource(item.sourceId);
		const parent = item.isDir
			? item.path
			: item.path.includes('/')
				? item.path.slice(0, item.path.lastIndexOf('/'))
				: '';
		setTimeout(() => useApp.getState().setPath(parent), 60);
	};

	const previewResult = (item: SearchResult) => {
		if (item.isDir) {
			openResultFolder(item);
			return;
		}
		setPreview({ sourceId: item.sourceId, path: item.path, name: item.name });
	};

	const copyResultPath = async (item: SearchResult) => {
		const source = sources.find((entry) => entry.id === item.sourceId);
		const full = source
			? source.kind === 'local'
				? `${source.root}\\${item.path.replace(/\//g, '\\')}`
				: `${source.root}/${item.path}`
			: item.path;
		await navigator.clipboard.writeText(full);
		pushToast('success', 'Path copied');
	};

	if (sources.length === 0) {
		return (
			<div className="page" data-tour="page-search">
				<div className="page-heading">
					<div>
						<h2>Search</h2>
						<p>One index across every drive, folder and cloud account.</p>
					</div>
				</div>
				<EmptyState
					icon={<Search size={30} />}
					title="Nothing to search yet"
					description="Add a source and index it, then every file name and path becomes searchable from here."
				/>
			</div>
		);
	}

	const renderRow = (item: SearchResult) => (
		<div
			key={`${item.sourceId}:${item.path}`}
			className="result-row"
			onDoubleClick={() => previewResult(item)}
		>
			<FileGlyph ext={item.ext} size={18} isDir={item.isDir} />
			<div className="result-main">
				<strong>{highlight(item.name, query)}</strong>
				<span className="result-path">{highlight(item.path, query)}</span>
			</div>
			<span className="result-source" title={item.sourceName}>
				{item.sourceName}
			</span>
			<span className="result-size mono">{item.isDir ? '—' : formatBytes(item.size)}</span>
			<span className="result-date">{formatDate(item.modified)}</span>
			<div className="result-actions">
				<button className="icon-btn tiny" title={item.isDir ? 'Open folder' : 'Preview'} onClick={() => previewResult(item)}>
					<Eye size={14} />
				</button>
				<button className="icon-btn tiny" title="Open source folder" onClick={() => openResultFolder(item)}>
					<FolderOpen size={14} />
				</button>
				<button className="icon-btn tiny" title="Copy path" onClick={() => void copyResultPath(item)}>
					<Copy size={14} />
				</button>
			</div>
		</div>
	);

	return (
		<div className="page search-page" data-tour="page-search">
			<div className="search-hero">
				<div className="search-input-wrap">
					<Search size={20} />
					<input
						ref={inputRef}
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						placeholder="Search file names and paths across selected drives…"
						spellCheck={false}
						autoComplete="off"
					/>
					{query ? (
						<button className="icon-btn tiny" onClick={() => setQuery('')} aria-label="Clear">
							<X size={15} />
						</button>
					) : null}
					<kbd>Ctrl K</kbd>
				</div>
				<div className="search-meta">
					<span>
						{loading ? 'Searching…' : `${results.length} result${results.length === 1 ? '' : 's'}`}
						{!loading && results.length > 0 ? ` · ${formatBytes(totalSize)}` : ''}
					</span>
					<span className="muted">
						{loading ? '' : `${Math.round(elapsed)} ms`} · {stats?.indexedSources ?? 0} indexed source
						{(stats?.indexedSources ?? 0) === 1 ? '' : 's'}
						{sourceIds.length ? ` · ${sourceIds.length} selected` : ''}
					</span>
					<div className="search-meta-actions">
						<label className="mini-field compact">
							<span>Sort</span>
							<select value={sort} onChange={(event) => setSort(event.target.value as SearchSort)}>
								{SORTS.map((item) => (
									<option key={item.id} value={item.id}>
										{item.label}
									</option>
								))}
							</select>
						</label>
						<label className="mini-field compact">
							<span>Limit</span>
							<select value={limit} onChange={(event) => setLimit(Number(event.target.value))}>
								{[100, 300, 1000, 5000].map((value) => (
									<option key={value} value={value}>
										{value}
									</option>
								))}
							</select>
						</label>
						<button
							className={`icon-btn ${grouped ? 'active' : ''}`}
							onClick={() => setGrouped((value) => !value)}
							title={grouped ? 'Show one flat list' : 'Group by file type'}
						>
							<Layers size={15} />
						</button>
						<button
							className={`btn ghost small filter-toggle ${activeFilters ? 'has-filters' : ''}`}
							onClick={() => setShowFilters((value) => !value)}
						>
							<SlidersHorizontal size={14} />
							Filters
							{activeFilters ? <span className="filter-count">{activeFilters}</span> : null}
							<ChevronDown size={14} className={showFilters ? 'flip' : ''} />
						</button>
					</div>
				</div>

				{showFilters ? (
					<div className="filter-panel advanced">
						<section className="filter-block">
							<div className="filter-block-head">
								<Filter size={13} /> File type
							</div>
							<div className="chip-row">
								{KINDS.map((kind) => (
									<button
										key={kind.id}
										className={`chip ${kinds.includes(kind.id) ? 'active' : ''}`}
										onClick={() => toggleKind(kind.id)}
									>
										<KindDot kind={kind.id} />
										{kind.label}
									</button>
								))}
							</div>
							<div className="filter-inline">
								<label className="check-row compact">
									<input
										type="checkbox"
										checked={includeDirs}
										onChange={(event) => setIncludeDirs(event.target.checked)}
									/>
									<span>Include folders</span>
								</label>
								<label className="check-row compact">
									<input
										type="checkbox"
										checked={dirsOnly}
										onChange={(event) => setDirsOnly(event.target.checked)}
									/>
									<span>Folders only</span>
								</label>
							</div>
						</section>

						<section className="filter-block">
							<div className="filter-block-head">
								<Layers size={13} /> Locations
							</div>
							<div className="scope-chips">
								<button
									className={`chip ${sourceIds.length === 0 ? 'active' : ''}`}
									onClick={() => setSourceIds([])}
								>
									All locations
								</button>
								{indexedSources.map((source) => (
									<button
										key={source.id}
										className={`chip ${sourceIds.includes(source.id) ? 'active' : ''}`}
										onClick={() => toggleSource(source.id)}
										title={source.root}
									>
										<span className={`status-dot ${source.indexStatus === 'ready' ? 'ok' : 'warn'}`} />
										{source.name}
									</button>
								))}
							</div>
							<label className="check-row compact">
								<input
									type="checkbox"
									checked={includeHidden}
									onChange={(event) => setIncludeHidden(event.target.checked)}
								/>
								<span>Include hidden locations</span>
							</label>
							<label className="check-row compact">
								<input
									type="checkbox"
									checked={caseSensitive}
									onChange={(event) => setCaseSensitive(event.target.checked)}
								/>
								<span>Case-sensitive matching</span>
							</label>
						</section>

						<section className="filter-block">
							<div className="filter-block-head">
								<ListFilter size={13} /> Name and path
							</div>
							<div className="filter-grid">
								<label className="mini-field">
									<span>Name match</span>
									<select value={nameMode} onChange={(event) => setNameMode(event.target.value as SearchNameMode)}>
										{NAME_MODES.map((mode) => (
											<option key={mode.id} value={mode.id}>
												{mode.label}
											</option>
										))}
									</select>
								</label>
								<label className="mini-field">
									<span>Path contains</span>
									<input
										value={pathContains}
										onChange={(event) => setPathContains(event.target.value)}
										placeholder="e.g. Projects/2026"
										spellCheck={false}
									/>
								</label>
								<label className="mini-field">
									<span>Path excludes</span>
									<input
										value={pathExcludes}
										onChange={(event) => setPathExcludes(event.target.value)}
										placeholder="e.g. node_modules"
										spellCheck={false}
									/>
								</label>
								<label className="mini-field">
									<span>Include extensions</span>
									<input
										value={extensions}
										onChange={(event) => setExtensions(event.target.value)}
										placeholder="pdf, docx, psd"
										spellCheck={false}
									/>
								</label>
								<label className="mini-field">
									<span>Exclude extensions</span>
									<input
										value={excludeExtensions}
										onChange={(event) => setExcludeExtensions(event.target.value)}
										placeholder="tmp, log"
										spellCheck={false}
									/>
								</label>
								<label className="mini-field">
									<span>Folder depth</span>
									<div className="depth-range">
										<input
											type="number"
											min={0}
											value={minDepth}
											onChange={(event) => setMinDepth(event.target.value)}
											placeholder="min"
										/>
										<span>–</span>
										<input
											type="number"
											min={0}
											value={maxDepth}
											onChange={(event) => setMaxDepth(event.target.value)}
											placeholder="max"
										/>
									</div>
								</label>
							</div>
							<label className="check-row compact">
								<input
									type="checkbox"
									checked={matchPath}
									onChange={(event) => setMatchPath(event.target.checked)}
								/>
								<span>Search the folder path instead of just the name</span>
							</label>
						</section>

						<section className="filter-block">
							<div className="filter-block-head">
								<CalendarClock size={13} /> Size and dates
							</div>
							<div className="filter-grid">
								<label className="mini-field">
									<span>Size preset</span>
									<select value={sizeIndex} onChange={(event) => setSizeIndex(Number(event.target.value))}>
										{SIZES.map((size, index) => (
											<option key={size.label} value={index}>
												{size.label}
											</option>
										))}
									</select>
								</label>
								<label className="mini-field">
									<span>Custom size (MB)</span>
									<div className="depth-range">
										<input
											type="number"
											min={0}
											value={customMin}
											onChange={(event) => setCustomMin(event.target.value)}
											placeholder="min"
										/>
										<span>–</span>
										<input
											type="number"
											min={0}
											value={customMax}
											onChange={(event) => setCustomMax(event.target.value)}
											placeholder="max"
										/>
									</div>
								</label>
								<label className="mini-field">
									<span>Modified preset</span>
									<select value={ageIndex} onChange={(event) => setAgeIndex(Number(event.target.value))}>
										{AGES.map((age, index) => (
											<option key={age.label} value={index}>
												{age.label}
											</option>
										))}
									</select>
								</label>
								<label className="mini-field">
									<span>Modified after</span>
									<input type="date" value={after} onChange={(event) => setAfter(event.target.value)} />
								</label>
								<label className="mini-field">
									<span>Modified before</span>
									<input type="date" value={before} onChange={(event) => setBefore(event.target.value)} />
								</label>
							</div>
						</section>

						{activeFilters ? (
							<div className="filter-footer">
								<span className="muted small">{activeFilters} filter group{activeFilters === 1 ? '' : 's'} active</span>
								<button className="link-btn" onClick={clearFilters}>
									Clear all
								</button>
							</div>
						) : null}
					</div>
				) : null}
			</div>

			{loading && results.length === 0 ? (
				<div className="search-loading">
					<Spinner size={20} />
					<span>Searching the index…</span>
				</div>
			) : results.length === 0 ? (
				<EmptyState
					icon={<Search size={30} />}
					title={query ? `No files match “${query}”` : 'Start typing to search'}
					description={
						query
							? 'Try a shorter term, or clear the filters to widen the search.'
							: 'Every indexed file name and path is searchable. Results narrow as you type.'
					}
					action={
						activeFilters ? (
							<button className="btn ghost" onClick={clearFilters}>
								Clear filters
							</button>
						) : undefined
					}
				/>
			) : grouped ? (
				<div className="search-results">
					{groupedResults.map(([kind, items]) => (
						<section key={kind} className="result-group">
							<div className="result-group-head">
								<KindDot kind={kind} />
								<h3>{kindLabel(kind)}</h3>
								<span className="muted">{items.length}</span>
							</div>
							<div className="result-list">{items.map(renderRow)}</div>
						</section>
					))}
				</div>
			) : (
				<div className="search-results">
					<section className="result-group">
						<div className="result-group-head">
							<ListFilter size={13} />
							<h3>All results</h3>
							<span className="muted">{results.length}</span>
						</div>
						<div className="result-list">{results.map(renderRow)}</div>
					</section>
				</div>
			)}
		</div>
	);
}

function highlight(text: string, query: string) {
	const term = query.trim();
	if (!term) return text;
	const index = text.toLowerCase().indexOf(term.toLowerCase());
	if (index < 0) return text;
	return (
		<>
			{text.slice(0, index)}
			<mark>{text.slice(index, index + term.length)}</mark>
			{text.slice(index + term.length)}
		</>
	);
}
