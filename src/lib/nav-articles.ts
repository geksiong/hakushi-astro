import type { ArticleMeta } from './articles';

/** The article fields the navigation menus use. */
export type NavArticle = Pick<ArticleMeta, 'slug' | 'collection' | 'title' | 'category' | 'date' | 'pinned'>;

/** Id of the JSON script element NavData.astro puts on every page. */
export const NAV_DATA_ID = 'hakushi-nav-data';

let articles: NavArticle[] | undefined;

/** Server only: supply the list the menus render. It is the same for every page. */
export function setNavArticles(list: NavArticle[]): void {
	articles = list;
}

/**
 * The article list for the desktop sidebar and the mobile drawer. They read
 * it from here rather than as island props, which would embed it twice.
 */
export function getNavArticles(): NavArticle[] {
	if (!articles && !import.meta.env.SSR) {
		articles = JSON.parse(document.getElementById(NAV_DATA_ID)?.textContent || '[]') as NavArticle[];
	}
	return articles ?? [];
}
