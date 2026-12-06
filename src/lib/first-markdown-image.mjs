import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';

/** The first Markdown image URL, including reference-style images. */
export function firstMarkdownImage(markdown) {
	const body = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/, '');
	const tree = fromMarkdown(body);
	const definitions = new Map();
	visit(tree, 'definition', (node) => definitions.set(node.identifier, node.url));
	let first;
	visit(tree, (node) => node.type === 'image' || node.type === 'imageReference', (node) => {
		if (first) return;
		first = node.type === 'image' ? node.url : definitions.get(node.identifier);
	});
	return first;
}
