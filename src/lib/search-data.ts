import { getCollection } from 'astro:content';
import config from 'virtual:hakushi/config';
import { COLLECTIONS } from './collections';
import { calculateReadingTime, type ArticleMeta } from './articles';
import { getHomeEntry, getPages } from './pages';
import { resolveEntryTitle } from './title';

export type ArticleCollectionId = string;
const COLLECTION_IDS = COLLECTIONS.map((c) => c.id);

export interface SearchDoc extends ArticleMeta {
	text: string;
}

let cache: Promise<SearchDoc[]> | undefined;

/** Full-text search documents for the command palette, built at build time. */
export function getSearchDocs(): Promise<SearchDoc[]> {
	cache ??= (async () => {
		const groups = await Promise.all(
			COLLECTION_IDS.map((id) => (getCollection as any)(id, ({ data }: any) => !data.draft))
		);
		const home = await getHomeEntry();
		const pages = [...(home ? [home] : []), ...(await getPages())].filter(({ data }) => data.search !== false);
		const toDoc = (entry: any, url: string, collection: string): SearchDoc => {
			const body = (entry.body ?? '').toLowerCase();
			// The home page falls back to the site title, as it does when rendered.
			const title = resolveEntryTitle(entry === home ? { ...entry, id: config.title } : entry);
			return {
				slug: entry.id,
				url,
				collection,
				title,
				category: entry.data.category,
				tags: entry.data.tags ?? [],
				date: entry.data.date ? entry.data.date.toISOString().slice(0, 10) : undefined,
				author: entry.data.author,
				summary: entry.data.summary,
				readingTime: calculateReadingTime(entry.body ?? ''),
				text: [
					title,
					entry.data.category ?? '',
					collection,
					entry.data.date?.toISOString().slice(0, 10) ?? '',
					(entry.data.tags ?? []).join(' '),
					body,
				]
					.join(' ')
					.toLowerCase(),
			};
		};
		return [
			...groups.flat().map((entry) => toDoc(entry, `/${entry.collection}/${entry.id}`, entry.collection)),
			...pages.map((page) => toDoc(page, page === home ? '/' : `/${page.id}`, 'page')),
		];
	})();
	return cache;
}
