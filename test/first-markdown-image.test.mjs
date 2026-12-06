import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstMarkdownImage } from '../src/lib/first-markdown-image.mjs';

test('finds the first image in Markdown, skipping frontmatter and code', () => {
	const markdown = `---
mainImage: auto
summary: "![not an image](frontmatter.png)"
---

\`\`\`md
![not an image](code.png)
\`\`\`

![Cover](./cover.svg)
![Later](./later.svg)`;
	assert.equal(firstMarkdownImage(markdown), './cover.svg');
});

test('resolves image references and leaves image-free articles without a cover', () => {
	assert.equal(firstMarkdownImage('![Cover][hero]\n\n[hero]: https://example.com/cover.png'), 'https://example.com/cover.png');
	assert.equal(firstMarkdownImage('A post with no image.\n\n\`![code](x.png)\`'), undefined);
});
