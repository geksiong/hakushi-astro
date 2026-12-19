import { getCollection } from 'astro:content';
import config from 'virtual:hakushi/config';
import { COLLECTIONS } from './collections';

/** Paths Hakushi serves itself. `about` is missing on purpose: a page may replace it. */
const RESERVED_PATHS = new Set(['index', '404', 'graph', 'tags', 'terms']);
/** First path segments that belong to collections and taxonomies. */
const RESERVED_ROOTS = new Set(['tags', 'categories', ...COLLECTIONS.map(({ id }) => id.toLowerCase())]);

export function isReserved(id: string): boolean {
	const path = id.toLowerCase();
	return RESERVED_PATHS.has(path) || RESERVED_ROOTS.has(path.split('/')[0]);
}

let cache: Promise<any[]> | undefined;

/**
 * Published standalone pages (`src/content/pages/contact.md` is served at
 * `/contact`). Pages whose path belongs to a built-in route or a collection
 * are skipped with a warning.
 */
export function getPages(): Promise<any[]> {
	if (!config.pages) return Promise.resolve([]);
	cache ??= (async () => {
		const pages: any[] = await (getCollection as any)('pages', ({ data }: any) => !data.draft);
		return pages.filter((page) => {
			if (!isReserved(page.id)) return true;
			console.warn(`[hakushi] ${page.filePath ?? page.id} is not published: /${page.id} is used by a built-in route or collection. Rename the file or set \`slug\`.`);
			return false;
		});
	})();
	return cache;
}

/** Lowercase page paths. A wikilink to one of these opens the page, not an article with a similar name. */
export async function getPagePaths(): Promise<Set<string>> {
	return new Set((await getPages()).map((page) => page.id.toLowerCase()));
}
