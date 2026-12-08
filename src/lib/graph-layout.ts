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

/** One number per grid cell; far cheaper to hash than a string. */
const cellKey = (cx: number, cy: number) => cx * 0x200000 + cy;

export interface LabelBox {
	/** Index of the node this belongs to. */
	node: number;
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
 * Returns the node indices of the kept boxes.
 */
export function placeLabels(boxes: LabelBox[], nodes: LabelBox[] = []): number[] {
	const CELL_W = 80;
	const CELL_H = 32;
	const labelGrid = new Map<number, LabelBox[]>();
	const nodeGrid = new Map<number, LabelBox[]>();
	const kept: number[] = [];

	const cellsOf = (box: LabelBox) => {
		const keys: number[] = [];
		for (let cx = Math.floor(box.left / CELL_W); cx <= Math.floor((box.left + box.width) / CELL_W); cx++) {
			for (let cy = Math.floor(box.top / CELL_H); cy <= Math.floor((box.top + box.height) / CELL_H); cy++) {
				keys.push(cellKey(cx, cy));
			}
		}
		return keys;
	};
	const insert = (grid: Map<number, LabelBox[]>, box: LabelBox, keys: number[]) => {
		for (const key of keys) {
			const cell = grid.get(key);
			if (cell) cell.push(box);
			else grid.set(key, [box]);
		}
	};
	const hits = (grid: Map<number, LabelBox[]>, box: LabelBox, keys: number[]) =>
		keys.some((key) =>
			grid.get(key)?.some(
				(other) =>
					other.node !== box.node &&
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
		kept.push(box.node);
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
		const grid = new Map<number, number[]>();
		nodes.forEach((node, i) => {
			const cx = Math.floor(px[i] / cellW);
			const cy = Math.floor(py[i] / cellH);
			// Only nodes already in the grid are compared, so each pair runs once.
			for (let gx = cx - 1; gx <= cx + 1; gx++) {
				for (let gy = cy - 1; gy <= cy + 1; gy++) {
					for (const j of grid.get(cellKey(gx, gy)) ?? []) {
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
			const key = cellKey(cx, cy);
			const cell = grid.get(key);
			if (cell) cell.push(i);
			else grid.set(key, [i]);
		});
	};
}

/**
 * Force layout on the surface of a unit sphere: nodes repel, links pull, and
 * every step is projected back onto the surface. Distant nodes repel as whole
 * grid cells rather than one by one, so a step doesn't compare every pair.
 */
export function createSphereLayout(
	nodes: GraphNodeJSON[],
	edges: { a: number; b: number }[],
	known: Map<string, [number, number, number]>,
	knownAlpha: number
) {
	const n = nodes.length;
	const x = new Float64Array(n);
	const y = new Float64Array(n);
	const z = new Float64Array(n);
	const fx = new Float64Array(n);
	const fy = new Float64Array(n);
	const fz = new Float64Array(n);

	// Seed on an even (Fibonacci) lattice, ordered so that nodes of the same
	// collection start together and settle quickly.
	const group = (i: number) => nodes[i].collection ?? nodes[i].type;
	const order = nodes
		.map((_, i) => i)
		.sort((a, b) => group(a).localeCompare(group(b)) || nodes[a].id.localeCompare(nodes[b].id));
	order.forEach((i, rank) => {
		y[i] = 1 - (2 * (rank + 0.5)) / n;
		const ring = Math.sqrt(Math.max(0, 1 - y[i] * y[i]));
		const theta = Math.PI * (3 - Math.sqrt(5)) * rank;
		x[i] = Math.cos(theta) * ring;
		z[i] = Math.sin(theta) * ring;
	});
	let placed = 0;
	nodes.forEach((node, i) => {
		const at = known.get(node.id);
		if (!at) return;
		[x[i], y[i], z[i]] = at;
		placed++;
	});
	let alpha = placed === n ? knownAlpha : placed > 0 ? 0.6 : 1;

	// Spring rest length (chord) that would tile the sphere evenly.
	const restLength = Math.min(0.9, 2.6 / Math.sqrt(Math.max(n, 1)));
	// About 260 steps to settle, or 130 on a big graph.
	const cooling = n > 1000 ? 0.97 : 0.985;
	const repulsion = 0.25 / Math.max(n, 1);
	const GRID = 8; // cells per axis
	const cellOf = (v: number) => Math.min(GRID - 1, Math.floor(((v + 1) / 2) * GRID));

	const repel = (i: number, ox: number, oy: number, oz: number, weight: number) => {
		const dx = x[i] - ox;
		const dy = y[i] - oy;
		const dz = z[i] - oz;
		const d2 = dx * dx + dy * dy + dz * dz + 1e-4;
		const f = (repulsion * weight) / (d2 * Math.sqrt(d2));
		fx[i] += dx * f;
		fy[i] += dy * f;
		fz[i] += dz * f;
	};

	const step = () => {
		fx.fill(0);
		fy.fill(0);
		fz.fill(0);

		interface Cell {
			cx: number;
			cy: number;
			cz: number;
			x: number;
			y: number;
			z: number;
			members: number[];
		}
		const cells = new Map<number, Cell>();
		for (let i = 0; i < n; i++) {
			const cx = cellOf(x[i]);
			const cy = cellOf(y[i]);
			const cz = cellOf(z[i]);
			const key = (cx * GRID + cy) * GRID + cz;
			let cell = cells.get(key);
			if (!cell) cells.set(key, (cell = { cx, cy, cz, x: 0, y: 0, z: 0, members: [] }));
			cell.x += x[i];
			cell.y += y[i];
			cell.z += z[i];
			cell.members.push(i);
		}
		const list = [...cells.values()];
		for (const cell of list) {
			cell.x /= cell.members.length;
			cell.y /= cell.members.length;
			cell.z /= cell.members.length;
		}
		for (const here of list) {
			for (const there of list) {
				const near =
					Math.abs(here.cx - there.cx) <= 1 &&
					Math.abs(here.cy - there.cy) <= 1 &&
					Math.abs(here.cz - there.cz) <= 1;
				for (const i of here.members) {
					if (near) {
						for (const j of there.members) if (j !== i) repel(i, x[j], y[j], z[j], 1);
					} else {
						repel(i, there.x, there.y, there.z, there.members.length);
					}
				}
			}
		}

		for (const { a, b } of edges) {
			const dx = x[b] - x[a];
			const dy = y[b] - y[a];
			const dz = z[b] - z[a];
			const d = Math.hypot(dx, dy, dz) || 1e-4;
			const f = (0.4 * (d - restLength)) / d;
			fx[a] += dx * f;
			fy[a] += dy * f;
			fz[a] += dz * f;
			fx[b] -= dx * f;
			fy[b] -= dy * f;
			fz[b] -= dz * f;
		}

		const maxStep = 0.08 * alpha;
		for (let i = 0; i < n; i++) {
			const force = Math.hypot(fx[i], fy[i], fz[i]);
			const k = force > maxStep ? maxStep / force : 1;
			x[i] += fx[i] * k;
			y[i] += fy[i] * k;
			z[i] += fz[i] * k;
			const len = Math.hypot(x[i], y[i], z[i]) || 1;
			x[i] /= len;
			y[i] /= len;
			z[i] /= len;
		}
		alpha *= cooling;
	};

	const settled = () => alpha <= 0.02;
	return {
		x,
		y,
		z,
		alpha: () => alpha,
		settled,
		/** Step until settled or out of time (always at least once). */
		run: (milliseconds: number) => {
			const deadline = performance.now() + milliseconds;
			do step();
			while (!settled() && performance.now() < deadline);
		},
	};
}
