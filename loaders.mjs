import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';
import { basename, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { DEFAULT_COLLECTIONS } from './src/integration/defaults.mjs';
import { registerCollectionDir } from './src/lib/collection-dirs.mjs';
import { firstMarkdownImage } from './src/lib/first-markdown-image.mjs';

// Change this when loader-derived entry data changes so Astro reparses cached entries.
const CONTENT_DIGEST_VERSION = 'pinned-v1';

/** Create Hakushi's frontmatter schema, optionally adding project-specific fields. */
export function hakushiSchema({ extend = {}, image } = {}) {
	return z.object({
		title: z.string().optional(),
		category: z.string().optional(),
		mainImage: (image ? z.string().transform((value) =>
			/^(?:\/|[a-z][a-z\d+.-]*:)/i.test(value) ? value : image().parseAsync(value)
		) : z.string()).optional(),
		__hakushiAutoMainImage: z.boolean().default(false),
		tags: z.array(z.string()).default([]),
		date: z.coerce.date().optional(),
		updated: z.coerce.date().optional(),
		author: z.string().optional(),
		summary: z.string().optional(),
		draft: z.boolean().default(false),
		published: z.boolean().optional(),
		pinned: z.boolean().default(false),
		...extend,
	});
}

/**
 * Create a glob loader for one Hakushi Markdown collection. Frontmatter always
 * wins; otherwise:
 * - unless `folderCategories` is false, a note in a subfolder of `base` gets
 *   the name of its top-level subfolder as its `category`;
 * - with `filenameDates`, a note whose filename starts with a date
 *   (`2026-09-01-title.md`, `2026_09_01`, `2026.09.01` or `20260901`) gets it as its `date`;
 * - `draft` comes from frontmatter `draft`, else the opposite of frontmatter
 *   `published`, else `!autoPublish` (so with `autoPublish: false` a note is
 *   only published when its frontmatter says `published: true` or `draft: false`).
 */
export function hakushiLoader({ base, pattern = '**/*.md', folderCategories = true, filenameDates = false, autoPublish = true }) {
	const loader = glob({ base, pattern });
	return {
		...loader,
		load: (context) => {
			const baseDir = fileURLToPath(new URL(base, context.config.root));
			registerCollectionDir(fileURLToPath(context.config.root), context.collection, baseDir);
			return loader.load({
				...context,
				generateDigest: (contents) => context.generateDigest(`${CONTENT_DIGEST_VERSION}\0${contents}`),
				parseData: (props) => {
					const data = { ...props.data };
					data.draft = resolveDraft(data, autoPublish);
					data.__hakushiAutoMainImage = data.mainImage === 'auto';
					if (data.__hakushiAutoMainImage) {
						data.mainImage = props.filePath ? firstMarkdownImage(readFileSync(props.filePath, 'utf8')) : undefined;
					}
					if (props.filePath) {
						if (folderCategories && data.category == null) data.category = folderCategory(baseDir, props.filePath);
						if (filenameDates && data.date == null) data.date = filenameDate(props.filePath);
					}
					for (const key of ['category', 'date', 'updated', 'mainImage']) if (data[key] == null) delete data[key];
					return context.parseData({ ...props, data });
				},
			});
		},
	};
}

/** Frontmatter for standalone pages: Hakushi's fields plus `search: false` to leave a page out of search. */
export function hakushiPageSchema({ extend = {}, image } = {}) {
	return hakushiSchema({ image, extend: { search: z.boolean().default(true), ...extend } });
}

/**
 * Keep collections without articles quiet. Astro warns on every read of an
 * empty collection, so one holds a draft placeholder instead, which all of
 * Hakushi's routes skip. With `optional`, a missing folder isn't reported either.
 */
function allowEmpty(loader, { base, optional }) {
	return {
		...loader,
		load: async (context) => {
			let logger = context.logger;
			let loading = true;
			if (optional && !existsSync(new URL(base, context.config.root))) {
				logger = Object.create(context.logger, {
					warn: { value: (message) => { if (!loading) context.logger.warn(message); } },
				});
			}
			await loader.load({ ...context, logger });
			loading = false;
			if (context.store.keys().length === 0) {
				context.store.set({ id: `__hakushi-no-${context.collection}`, data: { tags: [], draft: true, search: false } });
			}
		},
	};
}

/** Whether a note is a draft: frontmatter `draft` wins, then `published`, then the collection default. */
function resolveDraft({ draft, published }, autoPublish) {
	if (typeof draft === 'boolean') return draft;
	if (typeof published === 'boolean') return !published;
	return !autoPublish;
}

/** Top-level folder of `filePath` below `baseDir`, or undefined for files directly in it. */
function folderCategory(baseDir, filePath) {
	const parts = relative(baseDir, filePath).split(sep);
	return parts.length > 1 && parts[0] !== '..' ? parts[0] : undefined;
}

/**
 * ISO date (`YYYY-MM-DD`) at the start of a filename, or undefined. Accepts
 * `-`, `_` or `.` separators or none, and rejects impossible dates (2026-02-30).
 */
function filenameDate(filePath) {
	const match = basename(filePath).match(/^(\d{4})([-_.]?)(\d{2})\2(\d{2})(?!\d)/);
	if (!match) return undefined;
	const [, year, , month, day] = match;
	const iso = `${year}-${month}-${day}`;
	const parsed = new Date(`${iso}T00:00:00Z`);
	return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(iso) ? iso : undefined;
}

/**
 * Create the default content collections. Each collection loads from
 * `${base}/${id}` unless it sets its own `base` folder (and optionally a
 * `pattern`). `folderCategories` applies to every collection unless one sets
 * its own. Collections with `type: 'dated'` take missing dates from their
 * filenames unless they set `filenameDates: false`. `autoPublish` (default
 * `true`) decides whether notes whose frontmatter sets neither `draft` nor
 * `published` are published; a collection may set its own. Standalone pages load
 * from `${base}/pages` into a `pages` collection; `pages` changes its `base`,
 * `pattern`, `autoPublish` or `schema`, and `pages: false` leaves it out. Individual definitions
 * can be replaced by spreading this result in `src/content.config.ts`.
 */
export function createHakushiCollections({ base = './src/content', schema = ({ image }) => hakushiSchema({ image }), collections = DEFAULT_COLLECTIONS, folderCategories = true, autoPublish = true, pages = {} } = {}) {
	// A site may use only some of the default collections; a missing folder it
	// configured itself is likely a mistake, so that is still reported once.
	const optional = collections === DEFAULT_COLLECTIONS;
	const articlesLoader = (options) => allowEmpty(hakushiLoader(options), { base: options.base, optional });
	const definitions = Object.fromEntries(collections.map(({ id, type, base: folder, pattern, folderCategories: own, filenameDates, autoPublish: ownAutoPublish }) => [
		id,
		defineCollection({
			loader: articlesLoader({
				base: folder ?? `${base}/${id}`,
				...(pattern ? { pattern } : {}),
				folderCategories: own ?? folderCategories,
				filenameDates: filenameDates ?? type === 'dated',
				autoPublish: ownAutoPublish ?? autoPublish,
			}),
			schema,
		}),
	]));
	if (pages !== false && !definitions.pages) {
		const pagesBase = pages.base ?? `${base}/pages`;
		definitions.pages = defineCollection({
			loader: allowEmpty(
				hakushiLoader({
					base: pagesBase,
					...(pages.pattern ? { pattern: pages.pattern } : {}),
					autoPublish: pages.autoPublish ?? autoPublish,
					folderCategories: false,
				}),
				{ base: pagesBase, optional: true },
			),
			schema: pages.schema ?? (({ image }) => hakushiPageSchema({ image })),
		});
	}
	return definitions;
}
