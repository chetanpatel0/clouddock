import { useEffect, useRef, useState } from 'react';
import { Command, Globe2, Palette, Plus, Search, Settings2 } from 'lucide-react';
import { useApp } from '../store';
import { api } from '../lib/api';

const TITLES: Record<string, string> = {
	overview: 'Overview',
	files: 'Files',
	search: 'Search',
	duplicates: 'Duplicates',
	mounts: 'Mounts',
	transfers: 'Transfers',
	customize: 'Customize',
	settings: 'Settings'
};

export function Topbar() {
	const page = useApp((state) => state.page);
	const setPage = useApp((state) => state.setPage);
	const searchQuery = useApp((state) => state.searchQuery);
	const setSearchQuery = useApp((state) => state.setSearchQuery);
	const setAddSourceOpen = useApp((state) => state.setAddSourceOpen);
	const activeSourceId = useApp((state) => state.activeSourceId);
	const sources = useApp((state) => state.sources);
	const [value, setValue] = useState(searchQuery);
	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		setValue(searchQuery);
	}, [searchQuery]);

	useEffect(() => {
		const handler = (event: KeyboardEvent) => {
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
				event.preventDefault();
				inputRef.current?.focus();
				inputRef.current?.select();
			}
		};
		window.addEventListener('keydown', handler);
		return () => window.removeEventListener('keydown', handler);
	}, []);

	const active = sources.find((source) => source.id === activeSourceId);
	const title = page === 'files' && active ? active.name : TITLES[page] ?? 'CloudDock';

	const submit = (event: React.FormEvent) => {
		event.preventDefault();
		setSearchQuery(value.trim());
		setPage('search');
	};

	return (
		<header className="topbar drag" data-tour="topbar">
			<div className="topbar-title">
				<span className="topbar-eyebrow">CloudDock</span>
				<span className="topbar-divider" />
				<h1>{title}</h1>
				{page === 'files' && active ? (
					<span className={`badge ${active.kind === 'cloud' ? 'cloud' : 'local'}`}>
						{active.kind === 'cloud' ? 'Cloud' : 'Local'}
					</span>
				) : null}
			</div>

			<form className="global-search no-drag" onSubmit={submit} data-tour="global-search">
				<Search size={15} />
				<input
					ref={inputRef}
					id="global-search"
					value={value}
					onChange={(event) => setValue(event.target.value)}
					placeholder="Search every indexed file…"
					spellCheck={false}
					aria-label="Search every indexed file"
				/>
				<kbd>
					<Command size={10} /> K
				</kbd>
			</form>

			<div className="topbar-actions no-drag">
				<button
					className="icon-btn"
					onClick={() => void api.app.openBrowser()}
					title="Open the CloudDock browser"
					aria-label="CloudDock browser"
				>
					<Globe2 size={16} />
				</button>
				<button className="icon-btn" onClick={() => setPage('customize')} title="Customize appearance" aria-label="Customize">
					<Palette size={16} />
				</button>
				<button className="icon-btn" onClick={() => setPage('settings')} title="Settings" aria-label="Settings">
					<Settings2 size={16} />
				</button>
				<button className="btn primary small" onClick={() => setAddSourceOpen(true)}>
					<Plus size={15} />
					Add location
				</button>
			</div>
		</header>
	);
}
