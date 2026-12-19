import { getSearchDocs } from '../lib/search-data';

export const prerender = true;

/** Full-text search index, fetched by the command palette when it first opens. */
export async function GET() {
	return new Response(JSON.stringify(await getSearchDocs()), {
		headers: { 'Content-Type': 'application/json; charset=utf-8' },
	});
}
