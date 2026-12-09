import { visit } from 'unist-util-visit';

const REL = ['noopener', 'noreferrer'];
const RAW_ANCHOR = /<a\s(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
const RAW_ATTRIBUTE = (name) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i');

/** True for http(s) and protocol-relative URLs that leave `site` (the configured site URL, if any). */
export function isExternalUrl(href, site) {
	if (!/^(https?:)?\/\//i.test(href)) return false;
	if (!site) return true;
	try {
		return new URL(href, site).host !== new URL(site).host;
	} catch {
		return true;
	}
}

const tokens = (value) => (Array.isArray(value) ? value.map(String) : String(value ?? '').split(/\s+/).filter(Boolean));
const merge = (value, added) => [...new Set([...tokens(value), ...added])];

/**
 * Open external links in a new tab and mark them with the `external-link`
 * class, which draws the icon (see global.css). Links written as HTML are
 * still raw strings at this point, so their tags are rewritten in place. A
 * `target` set by the author is kept, and such a link only gets the icon if
 * it opens a new tab.
 *
 * @param {{ site?: string }} [options]
 */
export default function rehypeExternalLinks({ site } = {}) {
	return (tree) => {
		visit(tree, (node) => {
			if (node.type === 'element' && node.tagName === 'a') {
				const props = (node.properties ??= {});
				if (!isExternalUrl(String(props.href ?? ''), site)) return;
				props.target ??= '_blank';
				if (props.target !== '_blank') return;
				props.rel = merge(props.rel, REL);
				props.className = merge(props.className, ['external-link']);
			} else if (node.type === 'raw') {
				node.value = node.value.replace(RAW_ANCHOR, (tag) => rewriteTag(tag, site));
			}
		});
	};
}

function rewriteTag(tag, site) {
	const read = (name) => {
		const match = tag.match(RAW_ATTRIBUTE(name));
		return match && (match[1] ?? match[2] ?? match[3]);
	};
	if (!isExternalUrl((read('href') ?? '').trim(), site)) return tag;
	const target = read('target') ?? '_blank';
	if (target !== '_blank') return tag;
	const attributes = { target, rel: merge(read('rel'), REL).join(' '), class: merge(read('class'), ['external-link']).join(' ') };
	let rest = tag.slice(2);
	for (const name of Object.keys(attributes)) rest = rest.replace(RAW_ATTRIBUTE(name), '');
	return `<a${Object.entries(attributes).map(([name, value]) => ` ${name}="${value.replace(/"/g, '&quot;')}"`).join('')}${rest}`;
}
