import FlexSearch from 'flexsearch';
import type { Ctx } from './context';
import type { IndexService } from './indexer';
import type { FileKind, SearchFilters, SearchResult, Source } from '../shared/types';
import { kindForExtension } from '../shared/providers';

interface SearchDoc {
	id: number;
	sid: string;
	n: string;
	p: string;
	s: number;
	m: number;
	e: string;
	d: 0 | 1;
}

export class SearchService {
	private index: any = null;
	private docs: SearchDoc[] = [];
	private byId = new Map<number, SearchDoc>();
	private signature = '';

	constructor(private ctx: Ctx, private indexer: IndexService) {}

	private sourceSignature(): string {
		return this.ctx.store.data.sources
			.map((source) => `${source.id}:${source.fileCount}:${source.lastIndexedAt ?? 0}:${source.indexStatus}`)
			.join('|');
	}

	private build(): void {
		const Document = (FlexSearch as any).Document;
		this.index = new Document({
			tokenize: 'forward',
			resolution: 9,
			cache: 120,
			document: {
				id: 'id',
				index: ['n', 'p'],
				store: false
			}
		});
		this.docs = [];
		this.byId.clear();
		let id = 1;
		for (const source of this.ctx.store.data.sources) {
			const records = this.indexer.load(source.id);
			const folders = new Map<string, number>();
			for (const record of records) {
				if (record.d) continue;
				const doc: SearchDoc = {
					id,
					sid: source.id,
					n: record.n,
					p: record.p,
					s: record.s,
					m: record.m,
					e: record.e,
					d: 0
				};
				this.docs.push(doc);
				this.byId.set(id, doc);
				this.index.add(doc);
				id += 1;
				// Derive folder entries from file paths so folder search works
				// without a second index format on disk.
				const parts = record.p.split('/');
				parts.pop();
				let folderPath = '';
				let latest = record.m;
				for (const part of parts) {
					folderPath = folderPath ? `${folderPath}/${part}` : part;
					latest = Math.max(latest, folders.get(folderPath) ?? 0);
					folders.set(folderPath, latest);
				}
			}
			for (const [folderPath, modified] of folders) {
				const name = folderPath.split('/').pop() ?? folderPath;
				const doc: SearchDoc = {
					id,
					sid: source.id,
					n: name,
					p: folderPath,
					s: 0,
					m: modified,
					e: '',
					d: 1
				};
				this.docs.push(doc);
				this.byId.set(id, doc);
				this.index.add(doc);
				id += 1;
			}
		}
		this.signature = this.sourceSignature();
		this.ctx.log(`Search index built: ${this.docs.length} entries`);
	}

	private ensure(): void {
		const signature = this.sourceSignature();
		if (!this.index || signature !== this.signature) this.build();
	}

	private matches(doc: SearchDoc, query: string, filters: SearchFilters): boolean {
		const source = this.ctx.store.data.sources.find((item) => item.id === doc.sid);
		if (!source) return false;
		if (!filters.includeHiddenSources && source.hidden) return false;
		if (filters.sourceId && doc.sid !== filters.sourceId) return false;
		if (filters.sourceIds && filters.sourceIds.length > 0 && !filters.sourceIds.includes(doc.sid)) {
			return false;
		}
		if (filters.dirsOnly && !doc.d) return false;
		if (!filters.includeDirs && !filters.dirsOnly && doc.d) return false;
		if (filters.minSize !== undefined && !doc.d && doc.s < filters.minSize) return false;
		if (filters.maxSize !== undefined && !doc.d && doc.s > filters.maxSize) return false;
		if (filters.modifiedAfter && doc.m < filters.modifiedAfter) return false;
		if (filters.modifiedBefore && doc.m > filters.modifiedBefore) return false;
		if (filters.extensions && filters.extensions.length > 0) {
			const allowed = filters.extensions.map((value) => value.replace(/^\./, '').toLowerCase());
			if (!allowed.includes(doc.e)) return false;
		}
		if (filters.excludeExtensions && filters.excludeExtensions.length > 0) {
			const blocked = filters.excludeExtensions.map((value) => value.replace(/^\./, '').toLowerCase());
			if (blocked.includes(doc.e)) return false;
		}
		if (filters.kinds && filters.kinds.length > 0) {
			const kind = kindForExtension(doc.e) as FileKind;
			if (!filters.kinds.includes(kind)) return false;
		}
		if (filters.pathContains) {
			const needle = filters.pathContains.toLowerCase();
			const folder = doc.p.includes('/') ? doc.p.slice(0, doc.p.lastIndexOf('/')) : '';
			if (!folder.toLowerCase().includes(needle)) return false;
		}
		if (filters.pathExcludes) {
			const needle = filters.pathExcludes.toLowerCase();
			if (doc.p.toLowerCase().includes(needle)) return false;
		}
		const depth = doc.p.split('/').length - 1;
		if (filters.minDepth !== undefined && depth < filters.minDepth) return false;
		if (filters.maxDepth !== undefined && depth > filters.maxDepth) return false;
		if (query) {
			const mode = filters.nameMode ?? 'contains';
			let haystack = filters.searchPath ? doc.p : doc.n;
			let needle = query;
			if (!filters.caseSensitive) {
				haystack = haystack.toLowerCase();
				needle = needle.toLowerCase();
			}
			if (mode === 'regex') {
				try {
					const flags = filters.caseSensitive ? '' : 'i';
					if (!new RegExp(query, flags).test(filters.searchPath ? doc.p : doc.n)) return false;
				} catch {
					return false;
				}
			} else if (mode === 'startsWith') {
				if (!haystack.startsWith(needle)) return false;
			} else if (mode === 'endsWith') {
				if (!haystack.endsWith(needle)) return false;
			} else if (mode === 'exact') {
				if (haystack !== needle) return false;
			} else if (!haystack.includes(needle)) {
				return false;
			}
		}
		return true;
	}

	search(query: string, filters: SearchFilters): SearchResult[] {
		this.ensure();
		const q = query.trim();
		const sourceNames = new Map(this.ctx.store.data.sources.map((s: Source) => [s.id, s.name]));
		const found: SearchDoc[] = [];
		const seen = new Set<number>();
		if (q && (filters.nameMode ?? 'contains') !== 'regex') {
			try {
				const raw = this.index.search(q, { limit: 2000, suggest: true });
				for (const group of raw) {
					for (const value of group.result ?? []) {
						const id = typeof value === 'number' ? value : Number(value);
						if (!Number.isFinite(id) || seen.has(id)) continue;
						seen.add(id);
						const doc = this.byId.get(id);
						if (doc) found.push(doc);
					}
				}
			} catch {
				/* fall through to substring scan */
			}
		}
		if (!q || found.length < 120 || (filters.nameMode ?? 'contains') !== 'contains') {
			const lower = q.toLowerCase();
			const mode = filters.nameMode ?? 'contains';
			for (const doc of this.docs) {
				if (seen.has(doc.id)) continue;
				if (!q) {
					found.push(doc);
					continue;
				}
				const haystack = (filters.searchPath ? doc.p : doc.n).toLowerCase();
				let match = false;
				if (mode === 'startsWith') match = haystack.startsWith(lower);
				else if (mode === 'endsWith') match = haystack.endsWith(lower);
				else if (mode === 'exact') match = haystack === lower;
				else if (mode === 'regex') {
					try {
						match = new RegExp(q, filters.caseSensitive ? '' : 'i').test(filters.searchPath ? doc.p : doc.n);
					} catch {
						match = false;
					}
				} else match = haystack.includes(lower);
				if (match) {
					seen.add(doc.id);
					found.push(doc);
				}
			}
		}

		const results: SearchResult[] = [];
		for (const doc of found) {
			if (!this.matches(doc, q, filters)) continue;
			const source = this.ctx.store.data.sources.find((s) => s.id === doc.sid);
			results.push({
				name: doc.n,
				path: doc.p,
				isDir: Boolean(doc.d),
				size: doc.s,
				modified: doc.m,
				ext: doc.e,
				kind: kindForExtension(doc.e) as FileKind,
				sourceId: doc.sid,
				sourceName: source?.name ?? sourceNames.get(doc.sid) ?? 'Source'
			});
		}
		const sort = filters.sort ?? (q ? 'relevance' : 'modified');
		if (sort === 'name') results.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
		else if (sort === 'size') results.sort((a, b) => b.size - a.size);
		else if (sort === 'modified') results.sort((a, b) => b.modified - a.modified);
		else if (sort === 'source') {
			results.sort((a, b) => a.sourceName.localeCompare(b.sourceName) || a.name.localeCompare(b.name));
		}
		const limit = Math.max(1, Math.min(5000, Number(filters.limit) || 500));
		return results.slice(0, limit);
	}

	recent(limit = 8): SearchResult[] {
		this.ensure();
		const results: SearchResult[] = [];
		const docs = this.docs
			.filter((doc) => !doc.d)
			.sort((a, b) => b.m - a.m)
			.slice(0, limit);
		for (const doc of docs) {
			const source = this.ctx.store.data.sources.find((s) => s.id === doc.sid);
			results.push({
				name: doc.n,
				path: doc.p,
				isDir: false,
				size: doc.s,
				modified: doc.m,
				ext: doc.e,
				kind: kindForExtension(doc.e) as FileKind,
				sourceId: doc.sid,
				sourceName: source?.name ?? 'Source'
			});
		}
		return results;
	}
}
