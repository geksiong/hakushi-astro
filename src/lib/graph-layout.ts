import type { GraphJSON, GraphNodeJSON } from './graph-data';

/** Pure label and layout helpers for GraphBrowser. */

export const LABEL_LINE_HEIGHT = 14;
const MAX_LINE_UNITS = 22;
const MAX_LINES = 2;

// Scripts written without spaces: break between any two characters, and count
// each as two columns since the glyphs are about twice as wide as Latin ones.
const WIDE = /[ᄀ-ᇿ⺀-꓏가-힯豈-﫿＀-｠]|[\u{20000}-\u{3ffff}]/u;

const units = (text: string) => [...text].reduce((sum, ch) => sum + (WIDE.test(ch) ? 2 : 1), 0);

/** Cut text to at most `max` columns, without splitting a surrogate pair. */
function cut(text: string, max: number): string {
	let out = '';
	let used = 0;
	for (const ch of text) {
		used += units(ch);
		if (used > max) break;
		out += ch;
	}
	return out;
}

/** Wrap a title onto at most two short lines, ending in an ellipsis if cut. */
export function wrapLabel(name: string): string[] {
	const lines: string[] = [];
	let rest = name.trim().replace(/\s+/g, ' ');
	while (rest) {
		if (units(rest) <= MAX_LINE_UNITS) {
			lines.push(rest);
			break;
		}
		if (lines.length === MAX_LINES - 1) {
			lines.push(`${cut(rest, MAX_LINE_UNITS - 1).trimEnd()}…`);
			break;
		}
		let line = cut(rest, MAX_LINE_UNITS);
		const next = rest[line.length];
		const last = [...line].pop() ?? '';
		if (next !== ' ' && !WIDE.test(next) && !WIDE.test(last)) {
			// Mid-word: back up to the last space, or the last separator in a
			// slug or path, unless that wastes most of the line.
			const space = line.lastIndexOf(' ');
			const separator = Math.max(...['-', '/', '_'].map((ch) => line.lastIndexOf(ch))) + 1;
			const end = space > MAX_LINE_UNITS / 3 ? space : separator;
			if (end > MAX_LINE_UNITS / 3) line = line.slice(0, end);
		}
		lines.push(line.trimEnd());
		rest = rest.slice(line.length).trimStart();
	}
	return lines;
}

export function buildAdjacency(links: GraphJSON['links']): Map<string, Set<string>> {
	const map = new Map<string, Set<string>>();
	const add = (from: string, to: string) => {
		const set = map.get(from);
		if (set) set.add(to);
		else map.set(from, new Set([to]));
	};
	for (const { source, target } of links) {
		add(source, target);
		add(target, source);
	}
	return map;
}

/** Radius grows with the number of connections so hubs stand out. */
export function nodeRadius(type: GraphNodeJSON['type'], degree: number): number {
	const root = Math.sqrt(degree);
	if (type === 'category') return Math.min(26, 11 + root * 1.6);
	if (type === 'tag') return Math.min(18, 3.5 + root * 1.6);
	return Math.min(18, 5 + root * 1.4);
}

/** Categories first, then whatever has the most connections; tags count half. */
export function labelPriority(type: GraphNodeJSON['type'], degree: number): number {
	if (type === 'category') return 1e6 + degree;
	return type === 'tag' ? degree / 2 : degree;
}

export interface LabelBox {
	id: string;
	left: number;
	top: number;
	width: number;
	height: number;
	/** Show even where it covers a node (never another label). */
	overNodes?: boolean;
}

/**
 * Greedy label placement: walk boxes from most to least important and keep each
 * one that doesn't overlap a box already kept, or any of the `nodes` boxes.
 * Returns the kept ids.
 */
export function placeLabels(boxes: LabelBox[], nodes: LabelBox[] = []): Set<string> {
	const CELL_W = 80;
	const CELL_H = 32;
	const labelGrid = new Map<string, LabelBox[]>();
	const nodeGrid = new Map<string, LabelBox[]>();
	const kept = new Set<string>();

	const cellsOf = (box: LabelBox) => {
		const keys: string[] = [];
		for (let cx = Math.floor(box.left / CELL_W); cx <= Math.floor((box.left + box.width) / CELL_W); cx++) {
			for (let cy = Math.floor(box.top / CELL_H); cy <= Math.floor((box.top + box.height) / CELL_H); cy++) {
				keys.push(`${cx},${cy}`);
			}
		}
		return keys;
	};
	const insert = (grid: Map<string, LabelBox[]>, box: LabelBox, keys: string[]) => {
		for (const key of keys) {
			const cell = grid.get(key);
			if (cell) cell.push(box);
			else grid.set(key, [box]);
		}
	};
	const hits = (grid: Map<string, LabelBox[]>, box: LabelBox, keys: string[]) =>
		keys.some((key) =>
			grid.get(key)?.some(
				(other) =>
					other.id !== box.id &&
					box.left < other.left + other.width &&
					other.left < box.left + box.width &&
					box.top < other.top + other.height &&
					other.top < box.top + box.height
			)
		);

	for (const node of nodes) insert(nodeGrid, node, cellsOf(node));
	for (const box of boxes) {
		const keys = cellsOf(box);
		if (hits(labelGrid, box, keys) || (!box.overNodes && hits(nodeGrid, box, keys))) continue;
		kept.add(box.id);
		insert(labelGrid, box, keys);
	}
	return kept;
}

interface Body {
	x?: number;
	y?: number;
	vx?: number;
	vy?: number;
}

/** Space a node needs around its centre, label included. */
export interface Extent {
	halfWidth: number;
	above: number;
	below: number;
}

/**
 * d3 force that keeps node + label rectangles apart. Labels are wide and short,
 * so a collision circle big enough to hold one would waste most of its area.
 */
export function rectCollide<T extends Body>(nodes: T[], extent: (node: T) => Extent, strength = 0.5) {
	const extents = nodes.map(extent);
	const cellW = Math.max(1, ...extents.map((e) => e.halfWidth * 2));
	const cellH = Math.max(1, ...extents.map((e) => e.above + e.below));

	return () => {
		const px = nodes.map((n) => (n.x ?? 0) + (n.vx ?? 0));
		// Centre of the rectangle, which sits below the node's own centre.
		const py = nodes.map((n, i) => (n.y ?? 0) + (n.vy ?? 0) + (extents[i].below - extents[i].above) / 2);
		const grid = new Map<string, number[]>();
		nodes.forEach((node, i) => {
			const cx = Math.floor(px[i] / cellW);
			const cy = Math.floor(py[i] / cellH);
			// Only nodes already in the grid are compared, so each pair runs once.
			for (let gx = cx - 1; gx <= cx + 1; gx++) {
				for (let gy = cy - 1; gy <= cy + 1; gy++) {
					for (const j of grid.get(`${gx},${gy}`) ?? []) {
						const a = extents[i];
						const b = extents[j];
						const dx = px[i] - px[j];
						const dy = py[i] - py[j];
						const overlapX = a.halfWidth + b.halfWidth - Math.abs(dx);
						const overlapY = (a.above + a.below + b.above + b.below) / 2 - Math.abs(dy);
						if (overlapX <= 0 || overlapY <= 0) continue;
						const other = nodes[j];
						if (overlapX < overlapY) {
							const push = (overlapX / 2) * strength * (dx < 0 ? -1 : 1);
							node.vx = (node.vx ?? 0) + push;
							other.vx = (other.vx ?? 0) - push;
						} else {
							const push = (overlapY / 2) * strength * (dy < 0 ? -1 : 1);
							node.vy = (node.vy ?? 0) + push;
							other.vy = (other.vy ?? 0) - push;
						}
					}
				}
			}
			const key = `${cx},${cy}`;
			const cell = grid.get(key);
			if (cell) cell.push(i);
			else grid.set(key, [i]);
		});
	};
}
