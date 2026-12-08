// @ts-check
import { defineConfig } from 'astro/config';
import hakushi from './index.mjs';

// https://astro.build/config
export default defineConfig({
	// The repository doubles as a development fixture. Its filesystem routes
	// remain enabled while package route injection is exercised by consumers.
	integrations: [hakushi({
		// The demo offers every built-in preset, palette, typography and layout.
		theme: { builtIns: true },
		sidebarLinks: [
			{ label: 'About', href: '/about', iconName: 'Info', description: 'What this knowledge base is and how to use it.' },
			{ label: 'Colophon', href: '/colophon', iconName: 'FileText', description: 'How this site is made.' },
		],
		routes: {
			home: false,
			articles: false,
			collections: false,
			aliases: false,
			graph: false,
			tags: false,
			categories: false,
			terms: false,
			notFound: false,
		},
	})],
});
