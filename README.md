# Hakushi

Hakushi is an Astro integration for publishing a multi-collection knowledge base. It provides routes, a reader UI, full-text search, themes, Markdown extensions, backlinks, and an interactive knowledge graph. The consuming Astro project owns its content and can override Hakushi's configuration, CSS, components, or complete routes.

Hakushi currently requires Astro 7.

## Install

Hakushi isn't on the npm registry yet. Install it from GitHub, adding a [release](https://github.com/geksiong/hakushi-astro/releases) tag such as `#v1.2.3` to pin a version:

```sh
pnpm add github:geksiong/hakushi-astro
```

Add the integration to `astro.config.mjs`:

```js
import { defineConfig } from 'astro/config';
import hakushi from 'hakushi';

export default defineConfig({
  integrations: [hakushi({
    title: 'Acme Knowledge Base',
    description: 'Engineering notes and product documentation',
  })],
});
```

Define the content collections in `src/content.config.ts`:

```ts
import { createHakushiCollections } from 'hakushi/loaders';
export const collections = createHakushiCollections();
```

Add Markdown to any default directory: `src/content/docs`, `blog`, `research`, `specs`, `wiki`, or `portfolio`. You can leave any of them empty:

```md
---
title: Getting started
summary: The first page in this knowledge base.
tags: [guide]
---

# Welcome

Link to another note with [[another-note]].
```

Run `pnpm astro dev`. Hakushi creates a home page at `/`, a list of every article at `/articles`, `/about`, collection routes such as `/docs/getting-started`, short wikilink aliases, `/graph`, `/tags`, `/terms`, tag/category pages, and `/404`. Markdown files in `src/content/pages` become [standalone pages](#standalone-pages).

## Frontmatter and schema

No field is required. The built-in schema accepts `title`, `summary`, `category`, `mainImage`, `tags`, `date`, `updated`, `author`, `pinned`, `draft`, and `published`. Draft entries are excluded. `draft: true` and `published: false` mean the same thing; if both are set, `draft` wins. An entry that sets neither is published unless its collection sets `autoPublish: false` (see below).

Every collection, category, and tag listing lets readers switch between grid and list layouts. The choice is saved for each listing. The default `portfolio` collection contains sample projects, artwork, and visual studies; it needs no special collection type. Add an optional `mainImage` to each article to show it in listings and above the article body. Use a path relative to the Markdown file (for example `./studio.jpg`), a path from `public/` (for example `/images/studio.jpg`), or an absolute image URL. Set `mainImage: auto` to use the first Markdown image in listings without repeating it above the article body; reference-style images work and images in code blocks are ignored. Articles without an image display as text cards.

For a custom portfolio collection, give the integration and loader the same ID:

```js
// astro.config.mjs
collections: [{ id: 'projects', name: 'Projects', iconName: 'Layers' }]
```

```ts
// src/content.config.ts
export const collections = createHakushiCollections({ collections: [{ id: 'projects' }] });
```

Then add an article at `src/content/projects/studio-renovation.md`:

```md
---
title: Studio renovation
mainImage: /images/studio.jpg
summary: A small workspace redesign.
---

Project details go here.
```

Extend it with project fields:

```ts
import { createHakushiCollections, hakushiSchema } from 'hakushi/loaders';
import { z } from 'astro/zod';

export const collections = createHakushiCollections({
  schema: ({ image }) => hakushiSchema({
    image,
    extend: { product: z.string().optional() },
  }),
});
```

The package also exports `hakushiLoader({ base, pattern })` for defining an individual collection.

When frontmatter has no `title`, the article's first level-1 heading (`# Title`) is used instead — in the article header, sidebar and collection listings, search, backlinks, and the knowledge graph. That heading is then removed from the rendered article body (including the table of contents) so it isn't shown twice. Articles with a frontmatter `title` render their body unchanged. Without either, the entry id is shown.

### Pinned articles

Set `pinned: true` in an article's frontmatter to feature it:

```yaml
pinned: true
```

Pinned articles come first, marked with a pin icon, in collection, category, and tag listings, whichever sort order the reader picks. In the sidebar they are listed at the top of their collection, above its years or categories. The home page shows every pinned article, followed by the six latest others. Several pinned articles are sorted among themselves like the rest of the listing. Search results aren't affected.

### New, Updated and Old badges

Articles get a badge in listings and in their header, based on two frontmatter dates:

```yaml
date: 2026-03-02     # published
updated: 2026-12-05  # last significant change
```

| Badge | Shown |
| --- | --- |
| New | up to 7 days after `date` |
| Updated | up to 7 days after `updated`, unless the article is still New |
| Old | when more than a year has passed since `date` or `updated`, whichever is later |

Articles without either date have no badge. The article header also shows the `updated` date when it is later than `date`. Listings are still sorted by `date`. Badges are worked out in the reader's browser, so they stay correct without rebuilding the site. Turn them off with `badges: false`.

## Standalone pages

For a page that doesn't belong to a collection, such as a contact or privacy page, add a Markdown file to `src/content/pages`. Its path below that folder is its URL: `contact.md` is served at `/contact` and `team/alice.md` at `/team/alice`.

```md
---
title: Contact
summary: How to reach us.
---

Write to [hello@example.com](mailto:hello@example.com), or read [[getting-started]] first.
```

No configuration is needed if `src/content.config.ts` uses `createHakushiCollections()`. Pages aren't added to the navigation automatically; link to them with `sidebarLinks`, `headerLinks`, or the footer:

```js
sidebarLinks: [
  { label: 'About', href: '/about', iconName: 'Info' },
  { label: 'Contact', href: '/contact', iconName: 'Mail' },
]
```

- All [Markdown features](#markdown-features) work. Link to a page with `[[contact]]` or a relative `.md` link.
- `title`, `summary`, `mainImage`, `draft`, and `published` work as in articles. `category`, `tags`, `date`, `updated`, `author`, and `pinned` are accepted but not shown.
- Pages are included in search; set `search: false` in a page's frontmatter to leave it out. They don't appear in collection listings, tags, the term index, backlinks, or the knowledge graph.
- `index.md` is the introduction of the [home page](#home-page).
- `about.md` replaces the built-in About page, including its collection overview.
- A page wins over an article's short alias: with `pages/contact.md`, `/contact` and `[[contact]]` open the page, and an article `docs/contact.md` stays at `/docs/contact`.
- A page can't use a path that belongs to a collection or a built-in route (`404`, `articles`, `graph`, `tags`, `terms`, `categories/…`). It is skipped with a build warning. A file in your project's `src/pages` with the same path also takes precedence.

Change the folder, pattern, publishing default, or schema in the loader. The top-level `schema` applies to articles only; extend `hakushiPageSchema` for pages:

```ts
export const collections = createHakushiCollections({
  pages: { base: './content/site-pages', autoPublish: false },
});
```

To turn pages off, set `pages: false` there and `routes: { pages: false }` in the integration. If you configure a collection with the ID `pages`, it stays an ordinary collection and standalone pages are off.

## Home page

`/` is a landing page without sidebars: an introduction in larger type, then the collections and any [pinned](#pinned-articles) and the six latest dated articles. Write the introduction in `src/content/pages/index.md`:

```md
---
title: Acme Knowledge Base
summary: Everything the engineering team has written down.
---

New here? Start with [[getting-started]].
```

`title` is the large heading, `summary` the line below it, and `mainImage` an optional picture; the body supports all [Markdown features](#markdown-features). Without the file (or while it is a draft), the site's `title` and `description` are shown. To change the rest of the page, override the `HomePage` component.

## Configuration

```js
hakushi({
  title: 'Acme Docs',
  description: 'Internal engineering knowledge',
  versionLabel: '2026.10',
  lang: 'en-GB',
  favicon: '/brand/favicon.svg',
  defaultCollection: 'handbook',
  theme: {
    mode: 'auto',          // light, dark, auto
    colorScheme: 'nord',   // default palette (see "Custom themes" below)
    style: 'sans',         // default typography
  },
  articlesPerPage: 12,    // articles per page when browsing a collection (default 12)
  readAloud: true,        // Listen control that reads articles aloud (default true)
  badges: true,           // New, Updated and Old badges on articles (default true)
  googleAnalytics: 'G-XXXXXXXXXX', // optional Google Analytics 4 measurement ID
  footer: {               // optional site footer (see "Footer" below)
    left: '© {year} Acme',
    middle: 'Built with [Hakushi](https://github.com/acme/hakushi)',
    right: '[Privacy](/privacy)',
  },
  notFound: {             // built-in 404 page
    title: 'Lost?',
    text: 'That page has moved or never existed.',
  },
  collections: [
    { id: 'handbook', name: 'Team Handbook', iconName: 'BookOpen', type: 'folder', articlesPerPage: 5 },
    { id: 'updates', name: 'Updates', iconName: 'Calendar', type: 'dated' },
    { id: 'projects', name: 'Projects', iconName: 'Layers', articlesPerPage: 9 },
  ],
  about: {
    title: 'About',
    description: 'What this knowledge base is and how to use it.',
    content: 'Plain text for the built-in /about page; blank lines separate paragraphs.',
  },
  sidebarLinks: [
    { label: 'About', href: '/about', iconName: 'Info', description: 'About this site' },
    { label: 'GitHub', href: 'https://github.com/acme/docs', iconName: 'Github' },
  ],
  headerLinks: [
    { label: 'GitHub', href: 'https://github.com/acme/docs', iconName: 'GitHub' },
    { label: 'LinkedIn', href: 'https://www.linkedin.com/company/acme', iconName: 'LinkedIn' },
    { label: 'Codeberg', href: 'https://codeberg.org/acme', icon: './src/icons/codeberg.svg' },
    { label: 'Contact', href: 'mailto:hello@acme.com', iconName: 'Mail' },
  ],
})
```

`sidebarLinks` are listed as plain text links at the bottom of the sidebar (desktop and mobile drawer), below the collection tree and the Knowledge Graph and Tags links. Each entry needs a `label` and an `href`; `iconName`, `description`, and `external` are optional. `external` defaults to `true` for absolute URLs, which open in a new tab. `headerLinks` use the same entry shape and render as icon-only buttons on the right side of the header, before the theme picker — intended for social media and contact links. They default to none. Header link icons support `Info`, `Link`, `Globe`, `Mail`, `GitFork`, `ExternalLink`, `Home`, `Rss`, `MessageCircle`, and the collection icons, plus the brand icons `GitHub`, `LinkedIn`, `X` (alias `Twitter`), `Bluesky`, `Mastodon`, `YouTube` and `Instagram` (brand names are case-insensitive). Brand icons are drawn in the header's icon color rather than brand colors. For any other icon, set `icon` to SVG markup or the path of an `.svg` file relative to the project root; it overrides `iconName` and is inlined at build time, so use `fill="currentColor"` (or `stroke="currentColor"`) for it to follow the theme. A missing file or one without an `<svg>` stops the build with an error. The built-in `/about` route renders `about` and can be replaced with a Markdown file (see [Standalone pages](#standalone-pages)) or a custom `AboutPage` component (see below), or disabled with `routes: { about: false }`.

When changing collections, give the loader the same IDs:

```ts
import { createHakushiCollections } from 'hakushi/loaders';

const navigation = [{ id: 'handbook' }, { id: 'updates' }];
export const collections = createHakushiCollections({ collections: navigation });
```

Each collection reads Markdown from `src/content/<id>` by default. Set `base` on a collection to read it from another folder (relative to the project root), and optionally `pattern` to change which files are matched (default `**/*.md`). Change the parent folder for every collection with the top-level `base` option:

```ts
export const collections = createHakushiCollections({
  base: './content', // collections without their own base read ./content/<id>
  collections: [
    { id: 'handbook', base: './docs/handbook' },
    { id: 'updates', base: '../shared-notes/updates', pattern: ['**/*.md', '!drafts/**'] },
  ],
});
```

Subfolders become categories. A note in a subfolder of its collection's folder that has no frontmatter `category` gets the name of its **top-level** subfolder as its category: `Projects/Website/launch.md` is in `Projects`. Notes directly in the collection folder get none, and a frontmatter `category` always wins. Turn this off with `folderCategories: false`, for every collection or for a single one:

```ts
export const collections = createHakushiCollections({
  collections: [
    { id: 'notes', base: '../vault' },
    { id: 'journal', folderCategories: false }, // subfolders here aren't categories
  ],
});
```

The integration's `collections` option only needs the IDs and display settings. Markdown links use the folders registered by `createHakushiCollections`, including folders outside the project. You do not need to repeat `base` in `hakushi()`.

Navigation supports `BookOpen`, `Calendar`, `Microscope`, `FileText`, and `Share2` icons. In the sidebar, a `folder` collection (the default) groups its articles into one sub-folder per category, A–Z, followed by uncategorized articles. A `dated` collection groups them by year, newest first, and shows each article's date (`YYYY-MM-DD`) before its title. Within a group, articles are listed newest first.

In a `dated` collection, an article without a frontmatter `date` takes it from the start of its filename: `2026-09-01-release-notes.md`, `2026_09_01`, `2026.09.01` and `20260901` all mean 1 September 2026. Impossible dates such as `2026-02-30` are ignored. The loader learns which collections are dated from the array passed to `createHakushiCollections`, so include `type: 'dated'` there too (the defaults already do). Set `filenameDates: false` on a collection to turn this off, or `true` to use it for a `folder` collection.

By default an article whose frontmatter sets neither `draft` nor `published` is published. Set `autoPublish: false` to make such articles drafts instead, so that only those with `published: true` (or `draft: false`) appear. Set it for every collection or for a single one; frontmatter always wins:

```ts
export const collections = createHakushiCollections({
  autoPublish: false, // every collection: opt in with `published: true`
  collections: [
    { id: 'notes', base: '../vault' },
    { id: 'blog', type: 'dated', autoPublish: true }, // except this one
  ],
});
```

## Custom themes

The theme picker offers presets (themes), color palettes, typography styles, layouts, and font sizes. Configure any of them under `theme`:

```js
hakushi({
  theme: {
    preset: 'acme',                  // default for new visitors
    builtIns: { colorSchemes: true }, // also offer the built-in palettes (see below)
    colorSchemes: {
      ocean: {
        name: 'Ocean',
        badge: '🌊 Ocean',
        colors: { primary: '#0369a1', primaryHover: '#075985', accent: '#0d9488', bgMain: '#f5fafd' },
        darkColors: { primary: '#38bdf8', primaryHover: '#7dd3fc', accent: '#2dd4bf', bgMain: '#06141f' },
      },
      nord: { colors: { primary: '#2e5d8a' } },  // adjust a built-in
      monokai: false,                            // hide a built-in
    },
    styles: {
      brand: {
        name: 'Acme Sans',
        description: 'Lexend body, Fraunces headings',
        fontHeading: 'Fraunces, Georgia, serif',
        fontBody: 'Lexend, system-ui, sans-serif',
        fontCode: '"JetBrains Mono", monospace',
        radius: '0.75rem',
        stylesheet: 'https://fonts.googleapis.com/css2?family=Fraunces:wght@600;700&family=Lexend:wght@400;600&display=swap',
      },
    },
    layouts: {
      wide: { name: 'Wide', badge: 'Roomy', contentMaxWidth: '72rem', shellMaxWidth: '104rem' },
    },
    fontSizes: {
      xxl: { name: 'Huge', label: 'A+++', badge: '22px', rootSize: '22px', fontSizeBase: '1.375rem' },
    },
    presets: {
      acme: { name: 'Acme', tagline: 'House style', description: 'Ocean palette with Acme Sans', colorScheme: 'ocean', style: 'brand', layout: 'wide' },
    },
  },
})
```

**What the picker offers.** Light/dark/auto and the font sizes are always available. Presets, palettes, typography and layouts offer only what you configure, plus the default choice, so a site that configures nothing is locked to its defaults. To offer Hakushi's built-in entries as well, switch them on with `builtIns`:

```js
theme: {
  builtIns: { presets: true, layouts: true }, // built-in presets and layout spacings
  // builtIns: true                           // every built-in
}
```

The keys are `presets`, `colorSchemes`, `styles`, `layouts` and `fontSizes`. They default to `false`, except `fontSizes`, which defaults to `true`; only `builtIns: { fontSizes: false }` removes the built-in font sizes. The picker shows a section only when it has more than one choice, so a single palette, typography style, layout or preset doesn't appear at all. Built-in presets bring the palettes, styles and layouts they use, but those aren't listed in their own sections unless switched on too.

Each catalog is keyed by id:

- **A new id** adds an entry. Fields you leave out come from the default built-in (`hakushi`, `sans`, `comfortable`, `md`). A new palette without `darkColors` uses its `colors` in both modes. Custom entries are listed before the built-ins in the picker.
- **A built-in id** merges your fields over the built-in entry. For palettes this applies per color, so `nord: { colors: { primary } }` changes only the light-mode primary.
- **`false`** hides a built-in. Built-in presets that use a hidden palette, style, layout, or font size are hidden too.
- **A built-in id with built-ins off**, such as `nord: {}`, offers that one entry.

The ids are `hakushi`, `paper`, `academic`, `refined`, `social`, `earth`, `obsidian`, `nord`, `amber`, `monokai`, `rose` (palettes); `sans`, `serif`, `mono`, `editorial`, `literary`, `monograph`, `organic`, `geometric` (styles); `compact`, `comfortable`, `spacious` (layouts); `sm`, `md`, `lg`, `xl` (font sizes); and `paper`, `academic`, `refined`, `social`, `earth`, `hakushi` (presets).

| Catalog | Fields |
| --- | --- |
| `colorSchemes` | `name`, `description`, `badge`; `colors` and `darkColors` with `primary`, `primaryHover`, `accent`, `secondary`, `bgMain`, `bgSurface`, `bgSidebar`, `border`, `textMain`, `textMuted` |
| `styles` | `name`, `description`, `fontHeading`, `fontBody`, `fontCode`, `radius`, `stylesheet` (URL or list of URLs that load the fonts) |
| `layouts` | `name`, `description`, `badge`, `shellMaxWidth`, `contentMaxWidth`, `contentPaddingX`, `contentPaddingY`, `lineHeightBody`, `lineHeightHeading`, `spacingParagraph`, `cardPadding` |
| `fontSizes` | `name`, `label`, `badge`, `rootSize`, `fontSizeBase`, `fontSizeH1`, `fontSizeH2`, `fontSizeH3` |
| `presets` | `name`, `badge`, `tagline`, `description`, `colorScheme`, `style`, `layout`, `fontSize` |

Each built-in preset has its own typography style:

| Preset | Style | Headings / body |
| --- | --- | --- |
| `hakushi` | `sans` | Plus Jakarta Sans / Inter |
| `paper` | `literary` | Fraunces / Lora |
| `academic` | `monograph` | Source Sans 3 / Source Serif 4 |
| `refined` | `editorial` | Playfair Display / Source Serif 4 |
| `earth` | `organic` | Alegreya / Alegreya Sans |
| `social` | `geometric` | Space Grotesk / DM Sans |

Fonts load only when they're used. A style's `stylesheet` is linked when the style is active (the page's no-flash script adds it before first paint), and every style's fonts load when the reader opens the theme picker's advanced options, so the typography cards can preview them. Fonts named in `fontHeading`, `fontBody` or `fontCode` must be loaded by the style's `stylesheet` (or be installed locally). Font fields you leave out are inherited from the base style (`sans` for a new style), and so is that style's stylesheet, which is kept alongside yours.

`theme.colorScheme`, `style`, `layout`, and `fontSize` choose the defaults for new visitors. `theme.preset` applies a preset's choices as defaults; an explicit default overrides the preset's value. A preset field you leave out uses the default. An unknown id or color name stops the build with an error that lists the valid choices. If a visitor saved a choice that has since been removed, the configured default is used instead. **Reset** in the picker returns to the configured defaults.

The page root carries `data-scheme`, `data-style`, `data-layout`, `data-font-size`, and `data-preset` attributes, so `customCss` can target a choice, for example `html[data-preset="acme"] .md-body h1 { letter-spacing: -0.02em; }`.

## Override styles

Custom styles load after Hakushi's CSS:

```js
hakushi({ customCss: ['./src/styles/hakushi-overrides.css'] })
```

Override the design tokens in that file:

```css
:root {
  --primary: #0057b8;
  --primary-hover: #003f87;
  --accent: #00a6a6;
  --secondary: #7c3aed;
  --bg-main: #f7f8fa;
  --bg-surface: #fff;
  --bg-sidebar: #eef1f5;
  --border: #d7dce3;
  --text-main: #172033;
  --text-muted: #667085;
  --font-heading: system-ui, sans-serif;
  --font-body: system-ui, sans-serif;
  --font-code: ui-monospace, monospace;
  --radius: 0.75rem;
}
```

The interactive theme picker writes the color, font, and layout tokens inline, so they take precedence over this file. To change those, configure a [custom theme](#custom-themes). The site is locked to one look unless you offer more choices (see [What the picker offers](#custom-themes)); to remove the picker entirely, use a custom header.

## Override components

Component paths are relative to the consuming project:

```js
hakushi({
  components: {
    Header: './src/components/DocsHeader.astro',
    ArticleView: './src/components/ArticleView.astro',
    HomePage: './src/components/Home.astro',
    AboutPage: './src/components/About.astro',
    PageView: './src/components/PageView.astro',
    CollectionPage: './src/components/CollectionPage.astro',
  },
})
```

| Component | Contract |
| --- | --- |
| `BaseLayout` | `title?`, `description?`, default slot |
| `Header` | `view?: 'reader' \| 'graph' \| 'home'` (`home` has no sidebars) |
| `ArticlePage` | `entry` |
| `HomePage` | `collections`, `articles`, `entry?`, `Content?` (from `pages/index.md`) |
| `AboutPage` | `about` (`title`, `description`, `content`), `collections`, `articleCount` |
| `PageView` | `entry`, `Content`, `headings` (standalone Markdown pages) |
| `ReaderShell` | `entry?`, `currentCollection?`, `headings?`, `subgraph?`, `isGraphPage?`, `isAboutPage?`, default slot |
| `ArticleView` | `entry`, `Content`, `headings`, `readingTime`, `backlinks` |
| `CollectionPage` | `collection`, `articles` |
| `Footer` | none; read `footer` from `virtual:hakushi/config` |

Example header:

```astro
---
const { view } = Astro.props;
---
<header>
  <a href="/">Acme Docs</a>
  <a href="/graph" aria-current={view === 'graph' ? 'page' : undefined}>Graph</a>
</header>
```

## Keep project routes

Disable any injected route that the consuming site supplies itself:

```js
hakushi({ routes: { home: false, collections: false, notFound: false } })
```

Keys are `home`, `allArticles`, `articles`, `collections`, `aliases`, `graph`, `tags`, `terms`, `categories`, `about`, `pages`, and `notFound`. Disabling `home`, for example, lets the project keep `src/pages/index.astro`.

`allArticles` is the full list at `/articles`, linked from the sidebar; it is left out if you configure a collection with the ID `articles`, which keeps that path.

Aliases are small pages that redirect a short URL such as `/getting-started` to the article's full URL, `/docs/getting-started`. Wikilinks don't depend on them; they keep hand-typed and older short links working. The full-text search index is always served at `/search-index.json` and is downloaded when a visitor first opens search.

## Markdown features

- `[[wikilinks]]` and `[[target|custom labels]]`, linked to the target's full URL
- Links to other Markdown files (`[setup](../guides/setup.md#install)`), resolved relative to the linking file and turned into article URLs, also across collections
- External links in the text, marked with an icon and opened in a new tab. Links to your own domain don't count if `site` is set in the Astro config; to opt a link out, write it as HTML with `target="_self"`
- `:::note`, `tip`, `warning`, `danger`, `info`, `quote`, `check`, `theorem`, `definition`, `example`, and `caution` callouts
- `:::tab` groups
- LibroMorph-style ruby (`{漢字|かんじ}` or `[漢字]{.ruby ruby="かんじ"}`) and upright text (`{tcy:42}` or `[42]{.tcy}`)
- `[A]{.dropcap}` initials and `::: vertical` / `::: horizontal` writing-mode sections
- `[term]{.index}`, `[visible]{.index entry="Parent!Term"}`, and `{index: "Term"}` markers, collected on `/terms`
- `::: quiz` knowledge checks with one `- [x]` answer, `- [ ]` alternatives, and an explanation after the list
- `::: hint` and `::: solution` blocks, folded until the reader opens them (`::: hint Custom label`, or `::: {.solution #id title="…" open}`). Containers also work inside list items when indented to the item's content column
- The attribute form `::: {.note #id title="…"}` for any container
- Mermaid, chart, and ABC music notation fences (`abc` scores are engraved with abcjs and get playback controls with note highlighting; `abc2svg` scores are engraved with abc2svg, for features abcjs lacks such as jianpu, tablature and Clairnote)
- LibroMorph's ABC fence attributes: ```` ```{#id .abc} ```` sets the score's anchor, and ```` ```{.abc .listen} ```` makes a listening item that keeps its title and player but hides the notation. `%%MIDI swing N` swings a score's offbeat eighths in playback (see the `abc` option below)
- `chord` and `chords` fences for inline SVG fret diagrams (`NAME FRETS`, with optional `fingers=`, `base=`, and `barre=`)
- `fretboard` JSON and `fretdrom` JSON5 fences for scale, position, and tab diagrams (scale dots show note names)
- `rhythm-grid` fences for box-notation count grids, or clock-face cycles with `.circle`; grids with a `tempo` get percussion playback
- Math through `remark-math` and MathJax
- Code titles such as ```` ```ts title="example.ts" ````

For a knowledge check, put the question before a task list and the explanation after it. Exactly one option must be checked:

```md
::: quiz
**Question:** Which unit stores quantum information?

- [ ] Bit
- [x] Qubit
- [ ] Byte

*Explanation:* A qubit is a quantum information unit.
:::
```

A rhythm grid is written the way it would line up in a monospaced font. The first line holds the counts, and every other row is matched to them by character position:

~~~md
```{.rhythm-grid title="Soleá" tempo=120 play="Map A; Map B"}
Count:   12  1  2 | 3  4  5 | 6  7 | 8  9 |10 11
Map A:    X  .  . | X  .  . | X  . | X  . | X  .
Map B:    X  .  . | X  .  . | .  X | X  . | X  .
```
~~~

Every line is `Label: cells`, and `|` in the header marks a group boundary. Cells are `X` strong, `x` light, `o` muted, `.` empty and `-` held; anything else is text, and words separated by single spaces span the columns they sit over. Text past the last column becomes a note at the end of the row. Add `.circle` to draw the cycle as a clock face, one ring per row. Every grid gets a spoken description for screen readers.

With `tempo` (numbered counts per minute; `&`, `e` and `a` columns split their count), the grid gets playback controls and the sounding column is highlighted. A woodblock counts in and keeps time underneath: high on counts named like the first, low on the others.

- `play`: rows to sound. Commas sound together (`"A, B"`), semicolons play in turn (`"Map A; Map B"`). By default, every row with `X`, `x` or `o`
- `repeat`: cycles of each group (default 4)
- `sound`: General MIDI percussion for every row (`sound=claves`) or per row (`sound="Clave=claves, Bass=low-tom"`); default `clap`. Names: clap, claves, cowbell, woodblock, low-woodblock, maracas, cabasa, tambourine, side-stick, bass-drum, low-tom, high-tom, conga, low-conga, muted-conga, bongo, low-bongo, timbale, low-timbale, agogo, low-agogo, triangle, guiro, short-guiro, hi-hat, pedal-hi-hat, ride
- `count-in`: counts of woodblock before the first cycle (default: the second half of the cycle, or the whole cycle with four counts or fewer)

To swing offbeat eighths in every ```` ```abc ```` score's playback, set `abc.swing` to the percentage of the beat the first eighth takes: `66` is 2:1, `60` a lighter 3:2, and `50` or less straight. A score overrides it with `%%MIDI swing N`, for example `%%MIDI swing 50` for an example that must stay straight. Only X/4 meters swing, and only where a beat holds two eighths, so sixteenths and triplets are left alone.

```js
hakushi({ abc: { swing: 66 } })
```

Mermaid diagrams are rendered in the browser and follow the site's light or dark mode, using Mermaid's `redux-color` and `redux-dark-color` themes by default. Change them with the `mermaid` option:

```js
hakushi({
  mermaid: {
    theme: 'neutral',      // light mode (default 'redux-color')
    darkTheme: 'dark',     // dark mode (default 'redux-dark-color')
    mermaidConfig: { flowchart: { curve: 'basis' } }, // passed to mermaid.initialize()
    iconPacks: [{ name: 'logos', url: 'https://unpkg.com/@iconify-json/logos/icons.json' }],
  },
})
```

Set `darkTheme` to the same value as `theme` to use one theme in both modes. Icon packs take Iconify JSON, either inline as `icons` or fetched from a `url`.

Clicking an article image or a rendered Mermaid diagram opens it in a full-screen viewer. Zoom with the mouse wheel, a trackpad or touch pinch, the toolbar, or `+`/`-`. Drag or use the arrow keys to pan, double-click to zoom in or back out, press `0` to fit the screen, and press `Esc` or click the backdrop to close. Images inside links keep their link behaviour.

Hakushi owns the unified Markdown processor. Take care not to replace `markdown.processor` when adding more Markdown configuration.

## Knowledge graph

`/graph` shows every article with its category, tags and wikilinks. Labels appear where there is room, most connected first; zoom in to see more. Sites with more than 80 articles open with tags switched off, and tags used by only one article are hidden until **Single-use tags** is switched on.

- **Click a node** to isolate it and its direct connections, then use **Open article** (or category, or tag) in the panel. Escape, or a click on the background, returns to the full graph.
- **Search** highlights matches and what they connect to, including articles whose matching tag is hidden. Enter zooms to the matches.

In the small graph beside an article, clicking a node opens it directly.

Both layouts, flat and sphere, are drawn on a canvas and redraw only when something changes. With more than 2,000 connections, only a sample is drawn while the graph is moving.

## Read aloud

Articles show a **Listen** control in their metadata line. It reads the title, summary and body aloud using the browser's built-in speech synthesis (the Web Speech API), in the site's `lang`, highlighting each block as it is spoken. While reading, it turns into pause/resume and stop icons, and the same controls appear beside the scroll-to-top button, which sits at the bottom of the screen in line with the article's right edge once the page is scrolled down. Reading follows along by scrolling until you scroll yourself, and picks up again when the spoken block is back on screen. Code blocks, diagrams, charts, music notation, tables and display math are skipped; inline math is read as "formula". The control only appears in browsers that support speech synthesis. Set `readAloud: false` to remove it.

## Favicon, footer and 404 page

**Favicon.** Without a `favicon` option, pages use the built-in Hakushi icon. Set it to a URL (usually a file in your `public/` folder), an object with `href` and optional `type`, `sizes` and `rel`, or an array of them. The MIME type is inferred from the file extension. `favicon: false` adds no icon link.

```js
hakushi({
  favicon: [
    '/favicon.svg',
    { href: '/favicon-32.png', sizes: '32x32' },
    { href: '/apple-touch-icon.png', rel: 'apple-touch-icon', sizes: '180x180' },
  ],
})
```

**Footer.** `footer` adds a bar at the bottom of every page with `left`, `middle` and `right` text. On narrow screens the three columns stack, centered. Inside the text, `[label](href)` makes a link (absolute URLs open in a new tab), `{year}` is replaced with the build year and `{title}` with the site title. Any other text, HTML included, is shown as written. By default the footer shows "Created with Hakushi theme" in the middle, linked to the theme's repository. Setting `footer` replaces that default entirely, so columns you leave out are empty. Set `footer: false` to remove the footer; it also isn't shown when all three are empty. To change its markup, replace the `Footer` component (see "Override components").

**404 page.** `notFound.title` is the large heading on the built-in 404 page and is also used in its browser title (default `404`); `notFound.text` is the message below it, with blank lines separating paragraphs (default `No note found at this path.`).

## Google Analytics

Set `googleAnalytics` to a Google Analytics 4 measurement ID to add the Google tag (`gtag.js`) to every page:

```js
hakushi({ googleAnalytics: 'G-XXXXXXXXXX' })
```

It is off by default. The tag is only added to production builds (`astro build`), so `astro dev` traffic isn't counted. Each page load is reported as a page view. An ID that isn't a Google tag ID (`G-…`) stops the build with an error. Hakushi doesn't show a cookie-consent banner; if your audience requires one, add it with a custom header or component and configure [Google consent mode](https://developers.google.com/tag-platform/security/guides/consent).

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `/` | Open search |
| `Ctrl` `K` / `⌘` `K` | Open or close search |
| `↑` `↓` | Move through search results |
| `Enter` | Open the selected search result |
| `Esc` | Close search or the mobile navigation drawer |
| `\` | Hide or show both sidebars (desktop widths) |

`/` and `\` are ignored while typing in a text field, so both characters can still be typed. `\` hides both sidebars when either one is showing and shows both when both are hidden; the panel buttons at either end of the header toggle each sidebar on its own. Sidebar state is remembered per browser.

## Package development and publishing

This repository uses [pnpm](https://pnpm.io); don't commit a `package-lock.json`.

```sh
pnpm install
pnpm astro dev --background
pnpm build
pnpm --dir test/consumer build
pnpm pack --dry-run
```

Manage the background server with `pnpm astro dev status`, `pnpm astro dev logs`, and `pnpm astro dev stop`.

Before publishing, choose a unique npm name if `hakushi` is unavailable, update the README imports, set the intended version, and run `pnpm publish` (or `pnpm publish --access public` for a scoped public package).

References: [Astro integrations](https://docs.astro.build/en/guides/integrations/), [routing](https://docs.astro.build/en/guides/routing/), [content collections](https://docs.astro.build/en/guides/content-collections/), and [styles](https://docs.astro.build/en/guides/styling/).
