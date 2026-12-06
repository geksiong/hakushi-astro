import { createHakushiCollections } from 'hakushi/loaders';
import { fileURLToPath } from 'node:url';

export const collections = createHakushiCollections({ collections: [
	{ id: 'handbook' },
	{ id: 'portfolio' },
	{ id: 'journal', base: fileURLToPath(new URL('../../consumer-external/journal/', import.meta.url)) },
] });
