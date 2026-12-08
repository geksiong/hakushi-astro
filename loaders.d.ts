export function hakushiSchema(options?: { extend?: Record<string, unknown>; image?: () => any }): any;
/** `hakushiSchema` plus `search` (default `true`), for the `pages` collection. */
export function hakushiPageSchema(options?: { extend?: Record<string, unknown>; image?: () => any }): any;
export function hakushiLoader(options: {
	base: string | URL;
	pattern?: string | string[];
	/** Use a note's top-level subfolder name as its category when frontmatter has none. Defaults to `true`. */
	folderCategories?: boolean;
	/**
	 * Take a missing frontmatter `date` from a date at the start of the filename
	 * (`2026-09-01-title.md`, `2026_09_01`, `2026.09.01`, `20260901`). Defaults to `false`.
	 */
	filenameDates?: boolean;
	/**
	 * Publish notes whose frontmatter sets neither `draft` nor `published`. Defaults to `true`;
	 * with `false`, notes need `published: true` (or `draft: false`) to appear.
	 */
	autoPublish?: boolean;
}): unknown;
export interface HakushiCollectionSource {
	id: string;
	/** Content folder for this collection, relative to the project root. Defaults to `${base}/${id}`. */
	base?: string | URL;
	/** Glob pattern(s) matched inside the folder. Defaults to `'**\/*.md'`. */
	pattern?: string | string[];
	/** Overrides the top-level `folderCategories` for this collection. */
	folderCategories?: boolean;
	/** Navigation type. `'dated'` collections take missing dates from filenames. */
	type?: 'folder' | 'dated';
	/** Take missing dates from filenames. Defaults to `true` for `type: 'dated'`, otherwise `false`. */
	filenameDates?: boolean;
	/** Overrides the top-level `autoPublish` for this collection. */
	autoPublish?: boolean;
}
export interface HakushiPagesSource {
	/** Folder with the pages, relative to the project root. Defaults to `${base}/pages`. */
	base?: string | URL;
	/** Glob pattern(s) matched inside the folder. Defaults to `'**\/*.md'`. */
	pattern?: string | string[];
	/** Overrides the top-level `autoPublish` for pages. */
	autoPublish?: boolean;
	/** Defaults to `hakushiPageSchema`. The top-level `schema` applies to articles only. */
	schema?: unknown;
}
export function createHakushiCollections(options?: {
	/** Parent folder of collections without their own `base`. Defaults to `'./src/content'`. */
	base?: string;
	schema?: unknown;
	collections?: HakushiCollectionSource[];
	/**
	 * Use each note's top-level subfolder name (relative to its collection's folder)
	 * as its category when frontmatter sets none. Defaults to `true`.
	 */
	folderCategories?: boolean;
	/**
	 * Publish notes whose frontmatter sets neither `draft` nor `published`. Defaults to `true`.
	 * Frontmatter always wins; collections can override this with their own `autoPublish`.
	 */
	autoPublish?: boolean;
	/** Standalone pages served from the site root (`pages/contact.md` at `/contact`). `false` turns them off. */
	pages?: HakushiPagesSource | false;
}): Record<string, unknown>;
