import { test } from 'node:test';
import assert from 'node:assert/strict';
import rehypeExternalLinks, { isExternalUrl } from '../src/plugins/rehype-external-links.mjs';

const run = (node, options) => {
	rehypeExternalLinks(options)({ type: 'root', children: [node] });
	return node;
};
const link = (properties) => ({ type: 'element', tagName: 'a', properties, children: [] });
const raw = (value, options) => run({ type: 'raw', value }, options).value;

test('only web URLs on another host are external', () => {
	for (const href of ['https://a.com', 'HTTP://a.com', '//a.com/x']) assert.equal(isExternalUrl(href), true, href);
	for (const href of ['', '/docs', '#top', 'page.md', 'mailto:a@b.c']) assert.equal(isExternalUrl(href), false, href);
	assert.equal(isExternalUrl('https://me.dev/docs', 'https://me.dev'), false);
	assert.equal(isExternalUrl('https://other.dev', 'https://me.dev'), true);
});

test('Markdown links open in a new tab and get the icon class', () => {
	const { properties } = run(link({ href: 'https://a.com', className: ['x'], rel: ['nofollow'] }));
	assert.deepEqual(properties, { href: 'https://a.com', className: ['x', 'external-link'], rel: ['nofollow', 'noopener', 'noreferrer'], target: '_blank' });
	assert.deepEqual(run(link({ href: '/docs' })).properties, { href: '/docs' });
	assert.deepEqual(run(link({ href: 'https://a.com', target: '_self' })).properties, { href: 'https://a.com', target: '_self' });
});

test('links written as HTML are handled too', () => {
	assert.equal(raw('<p><a class="x" href="https://a.com?q=a>b">A</a></p>'), '<p><a target="_blank" rel="noopener noreferrer" class="x external-link" href="https://a.com?q=a>b">A</a></p>');
	for (const html of ['<a href="/docs">', '<a id="x">', '<abbr title="https://a.com">', '<a href="https://a.com" target="_self">']) assert.equal(raw(html), html);
});
