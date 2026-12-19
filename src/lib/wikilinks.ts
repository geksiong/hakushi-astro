import { getArticleIndex, resolveArticleRef, type ArticleMeta } from './articles';
import { getPages, isReserved } from './pages';

const WIKILINK_TAG = /<a\b[^>]*\bclass="[^"]*\bwikilink\b[^"]*"[^>]*>/g;
const HREF = /\bhref="\/([^"]*)"/;

/** Full URL path for a wikilink target, or undefined to leave the link as written. */
function resolveTarget(target: string, articles: ArticleMeta[], pages: any[]): string | undefined {
	const path = target.toLowerCase().replace(/\.(md|mdx)$/, '');
	// Same precedence as the routes: pages, then built-in routes and paths that
	// already name a collection, then articles by exact or suffix match.
	const page = pages.find(({ id }) => id.toLowerCase() === path);
	if (page) return `/${page.id}`;
	const exact = articles.find(({ url }) => url.toLowerCase() === `/${path}`);
	if (exact) return exact.url;
	if (path === 'about' || isReserved(path)) return undefined;
	return resolveArticleRef(articles, path)?.url;
}

/**
 * Copy of an entry whose wikilinks point at full article URLs
 * (`/docs/getting-started`) instead of short ones that redirect. This runs
 * when a page is rendered, not in the remark plugin: Astro caches rendered
 * Markdown per file, so links resolved there would go stale when the target
 * article is moved or renamed.
 */
export async function withResolvedWikilinks<T extends { rendered?: { html: string } }>(entry: T): Promise<T> {
	if (!entry.rendered?.html) return entry;
	const [articles, pages] = await Promise.all([getArticleIndex(), getPages()]);
	const html = entry.rendered.html.replace(WIKILINK_TAG, (tag) =>
		tag.replace(HREF, (attribute, href: string) => {
			let target: string;
			try {
				target = decodeURIComponent(href);
			} catch {
				return attribute;
			}
			const url = resolveTarget(target, articles, pages);
			return url ? `href="${encodeURI(url).replace(/&/g, '&amp;')}"` : attribute;
		})
	);
	return { ...entry, rendered: { ...entry.rendered, html } };
}
