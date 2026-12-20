import type { AstroIntegration } from 'astro';

export type HakushiIconName = 'BookOpen' | 'Calendar' | 'Microscope' | 'FileText' | 'Share2' | 'Folder' | 'Layers' | 'Info' | 'Link' | 'Globe' | 'Mail' | 'Github' | 'GitFork' | 'ExternalLink' | 'Home' | 'Rss' | 'MessageCircle';
export interface HakushiCollection {
	id: string;
	name: string;
	description?: string;
	iconName?: HakushiIconName;
	type?: 'folder' | 'dated';
	articlesPerPage?: number;
	/**
	 * Content folder read by `createHakushiCollections`, relative to the project root.
	 * Defaults to `src/content/<id>`. The integration uses it only to turn links to
	 * `.md` files into article URLs.
	 */
	base?: string | URL;
	/** Glob pattern(s) for `createHakushiCollections`. Defaults to `'**\/*.md'`. */
	pattern?: string | string[];
	/** Per-collection override of `createHakushiCollections({ folderCategories })`. Ignored by the integration itself. */
	folderCategories?: boolean;
	/**
	 * Take a missing frontmatter `date` from the filename (`2026-09-01-title.md`) in
	 * `createHakushiCollections`. Defaults to `true` for `type: 'dated'`. Ignored by the integration itself.
	 */
	filenameDates?: boolean;
	/** Per-collection override of `createHakushiCollections({ autoPublish })`. Ignored by the integration itself. */
	autoPublish?: boolean;
}
export interface HakushiSidebarLink {
	/** Link text shown in the sidebar. */
	label: string;
	/** Internal path (e.g. `/about`) or absolute URL (e.g. `https://example.com`). */
	href: string;
	/** Tooltip / accessible description. */
	description?: string;
	iconName?: HakushiIconName;
	/** Defaults to true for absolute URLs; external links open in a new tab. */
	external?: boolean;
}
export interface HakushiAbout {
	title?: string;
	description?: string;
	/** Plain text shown on the About page; blank lines separate paragraphs. */
	content?: string;
}
/** A favicon `<link>`. */
export interface HakushiFavicon {
	href: string;
	/** MIME type; inferred from the file extension when omitted. */
	type?: string;
	/** e.g. `'32x32'` or `'any'`. */
	sizes?: string;
	/** Defaults to `'icon'`; use `'apple-touch-icon'` for iOS home-screen icons. */
	rel?: string;
}
/**
 * Footer text, one string per column. `[label](href)` makes a link, `{year}` is the
 * build year and `{title}` the site title; other text (including HTML) is shown as written.
 */
export interface HakushiFooter {
	left?: string;
	middle?: string;
	right?: string;
}
/** Content of the built-in 404 page. */
export interface HakushiNotFound {
	/** Large heading, also used in the page title. Defaults to `'404'`. */
	title?: string;
	/** Message below the heading; blank lines separate paragraphs. */
	text?: string;
}
/** Built-in brand icons for header links (matched case-insensitively; `Twitter` is an alias for `X`). */
export type HakushiBrandIconName = 'GitHub' | 'LinkedIn' | 'X' | 'Twitter' | 'Bluesky' | 'Mastodon' | 'YouTube' | 'Instagram';
/** A configurable header icon link. */
export interface HakushiHeaderLink extends Omit<HakushiSidebarLink, 'iconName'> {
	/** A lucide icon or a built-in brand icon. */
	iconName?: HakushiIconName | HakushiBrandIconName;
	/**
	 * A custom icon: SVG markup, or a path to an .svg file relative to the project
	 * root. Overrides `iconName`. Use `fill="currentColor"` to follow the theme color.
	 */
	icon?: string | URL;
}
/** Theme colors; each is any CSS color. */
export interface HakushiThemeColors {
	primary?: string;
	primaryHover?: string;
	accent?: string;
	secondary?: string;
	bgMain?: string;
	bgSurface?: string;
	bgSidebar?: string;
	border?: string;
	textMain?: string;
	textMuted?: string;
}
/** A color palette in the theme picker. */
export interface HakushiColorScheme {
	name?: string;
	description?: string;
	/** Short label shown on the palette card (e.g. `'🌊 Ocean'`). Defaults to the name. */
	badge?: string;
	colors?: HakushiThemeColors;
	/** Dark-mode colors. A new scheme without them uses `colors` in both modes. */
	darkColors?: HakushiThemeColors;
}
/** A typography family in the theme picker. */
export interface HakushiTypographyStyle {
	name?: string;
	description?: string;
	/** CSS `font-family` values. */
	fontHeading?: string;
	fontBody?: string;
	fontCode?: string;
	/** Corner radius (`--radius`), e.g. `'0.5rem'`. */
	radius?: string;
	/** Stylesheet URL(s) that load the fonts, e.g. a Google Fonts CSS URL. */
	stylesheet?: string | string[];
}
/** A layout density in the theme picker. */
export interface HakushiLayoutScheme {
	name?: string;
	description?: string;
	badge?: string;
	shellMaxWidth?: string;
	contentMaxWidth?: string;
	contentPaddingX?: string;
	contentPaddingY?: string;
	lineHeightBody?: string;
	lineHeightHeading?: string;
	spacingParagraph?: string;
	cardPadding?: string;
}
/** A font-size step in the theme picker. */
export interface HakushiFontSize {
	name?: string;
	/** Button text, e.g. `'A+'`. Defaults to the name. */
	label?: string;
	/** Caption under the button, e.g. `'18px'`. */
	badge?: string;
	/** Root `font-size`; all rem-based sizes scale from it. */
	rootSize?: string;
	fontSizeBase?: string;
	fontSizeH1?: string;
	fontSizeH2?: string;
	fontSizeH3?: string;
}
/** A preset theme: a named combination of the other choices. */
export interface HakushiPresetTheme {
	name?: string;
	badge?: string;
	tagline?: string;
	description?: string;
	/** Ids from the resolved catalogs; unset fields use the site default. */
	colorScheme?: string;
	style?: string;
	layout?: string;
	fontSize?: string;
}
/**
 * Entries keyed by id. A built-in id merges the fields over the built-in entry,
 * `false` hides a built-in, and a new id adds an entry.
 */
export type HakushiThemeCatalog<T> = Record<string, T | false>;
export type HakushiThemeCatalogName = 'colorSchemes' | 'styles' | 'layouts' | 'fontSizes' | 'presets';
export interface HakushiThemeOptions {
	mode?: 'light' | 'dark' | 'auto';
	/** Default color scheme id (built-in or custom). */
	colorScheme?: string;
	/** Default typography style id. */
	style?: string;
	/** Default layout id. */
	layout?: string;
	/** Default font size id. */
	fontSize?: string;
	/** Default preset id; its scheme, style, layout and font size become the defaults unless set above. */
	preset?: string;
	colorSchemes?: HakushiThemeCatalog<HakushiColorScheme>;
	styles?: HakushiThemeCatalog<HakushiTypographyStyle>;
	layouts?: HakushiThemeCatalog<HakushiLayoutScheme>;
	fontSizes?: HakushiThemeCatalog<HakushiFontSize>;
	presets?: HakushiThemeCatalog<HakushiPresetTheme>;
	/**
	 * Offer the built-in entries in the theme picker. Defaults to only `fontSizes`;
	 * everything else offers just the configured entries and the default choice,
	 * so an unconfigured site is locked to its defaults. `true` offers every
	 * built-in; `false` none except font sizes; an object switches catalogs
	 * individually (`{ fontSizes: false }` removes the built-in font sizes).
	 * With built-ins off, naming a built-in id in a catalog still offers it.
	 * The picker hides any section with fewer than two choices.
	 */
	builtIns?: boolean | Partial<Record<HakushiThemeCatalogName, boolean>>;
}
/** A Mermaid theme name. */
export type HakushiMermaidTheme = 'default' | 'base' | 'dark' | 'forest' | 'neutral' | 'neo' | 'neo-dark' | 'redux' | 'redux-dark' | 'redux-color' | 'redux-dark-color' | 'null';
/** An icon pack for Mermaid diagrams, as Iconify JSON inline (`icons`) or fetched from a `url`. */
export type HakushiMermaidIconPack = { name: string; icons: Record<string, unknown> } | { name: string; url: string };
export interface HakushiMermaidOptions {
	/** Theme in light mode. Defaults to `'redux-color'`. */
	theme?: HakushiMermaidTheme;
	/** Theme in dark mode. Defaults to `'redux-dark-color'`. */
	darkTheme?: HakushiMermaidTheme;
	/** Extra options passed to `mermaid.initialize()`; `theme` and `startOnLoad` are set by Hakushi. */
	mermaidConfig?: Record<string, unknown>;
	/** Icon packs registered with Mermaid before rendering. */
	iconPacks?: HakushiMermaidIconPack[];
}
/** Playback of ```abc scores. */
export interface HakushiAbcOptions {
	/** Swing for offbeat eighths, as a percentage of the beat: 66 is 2:1, 60 a lighter 3:2, 50 or less straight. A score overrides it with `%%MIDI swing N`; only X/4 meters swing. Defaults to `0`. */
	swing?: number;
}
export interface HakushiOptions {
	title?: string;
	description?: string;
	versionLabel?: string;
	lang?: string;
	/** Favicon URL(s). Defaults to the built-in Hakushi icon; `false` or `null` adds none. */
	favicon?: string | HakushiFavicon | (string | HakushiFavicon)[] | false | null;
	defaultCollection?: string;
	collections?: HakushiCollection[];
	/** Content rendered by the built-in `/about` route. */
	about?: HakushiAbout;
	/** Extra pages/sites listed in the sidebar below the collections. Defaults to an About link. */
	sidebarLinks?: HakushiSidebarLink[];
	/** Icon-only links on the right side of the header (e.g. social/contact links). Defaults to none. */
	headerLinks?: HakushiHeaderLink[];
	articlesPerPage?: number;
	/** Show a Listen control on articles that reads them aloud with the browser's speech synthesis. Defaults to `true`; hidden where unsupported. */
	readAloud?: boolean;
	/** Mark articles as New or Updated (for a week) or Old (after a year) from their `date` and `updated` frontmatter. Defaults to `true`. */
	badges?: boolean;
	/** Google Analytics 4 measurement ID (e.g. `'G-XXXXXXXXXX'`). The tag is added to production builds only. Off by default. */
	googleAnalytics?: string | { measurementId: string } | null;
	/** Site footer with left, middle and right text. Replaces the default "Created with Hakushi theme" footer; `false` turns it off. */
	footer?: HakushiFooter | false | null;
	/** Title and text of the built-in 404 page. */
	notFound?: HakushiNotFound;
	theme?: HakushiThemeOptions;
	customCss?: (string | URL)[];
	components?: Partial<Record<'BaseLayout' | 'Header' | 'ArticlePage' | 'HomePage' | 'AboutPage' | 'PageView' | 'ReaderShell' | 'ArticleView' | 'CollectionPage' | 'Footer', string | URL>>;
	routes?: Partial<Record<'home' | 'allArticles' | 'articles' | 'collections' | 'aliases' | 'graph' | 'tags' | 'terms' | 'categories' | 'about' | 'pages' | 'notFound', boolean>>;
	/** Mermaid diagram themes and configuration. */
	mermaid?: HakushiMermaidOptions;
	/** ABC score playback. */
	abc?: HakushiAbcOptions;
}
export const DEFAULT_COLLECTIONS: HakushiCollection[];
export const DEFAULT_ABOUT: Required<HakushiAbout>;
export const DEFAULT_SIDEBAR_LINKS: HakushiSidebarLink[];
export const DEFAULT_HEADER_LINKS: HakushiHeaderLink[];
export const DEFAULT_NOT_FOUND: Required<HakushiNotFound>;
export default function hakushi(options?: HakushiOptions): AstroIntegration[];

/** A collection as the site sees it: loader-only options removed, defaults filled in. */
export type HakushiResolvedCollection = Omit<HakushiCollection, 'base' | 'pattern' | 'folderCategories' | 'filenameDates' | 'autoPublish'> &
	Required<Pick<HakushiCollection, 'description' | 'iconName' | 'type'>>;
/** A sidebar link with its defaults filled in. */
export type HakushiResolvedSidebarLink = HakushiSidebarLink & Required<Pick<HakushiSidebarLink, 'description' | 'iconName' | 'external'>>;
/** A header link with its defaults filled in. */
export type HakushiResolvedHeaderLink = HakushiHeaderLink &
	Required<Pick<HakushiHeaderLink, 'description' | 'iconName' | 'external'>> & {
		/** SVG markup for a brand icon or custom `icon`; unset for lucide icons. */
		iconSvg?: string;
	};

/** The normalized options the integration exports as `virtual:hakushi/config`. */
export interface HakushiResolvedConfig {
	title: string;
	description: string;
	versionLabel: string;
	lang: string;
	defaultCollection: string;
	collections: HakushiResolvedCollection[];
	about: Required<HakushiAbout>;
	/** Whether Markdown files in the `pages` collection are served as standalone pages. */
	pages: boolean;
	/** Whether Hakushi provides `/about`. */
	aboutRoute: boolean;
	/** Whether Hakushi lists every article at `/articles`. */
	allArticlesRoute: boolean;
	/** URL of the theme script, which `<head>` must load without `async` or `defer` so the page never flashes the wrong theme. */
	themeScript: string;
	sidebarLinks: HakushiResolvedSidebarLink[];
	headerLinks: HakushiResolvedHeaderLink[];
	articlesPerPage: number;
	readAloud: boolean;
	badges: boolean;
	googleAnalytics: string | null;
	/** href of the first favicon, or null. */
	favicon: string | null;
	favicons: (Required<Pick<HakushiFavicon, 'rel' | 'href'>> & Pick<HakushiFavicon, 'type' | 'sizes'>)[];
	/** null when the footer is off or empty. */
	footer: Required<HakushiFooter> | null;
	notFound: Required<HakushiNotFound>;
	mermaid: Required<HakushiMermaidOptions>;
	abc: Required<HakushiAbcOptions>;
	/** Default selection plus the resolved catalogs (built-ins merged with configuration), keyed by id in picker order. */
	theme: {
		mode: 'light' | 'dark' | 'auto';
		colorScheme: string;
		style: string;
		layout: string;
		fontSize: string;
		preset?: string;
		colorSchemes: Record<string, unknown>;
		styles: Record<string, unknown>;
		layouts: Record<string, unknown>;
		fontSizes: Record<string, unknown>;
		presets: Record<string, unknown>;
	};
}

declare module 'virtual:hakushi/config' {
	const config: HakushiResolvedConfig;
	export default config;
}

declare module 'virtual:hakushi/components' {
	export const BaseLayout: any;
	export const Header: any;
	export const ArticlePage: any;
	export const HomePage: any;
	export const AboutPage: any;
	export const PageView: any;
	export const ReaderShell: any;
	export const ArticleView: any;
	export const CollectionPage: any;
	export const Footer: any;
}
