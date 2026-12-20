import { createHash } from 'node:crypto';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import remarkMath from 'remark-math';
import rehypeMathjax from 'rehype-mathjax';
import { unified } from '@astrojs/markdown-remark';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import remarkWikilinks from './src/plugins/remark-wikilinks.mjs';
import remarkFirstH1Title from './src/plugins/remark-first-h1-title.mjs';
import remarkCharts from './src/plugins/remark-charts.mjs';
import remarkAbc from './src/plugins/remark-abc.mjs';
import rehypeEnhancer from './src/plugins/rehype-enhancer.mjs';
import rehypeExternalLinks from './src/plugins/rehype-external-links.mjs';
import remarkMermaid from './src/plugins/remark-mermaid.mjs';
import remarkLibromorphInline from './src/plugins/remark-libromorph-inline.mjs';
import remarkChords from './src/plugins/remark-chords.mjs';
import remarkIndexTerms from './src/plugins/remark-index-terms.mjs';
import remarkFretboards from './src/plugins/remark-fretboards.mjs';
import remarkRhythmGrids from './src/plugins/remark-rhythm-grids.mjs';
import remarkMdLinks from './src/plugins/remark-md-links.mjs';
import { onCollectionDir } from './src/lib/collection-dirs.mjs';
import { resolveTheme } from './src/lib/theme-catalog.mjs';
import { DEFAULT_CONFIG, DEFAULT_COLLECTIONS, DEFAULT_ABOUT, DEFAULT_SIDEBAR_LINKS, DEFAULT_HEADER_LINKS, DEFAULT_FOOTER, DEFAULT_NOT_FOUND } from './src/integration/defaults.mjs';
import { DEFAULT_FAVICON_HREF } from './src/integration/favicon.mjs';
import { BRAND_ICONS, brandIconSvg } from './src/integration/brand-icons.mjs';
import { createThemeInitScript } from './src/lib/theme-init.mjs';

const VIRTUAL_CONFIG = 'virtual:hakushi/config';
const RESOLVED_CONFIG = `\0${VIRTUAL_CONFIG}`;
const VIRTUAL_COMPONENTS = 'virtual:hakushi/components';
const RESOLVED_COMPONENTS = `\0${VIRTUAL_COMPONENTS}`;
const VIRTUAL_STYLES = 'virtual:hakushi/styles';
const RESOLVED_STYLES = `\0${VIRTUAL_STYLES}`;

const defaultComponents = {
	BaseLayout: new URL('./src/layouts/BaseLayout.astro', import.meta.url),
	Header: new URL('./src/components/Header.astro', import.meta.url),
	ArticlePage: new URL('./src/components/ArticlePage.astro', import.meta.url),
	HomePage: new URL('./src/components/HomePage.astro', import.meta.url),
	AboutPage: new URL('./src/components/AboutPage.astro', import.meta.url),
	ReaderShell: new URL('./src/layouts/ReaderShell.astro', import.meta.url),
	PageView: new URL('./src/components/PageView.astro', import.meta.url),
	ArticleView: new URL('./src/components/ArticleView.astro', import.meta.url),
	CollectionPage: new URL('./src/components/CollectionPage.astro', import.meta.url),
	Footer: new URL('./src/components/Footer.astro', import.meta.url),
};

function normalizeOptions(options) {
	// `base`, `pattern`, `folderCategories`, `filenameDates` and `autoPublish` only configure the content loader; keep filesystem
	// paths out of the config that's bundled for the browser.
	const collections = (options.collections ?? DEFAULT_COLLECTIONS).map(({ base, pattern, folderCategories, filenameDates, autoPublish, ...collection }) => ({
		description: '',
		iconName: 'BookOpen',
		type: 'folder',
		...collection,
	}));
	if (!Array.isArray(collections) || collections.length === 0) {
		throw new Error('[hakushi] `collections` must contain at least one collection.');
	}
	const ids = new Set();
	for (const collection of collections) {
		if (!collection?.id || !collection?.name) {
			throw new Error('[hakushi] Every collection needs an `id` and `name`.');
		}
		if (ids.has(collection.id)) throw new Error(`[hakushi] Duplicate collection id: ${collection.id}`);
		ids.add(collection.id);
	}

	const config = {
		...DEFAULT_CONFIG,
		...options,
		collections,
		about: { ...DEFAULT_ABOUT, ...options.about },
		sidebarLinks: normalizeLinkList(options.sidebarLinks, DEFAULT_SIDEBAR_LINKS, 'sidebarLinks'),
		headerLinks: normalizeLinkList(options.headerLinks, DEFAULT_HEADER_LINKS, 'headerLinks'),
		articlesPerPage: options.articlesPerPage ?? DEFAULT_CONFIG.articlesPerPage ?? 12,
		theme: resolveTheme(options.theme, DEFAULT_CONFIG.theme),
		googleAnalytics: normalizeGoogleAnalytics(options.googleAnalytics),
		footer: normalizeFooter(options.footer),
		notFound: normalizeNotFound(options.notFound),
		mermaid: normalizeMermaid(options.mermaid),
		abc: normalizeAbc(options.abc),
	};
	config.favicons = normalizeFavicons(options.favicon);
	config.favicon = config.favicons[0]?.href ?? null;
	delete config.components;
	delete config.customCss;
	delete config.routes;
	if (!ids.has(config.defaultCollection)) config.defaultCollection = collections[0].id;
	return config;
}

/**
 * `googleAnalytics` accepts a measurement ID string or `{ measurementId }`.
 * Returns the validated ID, or null when analytics is off.
 */
function normalizeGoogleAnalytics(value) {
	if (value === undefined || value === null || value === false) return null;
	const id = typeof value === 'string' ? value : value?.measurementId;
	if (typeof id !== 'string' || !/^(G|GT|AW|DC)-[A-Z0-9]+$/i.test(id.trim())) {
		throw new Error('[hakushi] `googleAnalytics` must be a Google tag ID such as "G-XXXXXXXXXX" (or `{ measurementId: "G-XXXXXXXXXX" }`).');
	}
	return id.trim();
}

const FAVICON_TYPES = { svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', gif: 'image/gif', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', avif: 'image/avif' };

/**
 * `favicon` accepts a URL, `{ href, type?, sizes?, rel? }`, or an array of
 * either (e.g. an SVG icon plus a PNG apple-touch-icon). Unset uses the
 * built-in Hakushi icon; `false` or `null` adds no icon link.
 * Returns the list of `<link>` attributes.
 */
function normalizeFavicons(value) {
	if (value === undefined) return [{ rel: 'icon', href: DEFAULT_FAVICON_HREF, type: 'image/svg+xml' }];
	if (value === null || value === false) return [];
	return (Array.isArray(value) ? value : [value]).map((item) => {
		const icon = typeof item === 'string' ? { href: item } : item;
		if (!icon || typeof icon.href !== 'string' || !icon.href.trim()) {
			throw new Error('[hakushi] `favicon` must be a URL, `{ href, type?, sizes?, rel? }`, or an array of them.');
		}
		const href = icon.href.trim();
		const ext = href.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
		const dataType = href.match(/^data:([^;,]+)/i)?.[1];
		const type = icon.type ?? dataType ?? FAVICON_TYPES[ext];
		return { rel: icon.rel ?? 'icon', href, ...(type && { type }), ...(icon.sizes && { sizes: icon.sizes }) };
	});
}

/**
 * `footer` takes `{ left?, middle?, right? }` text, which replaces the default
 * footer as a whole. Unset uses the default. Returns null (no footer) when it
 * is `false` or `null`, or every slot is empty.
 */
function normalizeFooter(value) {
	if (value === undefined) return { ...DEFAULT_FOOTER };
	if (value === null || value === false) return null;
	if (typeof value !== 'object' || Array.isArray(value)) {
		throw new Error('[hakushi] `footer` must be an object such as `{ left: "© {year} Acme", right: "[GitHub](https://github.com/acme)" }`.');
	}
	const footer = { left: '', middle: '', right: '' };
	for (const slot of ['left', 'middle', 'right']) {
		const text = value[slot];
		if (text === undefined || text === null || text === false) continue;
		if (typeof text !== 'string') throw new Error(`[hakushi] \`footer.${slot}\` must be a string.`);
		footer[slot] = text.trim();
	}
	return footer.left || footer.middle || footer.right ? footer : null;
}

/** `notFound` customizes the built-in 404 page's `title` and `text`. */
function normalizeNotFound(value) {
	const notFound = { ...DEFAULT_NOT_FOUND };
	for (const key of ['title', 'text']) {
		const text = value?.[key];
		if (text === undefined || text === null) continue;
		if (typeof text !== 'string') throw new Error(`[hakushi] \`notFound.${key}\` must be a string.`);
		notFound[key] = text;
	}
	return notFound;
}

const MERMAID_THEMES = new Set(['default', 'base', 'dark', 'forest', 'neutral', 'neo', 'neo-dark', 'redux', 'redux-dark', 'redux-color', 'redux-dark-color', 'null']);

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * `mermaid` sets the diagram `theme` (light mode) and `darkTheme`, extra
 * `mermaidConfig` for `mermaid.initialize()`, and `iconPacks`. Diagrams are
 * rendered by src/scripts/mermaid.ts, which follows the site's dark mode.
 */
function normalizeMermaid(value = {}) {
	if (!isPlainObject(value)) throw new Error('[hakushi] `mermaid` must be an object.');
	for (const key of Object.keys(value)) {
		if (key === 'autoTheme') {
			throw new Error('[hakushi] `mermaid.autoTheme` is no longer supported: diagrams follow the site\'s dark mode. Set `mermaid.darkTheme` to the same value as `mermaid.theme` to use one theme.');
		}
		if (!['theme', 'darkTheme', 'mermaidConfig', 'iconPacks'].includes(key)) {
			throw new Error(`[hakushi] Unknown \`mermaid.${key}\` option. Use \`theme\`, \`darkTheme\`, \`mermaidConfig\` or \`iconPacks\`.`);
		}
	}
	const { theme = 'redux-color', darkTheme = 'redux-dark-color', mermaidConfig = {}, iconPacks = [] } = value;
	for (const [key, name] of [['theme', theme], ['darkTheme', darkTheme]]) {
		if (!MERMAID_THEMES.has(name)) {
			throw new Error(`[hakushi] \`mermaid.${key}\` must be one of ${[...MERMAID_THEMES].join(', ')}.`);
		}
	}
	if (!isPlainObject(mermaidConfig)) throw new Error('[hakushi] `mermaid.mermaidConfig` must be an object.');
	if (!Array.isArray(iconPacks)) throw new Error('[hakushi] `mermaid.iconPacks` must be an array.');
	const packs = iconPacks.map((pack) => {
		if (typeof pack?.name !== 'string' || !pack.name) {
			throw new Error('[hakushi] Every `mermaid.iconPacks` entry needs a `name`.');
		}
		if (isPlainObject(pack.icons)) return { name: pack.name, icons: pack.icons };
		if (typeof pack.url === 'string' && pack.url) return { name: pack.name, url: pack.url };
		throw new Error(`[hakushi] Mermaid icon pack "${pack.name}" needs \`icons\` (Iconify JSON) or a \`url\`.`);
	});
	return { theme, darkTheme, mermaidConfig, iconPacks: packs };
}

/**
 * `abc.swing` swings offbeat eighths when ```abc scores play: a percentage of
 * the beat given to the first eighth (66 is 2:1, 60 a lighter 3:2, 50 or less
 * straight). A score overrides it with `%%MIDI swing N`. Only X/4 meters swing.
 */
function normalizeAbc(value = {}) {
	if (!isPlainObject(value)) throw new Error('[hakushi] `abc` must be an object.');
	for (const key of Object.keys(value)) {
		if (key !== 'swing') throw new Error(`[hakushi] Unknown \`abc.${key}\` option. Use \`swing\`.`);
	}
	const { swing = 0 } = value;
	if (typeof swing !== 'number' || !Number.isFinite(swing) || swing < 0 || swing >= 100) {
		throw new Error('[hakushi] `abc.swing` must be a percentage from 0 to 99, such as 66 for 2:1 swing.');
	}
	return { swing };
}

function isExternalHref(href) {
	return /^(https?:\/\/|mailto:|tel:)/i.test(href);
}

/**
 * Normalize a configurable link list (sidebar or header). Entries need at
 * least a `label` and an `href`; anything else is dropped so a typo can't
 * break the layout. `external` defaults to true for absolute URLs so they
 * open in a new tab.
 */
function normalizeLinkList(links, fallback, optionName) {
	const raw = links ?? fallback;
	if (!Array.isArray(raw)) {
		throw new Error(`[hakushi] \`${optionName}\` must be an array.`);
	}
	return raw
		.filter((link) => link && typeof link.label === 'string' && typeof link.href === 'string')
		.map((link) => ({
			description: '',
			iconName: 'Link',
			...link,
			external: link.external ?? isExternalHref(link.href),
		}));
}

// Brand icon names, matched case-insensitively; `Twitter` is an alias for X.
const BRAND_ICON_NAMES = new Map([
	...Object.keys(BRAND_ICONS).map((name) => [name.toLowerCase(), name]),
	['twitter', 'X'],
]);

/**
 * Give each header link the SVG markup it is drawn with (`iconSvg`), if any:
 * its custom `icon` (SVG markup, or a path to an .svg file relative to the
 * project), else a built-in brand icon named by `iconName`. Other links keep
 * their lucide `iconName`.
 */
function resolveHeaderLinkIcons(links, root) {
	for (const link of links) {
		const { icon } = link;
		delete link.icon;
		if (icon !== undefined && icon !== null && icon !== '') {
			link.iconSvg = readIconSvg(icon, root, link.label);
			continue;
		}
		const brand = BRAND_ICON_NAMES.get(String(link.iconName ?? '').toLowerCase());
		if (brand) {
			link.iconName = brand;
			link.iconSvg = brandIconSvg(brand);
		}
	}
}

function readIconSvg(icon, root, label) {
	const where = `[hakushi] Header link "${label}": \`icon\``;
	let markup = icon;
	if (icon instanceof URL || (typeof icon === 'string' && !icon.trim().startsWith('<'))) {
		const file = resolveUserSpecifier(icon, root);
		try {
			markup = readFileSync(file, 'utf8');
		} catch {
			throw new Error(`${where} file not found: ${file}`);
		}
	} else if (typeof icon !== 'string') {
		throw new Error(`${where} must be SVG markup or a path to an .svg file.`);
	}
	// Keep the <svg> element itself, dropping any XML prolog, doctype or comments around it.
	const svg = markup.match(/<svg[\s>][\s\S]*<\/svg>/i)?.[0];
	if (!svg) throw new Error(`${where} doesn't contain an <svg> element.`);
	return svg;
}

/** Third-party packages Hakushi's browser code imports. */
const CLIENT_DEPENDENCIES = ['recharts', 'd3', 'abcjs', 'lucide-react', 'mermaid'];

/**
 * Pre-bundle Hakushi's browser dependencies in dev. Installed as a package,
 * Hakushi is served from node_modules, where Vite neither discovers nor
 * converts its dependencies, so CommonJS modules inside them (such as
 * recharts' use-sync-external-store) fail to load. Listing them also avoids a
 * full page reload when they are discovered on first visit. In a site,
 * they're named through Hakushi (`hakushi > recharts`) because they aren't
 * resolvable from the site's root; in this repository they are.
 */
function clientDependencies(root) {
	const packageDir = fileURLToPath(new URL('.', import.meta.url));
	const isOwnRepo = resolve(packageDir) === resolve(fileURLToPath(root));
	return CLIENT_DEPENDENCIES.map((name) => (isOwnRepo ? name : `hakushi > ${name}`));
}

const REACT_PACKAGES = ['react', 'react-dom', '@astrojs/react'];

/** Package name of an import such as `react-dom/client` or `@astrojs/react/client.js`. */
const packageOf = (id) => id.split('/').slice(0, id.startsWith('@') ? 2 : 1).join('/');

/**
 * Whether files in `dir` can import a package, found the way Vite does.
 * `require.resolve` would also search NODE_PATH, which pnpm sets.
 */
function isInstalledFor(dir, name) {
	for (let current = resolve(dir); ; current = dirname(current)) {
		if (existsSync(resolve(current, 'node_modules', name, 'package.json'))) return true;
		if (current === dirname(current)) return false;
	}
}

/**
 * The React integration names its modules as if the site depended on them.
 * pnpm doesn't make a dependency's own dependencies available to the site, so
 * there those names don't resolve: point the ones the site lacks at Hakushi's
 * copies. Packages the site does have are left alone.
 */
function reactIntegration() {
	const integration = react();
	const setup = integration.hooks['astro:config:setup'];
	integration.hooks['astro:config:setup'] = (params) => {
		const { config: { root }, addRenderer, updateConfig } = params;
		const missing = new Set(REACT_PACKAGES.filter((name) => !isInstalledFor(fileURLToPath(root), name)));
		if (missing.size === 0) return setup(params);

		const isMissing = (id) => missing.has(packageOf(id));
		const ownFile = (id) => (typeof id === 'string' && isMissing(id) ? fileURLToPath(import.meta.resolve(id)) : id);
		const viaHakushi = (ids) => ids?.map((id) => (isMissing(id) ? `hakushi > ${id}` : id));
		const ownDeps = (deps) => deps && { ...deps, ...(deps.include && { include: viaHakushi(deps.include) }) };
		const present = (ids) => ids?.filter((id) => !isMissing(id));

		const result = setup({
			...params,
			addRenderer: (renderer) => addRenderer({
				...renderer,
				clientEntrypoint: ownFile(renderer.clientEntrypoint),
				serverEntrypoint: ownFile(renderer.serverEntrypoint),
				optimizeDeps: renderer.optimizeDeps && {
					client: ownDeps(renderer.optimizeDeps.client),
					server: ownDeps(renderer.optimizeDeps.server),
				},
				// Deduplicated packages are looked up from the site's root only.
				dedupe: present(renderer.dedupe),
			}),
		});
		// The Vite React plugin lists the same packages.
		updateConfig({
			vite: {
				plugins: [{
					name: 'hakushi:own-react',
					config: {
						order: 'post',
						handler(config) {
							if (config.optimizeDeps?.include) config.optimizeDeps.include = viaHakushi(config.optimizeDeps.include);
							if (config.resolve?.dedupe) config.resolve.dedupe = present(config.resolve.dedupe);
						},
					},
				}],
			},
		});
		return result;
	};
	return integration;
}

function resolveUserSpecifier(specifier, root) {
	if (specifier instanceof URL) return fileURLToPath(specifier);
	if (specifier.startsWith('.') || specifier.startsWith('/')) {
		return resolve(fileURLToPath(root), specifier);
	}
	return specifier;
}

function virtualModules(options, config, root) {
	const componentSpecifiers = Object.fromEntries(
		Object.entries(defaultComponents).map(([name, url]) => [
			name,
			options.components?.[name]
				? resolveUserSpecifier(options.components[name], root)
				: fileURLToPath(url),
		])
	);
	const css = [fileURLToPath(new URL('./src/styles/global.css', import.meta.url)), ...(options.customCss ?? []).map((item) => resolveUserSpecifier(item, root))];

	return {
		name: 'hakushi:virtual-modules',
		resolveId(id) {
			if (id === VIRTUAL_CONFIG) return RESOLVED_CONFIG;
			if (id === VIRTUAL_COMPONENTS) return RESOLVED_COMPONENTS;
			if (id === VIRTUAL_STYLES) return RESOLVED_STYLES;
		},
		load(id) {
			if (id === RESOLVED_CONFIG) return `export default ${JSON.stringify(config)};`;
			if (id === RESOLVED_COMPONENTS) {
				return Object.entries(componentSpecifiers)
					.map(([name, specifier]) => `export { default as ${name} } from ${JSON.stringify(specifier)};`)
					.join('\n');
			}
			if (id === RESOLVED_STYLES) return css.map((specifier) => `import ${JSON.stringify(specifier)};`).join('\n');
		},
	};
}

/** Absolute content folder of each collection, as `createHakushiCollections` reads it by default. */
function collectionDirs(options, config, root) {
	const dirs = (options.collections ?? DEFAULT_COLLECTIONS).map(({ id, base }) => ({ id, dir: fileURLToPath(new URL(base ?? `./src/content/${id}`, root)) }));
	// Standalone pages are served from the site root.
	if (config.pages) dirs.push({ id: 'pages', path: '', dir: fileURLToPath(new URL('./src/content/pages', root)) });
	return dirs;
}

function allowLoaderContent(root) {
	return {
		name: 'hakushi:allow-loader-content',
		apply: 'serve',
		configureServer(server) {
			const stop = onCollectionDir(fileURLToPath(root), (dir) => {
				const allow = server.config.server.fs.allow;
				if (!allow.includes(dir)) allow.push(dir);
			});
			server.httpServer?.once('close', stop);
		},
	};
}

function coreIntegration(options = {}) {
	const config = normalizeOptions(options);
	const routes = { home: true, allArticles: true, articles: true, collections: true, aliases: true, graph: true, tags: true, terms: true, categories: true, about: true, pages: true, notFound: true, ...options.routes };
	// A site's own collection called `pages` stays an ordinary collection.
	config.pages = Boolean(routes.pages) && !config.collections.some(({ id }) => id === 'pages');
	config.aboutRoute = Boolean(routes.about);
	// A site's own collection called `articles` keeps `/articles`.
	config.allArticlesRoute = Boolean(routes.allArticles) && !config.collections.some(({ id }) => id.toLowerCase() === 'articles');
	const themeScriptHash = createHash('sha256').update(createThemeInitScript(config.theme)).digest('hex').slice(0, 8);
	return {
		name: 'hakushi',
		hooks: {
			'astro:config:setup': ({ config: astroConfig, updateConfig, injectRoute }) => {
				resolveHeaderLinkIcons(config.headerLinks, astroConfig.root);
				const add = (enabled, pattern, file) => enabled && injectRoute({ pattern, entrypoint: new URL(file, import.meta.url) });
				add(routes.home, '/', './src/routes/index.astro');
				add(config.allArticlesRoute, '/articles', './src/routes/all-articles.astro');
				add(routes.about, '/about', './src/routes/about.astro');
				add(routes.articles, '/[collection]/[...slug]', './src/routes/article.astro');
				add(routes.collections, '/[collection]', './src/routes/collection.astro');
				add(config.pages, '/[...page]', './src/routes/page.astro');
				add(routes.aliases, '/[...slug]', './src/routes/alias.astro');
				add(routes.graph, '/graph', './src/routes/graph.astro');
				add(routes.tags, '/tags', './src/routes/tags.astro');
				add(routes.terms, '/terms', './src/routes/terms.astro');
				add(routes.tags, '/tags/[tag]', './src/routes/tag.astro');
				add(routes.categories, '/categories/[category]', './src/routes/category.astro');
				add(routes.notFound, '/404', './src/routes/404.astro');
				// Always present: the command palette on every page fetches it.
				add(true, '/search-index.json', './src/routes/search-index.json.ts');
				// Served with the hashed build assets, which hosts cache long-term: a
				// page can't paint until this script has run.
				config.themeScript = `/${astroConfig.build.assets}/hakushi-theme.${themeScriptHash}.js`;
				add(true, config.themeScript, './src/routes/theme-script.ts');

				updateConfig({
					markdown: {
						processor: unified({
							remarkPlugins: [remarkFirstH1Title, remarkWikilinks, [remarkMdLinks, { collections: collectionDirs(options, config, astroConfig.root), root: fileURLToPath(astroConfig.root) }], remarkIndexTerms, remarkLibromorphInline, remarkChords, remarkFretboards, remarkRhythmGrids, remarkCharts, [remarkAbc, { swing: config.abc.swing }], remarkMath, remarkMermaid],
							rehypePlugins: [rehypeMathjax, rehypeEnhancer, [rehypeExternalLinks, { site: astroConfig.site }]],
						}),
						shikiConfig: {
							theme: 'github-dark',
							transformers: [{
								name: 'hakushi-code-title',
								pre(node) {
									const meta = this.options.meta?.__raw ?? '';
									const match = meta.match(/title="([^"]+)"/);
									node.properties.dataTitle = match ? match[1] : '';
								},
							}],
						},
					},
					vite: {
						plugins: [virtualModules(options, config, astroConfig.root), allowLoaderContent(astroConfig.root), tailwindcss()],
						optimizeDeps: { include: clientDependencies(astroConfig.root) },
					},
				});
			},
		},
	};
}

/**
 * Hakushi's Astro integration. It installs the React renderer, configures the
 * Markdown pipeline, and injects the package's routes.
 */
export default function hakushi(options = {}) {
	return [reactIntegration(), coreIntegration(options)];
}

export { DEFAULT_COLLECTIONS, DEFAULT_ABOUT, DEFAULT_SIDEBAR_LINKS, DEFAULT_HEADER_LINKS, DEFAULT_NOT_FOUND };
