import * as d3 from 'd3';
import type { GraphLinkJSON, GraphNodeJSON } from './graph-data';
import {
	LABEL_LINE_HEIGHT,
	createSphereLayout,
	labelPriority,
	placeLabels,
	rectCollide,
	wrapLabel,
	type LabelBox,
} from './graph-layout';

/**
 * Canvas renderer behind GraphBrowser: the flat and sphere views share drawing,
 * labels and hit testing, and differ in how nodes are laid out and projected.
 * Frames are drawn only when something changed, so a settled graph costs nothing.
 */

export type SceneNode = GraphNodeJSON & d3.SimulationNodeDatum;

/** What a search lights up: the matches themselves and what they touch. */
export interface Highlight {
	primary: Set<string>;
	related: Set<string>;
}

/** State that outlives a scene, so filters and layout switches keep their place. */
export interface SceneMemory {
	/** Viewports the reader has moved to, per scene ('' is the overview). */
	views: Map<string, d3.ZoomTransform>;
	flat: Map<string, { x: number; y: number }>;
	flatAlpha: number;
	sphere: Map<string, [number, number, number]>;
	sphereAlpha: number;
	globe: { yaw: number; pitch: number; scale: number; scene: string | null };
}

export function createSceneMemory(): SceneMemory {
	return {
		views: new Map(),
		flat: new Map(),
		flatAlpha: 1,
		sphere: new Map(),
		sphereAlpha: 1,
		globe: { yaw: 0, pitch: 0, scale: 1, scene: null },
	};
}

export interface SceneOptions {
	canvas: HTMLCanvasElement;
	nodes: SceneNode[];
	links: GraphLinkJSON[];
	/** Connections in the whole graph, whatever the filters hide. */
	degree: (id: string) => number;
	focus?: string;
	selectedId: string | null;
	/** The small graph beside an article: labels on hover only. */
	compact: boolean;
	sphere: boolean;
	search: Highlight | null;
	memory: SceneMemory;
	toolbarHeight: () => number;
	onHover: (node: SceneNode | null) => void;
	onActivate: (node: SceneNode) => void;
	onBackground: () => void;
}

export interface GraphScene {
	setSearch: (search: Highlight | null) => void;
	/** Frame the whole graph, or just these nodes. */
	fit: (ids?: Set<string>) => void;
	/** Re-read theme colours and fonts. */
	restyle: () => void;
	destroy: () => void;
}

export const FOCUS_COLOR = '#f59e0b';

const LABEL_GAP = 4;
/** Milliseconds of layout to run before the first paint. */
const SETTLE_BUDGET = 400;
/**
 * Stroking edges is the main cost of a frame. Beyond this many they're drawn
 * solid, and only a sample of them while the graph is moving.
 */
const MAX_MOVING_EDGES = 2000;
/** The graph counts as still this many milliseconds after it last moved. */
const STILL_AFTER = 120;
/** Labels are fixed in size, so only so many can fit on a globe anyway. */
const MAX_SPHERE_LABEL_CANDIDATES = 600;
const PERSPECTIVE = 3.2;
const TAU = Math.PI * 2;
const OPACITY_LEVELS = 32;
/** Very long paths stroke slowly, so batches are flushed this often. */
const LINES_PER_PATH = 256;

const UNLIT = 0;
const RELATED = 1;
const PRIMARY = 2;

function cssVar(name: string, fallback: string): string {
	return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** Collects indices by an integer key so each style is set once per frame. */
class Batches {
	private lists = new Map<number, number[]>();
	add(key: number, index: number) {
		const list = this.lists.get(key);
		if (list) list.push(index);
		else this.lists.set(key, [index]);
	}
	/** Ascending key order. */
	forEach(visit: (key: number, indices: number[]) => void) {
		for (const key of [...this.lists.keys()].sort((a, b) => a - b)) visit(key, this.lists.get(key)!);
	}
}

export function createGraphScene(options: SceneOptions): GraphScene {
	const { canvas, nodes, compact, sphere, selectedId, focus, memory } = options;
	const ctx = canvas.getContext('2d')!;
	const selection = d3.select<HTMLCanvasElement, unknown>(canvas);
	const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	const sceneKey = selectedId ?? '';
	const isOverview = !compact && !selectedId;
	const n = nodes.length;
	// Bigger graphs trade smoothness of the settling animation for speed.
	const frameBudget = n > 1000 ? 24 : 10;

	let width = canvas.clientWidth || 800;
	let height = canvas.clientHeight || (compact ? 260 : 600);

	const indexOf = new Map(nodes.map((node, i) => [node.id, i]));
	const edges = options.links.map((link) => ({
		a: indexOf.get(link.source)!,
		b: indexOf.get(link.target)!,
		type: link.type,
	}));
	const neighbors: Set<number>[] = nodes.map(() => new Set());
	for (const { a, b } of edges) {
		neighbors[a].add(b);
		neighbors[b].add(a);
	}
	const priority = nodes.map((node) => labelPriority(node.type, options.degree(node.id)));
	const byPriority = nodes
		.map((_, i) => i)
		.sort((a, b) => priority[b] - priority[a] || nodes[a].id.localeCompare(nodes[b].id));
	// Landmarks stay labelled even in a crowd.
	const isLandmark = nodes.map(
		(node) =>
			node.type === 'category' ||
			node.id === selectedId ||
			(node.type === 'tag' && options.degree(node.id) >= 10)
	);

	// ---- Theme: colours and label metrics -----------------------------------

	const fontSize = compact ? 10 : 12;
	const labelLines = nodes.map((node) => wrapLabel(node.name));
	const labelWidth = new Float64Array(n);
	const labelHeight = (i: number) => labelLines[i].length * LABEL_LINE_HEIGHT;
	let fonts: Record<GraphNodeJSON['type'], string>;
	let nodeColors: string[];
	let textColor: string;
	let mutedColor: string;
	let backgroundColor: string;
	let borderColor: string;
	const colorIndex = nodes.map((node) =>
		node.id === focus ? 3 : node.type === 'article' ? 0 : node.type === 'category' ? 1 : 2
	);

	const readTheme = () => {
		nodeColors = [
			cssVar('--primary', '#6366f1'),
			cssVar('--accent', '#06b6d4'),
			cssVar('--secondary', '#a855f7'),
			FOCUS_COLOR,
		];
		textColor = cssVar('--text-main', '#0f172a');
		mutedColor = cssVar('--text-muted', '#94a3b8');
		backgroundColor = cssVar('--bg-main', '#ffffff');
		borderColor = cssVar('--border', '#334155');
		const family = getComputedStyle(canvas).fontFamily;
		fonts = {
			article: `600 ${fontSize}px ${family}`,
			category: `700 ${fontSize}px ${family}`,
			tag: `400 ${fontSize}px ${family}`,
		};
		nodes.forEach((node, i) => {
			ctx.font = fonts[node.type];
			labelWidth[i] = Math.max(0, ...labelLines[i].map((line) => ctx.measureText(line).width));
		});
	};
	readTheme();

	// ---- Highlight ----------------------------------------------------------

	let search = options.search;
	let hovered = -1;
	let highlighted = false;
	const lit = new Uint8Array(n);

	const updateHighlight = () => {
		lit.fill(UNLIT);
		highlighted = false;
		if (hovered >= 0) {
			highlighted = true;
			for (const i of neighbors[hovered]) lit[i] = RELATED;
			lit[hovered] = PRIMARY;
		} else if (search) {
			nodes.forEach((node, i) => {
				lit[i] = search!.primary.has(node.id) ? PRIMARY : search!.related.has(node.id) ? RELATED : UNLIT;
				if (lit[i]) highlighted = true;
			});
		}
		labelsDirty = true;
		requestDraw();
	};

	/** Label candidates, most important first; a highlight narrows them. */
	const labelOrder = (): number[] => {
		if (!highlighted) return compact ? [] : byPriority;
		return [...byPriority.filter((i) => lit[i] === PRIMARY), ...byPriority.filter((i) => lit[i] === RELATED)];
	};

	// ---- Frame scheduling ---------------------------------------------------

	let frame = 0;
	let destroyed = false;
	const requestDraw = () => {
		if (!frame && !destroyed) frame = requestAnimationFrame(onFrame);
	};
	let movedAt = -Infinity;
	let stillTimer = 0;
	/** Positions or viewport changed: redraw, then once more in full when still. */
	const moved = () => {
		requestDraw();
		if (edges.length <= MAX_MOVING_EDGES) return;
		movedAt = performance.now();
		clearTimeout(stillTimer);
		stillTimer = window.setTimeout(requestDraw, STILL_AFTER + 10);
	};
	const onFrame = () => {
		frame = 0;
		if (width === 0 || height === 0) return;
		view.advance();
		draw();
	};

	// Screen-space geometry for the current frame, filled in by the view.
	const sx = new Float64Array(n);
	const sy = new Float64Array(n);
	const radius = new Float64Array(n);
	const depth = new Float64Array(n).fill(1); // 1 is nearest; always 1 when flat

	// ---- Labels -------------------------------------------------------------

	let labelsDirty = true;
	let shownLabels: number[] = [];
	let placedAt = 0;
	let placementCost = 0;

	const updateLabels = () => {
		if (!labelsDirty) return;
		// On a big graph in motion, spend at most a fraction of the time placing
		// labels: existing ones keep following their nodes in between.
		const now = performance.now();
		if (now - placedAt < placementCost * 8) {
			requestDraw();
			return;
		}
		let order = labelOrder();
		if (sphere) {
			// Only label the near side of the globe.
			if (!highlighted) order = order.filter((i) => depth[i] > 0.6);
			order = order.slice(0, MAX_SPHERE_LABEL_CANDIDATES);
		}
		const boxes = order.map(
			(i): LabelBox => ({
				node: i,
				left: sx[i] - labelWidth[i] / 2 - 4,
				top: sy[i] + radius[i] + LABEL_GAP,
				width: labelWidth[i] + 8,
				height: labelHeight(i) + 2,
				overNodes: isLandmark[i],
			})
		);
		// With a highlight on, the other nodes are faded and can be covered.
		const obstacles: LabelBox[] = [];
		if (!highlighted) {
			for (let i = 0; i < n; i++) {
				if (depth[i] < 0.5) continue;
				const r = radius[i];
				obstacles.push({ node: i, left: sx[i] - r, top: sy[i] - r, width: r * 2, height: r * 2 });
			}
		}
		shownLabels = placeLabels(boxes, obstacles);
		labelsDirty = false;
		placedAt = performance.now();
		placementCost = placedAt - now;
	};

	const drawLabels = () => {
		ctx.textAlign = 'center';
		ctx.textBaseline = 'alphabetic';
		ctx.lineJoin = 'round';
		ctx.lineWidth = 3;
		// A background-coloured outline keeps text readable over edges.
		ctx.strokeStyle = backgroundColor;
		ctx.fillStyle = textColor;
		for (const i of shownLabels) {
			const half = labelWidth[i] / 2;
			const top = sy[i] + radius[i] + LABEL_GAP;
			if (sx[i] + half < 0 || sx[i] - half > width || top > height || top + labelHeight(i) < 0) continue;
			const alpha = sphere && !highlighted ? Math.min(1, (depth[i] - 0.55) * 5) : 1;
			if (alpha <= 0) continue;
			ctx.globalAlpha = alpha;
			ctx.font = fonts[nodes[i].type];
			labelLines[i].forEach((line, row) => {
				const y = top + fontSize + row * LABEL_LINE_HEIGHT;
				ctx.strokeText(line, sx[i], y);
				ctx.fillText(line, sx[i], y);
			});
		}
		ctx.globalAlpha = 1;
	};

	// ---- Drawing ------------------------------------------------------------

	const depthOpacity = (d: number) => 0.18 + 0.82 * d ** 1.5;
	const level = (opacity: number) => Math.max(1, Math.round(opacity * OPACITY_LEVELS));

	const drawEdges = () => {
		const batches = new Batches();
		const large = edges.length > MAX_MOVING_EDGES;
		// The same edges every frame, so the sample doesn't shimmer.
		const stride =
			large && performance.now() - movedAt < STILL_AFTER ? Math.ceil(edges.length / MAX_MOVING_EDGES) : 1;
		edges.forEach(({ a, b, type }, e) => {
			const touched = highlighted && (lit[a] === PRIMARY || lit[b] === PRIMARY);
			if (e % stride !== 0 && !touched) return;
			if (!sphere) {
				// Skip edges entirely off one side of the canvas.
				if (Math.max(sx[a], sx[b]) < 0 || Math.min(sx[a], sx[b]) > width) return;
				if (Math.max(sy[a], sy[b]) < 0 || Math.min(sy[a], sy[b]) > height) return;
			}
			let opacity = sphere ? depthOpacity((depth[a] + depth[b]) / 2) * 0.4 : 0.3;
			if (touched) opacity = hovered >= 0 ? 1 : 0.5;
			else if (highlighted) opacity = 0.05;
			// Touched edges sort last so they end up on top.
			const style = (type === 'explicit-link' ? 1 : 0) + (type === 'tag' && !touched && !large ? 2 : 0);
			batches.add((touched ? 1024 : 0) + level(opacity) * 4 + style, e);
		});
		const highlightColor = hovered >= 0 ? nodeColors[colorIndex[hovered]] : nodeColors[0];
		batches.forEach((key, indices) => {
			const touched = key >= 1024;
			ctx.globalAlpha = ((key % 1024) >> 2) / OPACITY_LEVELS;
			ctx.strokeStyle = touched ? highlightColor : mutedColor;
			ctx.lineWidth = (key & 1 ? 2 : 1) + (touched && hovered >= 0 ? 1 : 0);
			ctx.setLineDash(key & 2 ? [3, 3] : []);
			for (let start = 0; start < indices.length; start += LINES_PER_PATH) {
				ctx.beginPath();
				const end = Math.min(indices.length, start + LINES_PER_PATH);
				for (let i = start; i < end; i++) view.traceEdge(edges[indices[i]].a, edges[indices[i]].b);
				ctx.stroke();
			}
		});
		ctx.setLineDash([]);
		ctx.globalAlpha = 1;
	};

	const drawNodes = () => {
		const batches = new Batches();
		for (let i = 0; i < n; i++) {
			const r = radius[i] + 2;
			if (sx[i] + r < 0 || sx[i] - r > width || sy[i] + r < 0 || sy[i] - r > height) continue;
			let opacity = sphere ? depthOpacity(depth[i]) : 1;
			if (highlighted && nodes[i].id !== focus) {
				if (lit[i] === PRIMARY || (lit[i] === RELATED && hovered >= 0)) opacity = Math.max(opacity, 0.9);
				else opacity *= lit[i] === RELATED ? 0.55 : 0.1;
			}
			// On the globe opacity follows depth, so this paints far to near.
			batches.add(level(opacity) * 4 + colorIndex[i], i);
		}
		ctx.strokeStyle = '#ffffff';
		batches.forEach((key, indices) => {
			ctx.globalAlpha = (key >> 2) / OPACITY_LEVELS;
			ctx.fillStyle = nodeColors[key & 3];
			ctx.beginPath();
			for (const i of indices) {
				ctx.moveTo(sx[i] + radius[i], sy[i]);
				ctx.arc(sx[i], sy[i], radius[i], 0, TAU);
			}
			ctx.fill();
			ctx.lineWidth = Math.min(1.5, radius[indices[0]] / 4);
			ctx.stroke();
		});
		ctx.globalAlpha = 1;

		const current = focus === undefined ? undefined : indexOf.get(focus);
		if (current !== undefined) {
			ctx.strokeStyle = FOCUS_COLOR;
			ctx.lineWidth = 1.5;
			ctx.setLineDash([3, 3]);
			ctx.beginPath();
			ctx.arc(sx[current], sy[current], radius[current] + 5, 0, TAU);
			ctx.stroke();
			ctx.setLineDash([]);
		}
	};

	const draw = () => {
		const ratio = Math.min(2, window.devicePixelRatio || 1);
		const w = Math.round(width * ratio);
		const h = Math.round(height * ratio);
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w;
			canvas.height = h;
		}
		ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
		ctx.clearRect(0, 0, width, height);
		view.project();
		view.backdrop();
		drawEdges();
		drawNodes();
		updateLabels();
		drawLabels();
	};

	/** Nearest node to the front under a point, with some slack around each. */
	const hitTest = (x: number, y: number, slack = 5): number => {
		let best = -1;
		let bestScore = Infinity;
		for (let i = 0; i < n; i++) {
			const gap = Math.hypot(sx[i] - x, sy[i] - y) - radius[i];
			if (gap > slack) continue;
			const score = gap - depth[i] * (sphere ? 100 : 0);
			if (score < bestScore) {
				best = i;
				bestScore = score;
			}
		}
		return best;
	};

	/** Room the toolbar and details panel leave for the graph. */
	const padding = () => {
		if (compact) return { top: 24, right: 24, bottom: 24, left: 24 };
		const side = Math.min(70, width * 0.12);
		const panelBeside = !!selectedId && width >= 800;
		return {
			top: options.toolbarHeight() + 40,
			right: side,
			bottom: selectedId && !panelBeside ? 190 : 50,
			left: panelBeside ? 320 : side,
		};
	};

	interface View {
		/** Run a slice of layout, if it hasn't settled. */
		advance: () => void;
		project: () => void;
		backdrop: () => void;
		traceEdge: (a: number, b: number) => void;
		fit: (ids?: Set<string>) => void;
		resize: () => void;
		/** Label sizes changed. */
		remeasure: () => void;
		destroy: () => void;
	}

	// ---- Flat view ----------------------------------------------------------

	function createFlatView(): View {
		// Reuse known overview positions. Newcomers (tags just switched on) start
		// beside a neighbour instead of flying in from the middle.
		if (isOverview) {
			for (const node of nodes) {
				const known = memory.flat.get(node.id);
				if (known && node.x === undefined) Object.assign(node, known);
			}
		}
		const unplaced = nodes.map((_, i) => i).filter((i) => nodes[i].x === undefined);
		if (unplaced.length < n) {
			for (const i of unplaced) {
				const near = [...neighbors[i]].find((j) => nodes[j].x !== undefined);
				if (near === undefined) continue;
				nodes[i].x = nodes[near].x! + Math.cos(i) * 30;
				nodes[i].y = nodes[near].y! + Math.sin(i) * 30;
			}
		}
		const startAlpha =
			unplaced.length === n ? 1 : unplaced.length > 0 ? 0.6 : isOverview ? memory.flatAlpha : 0.1;

		const degree = (i: number) => neighbors[i].size || 1;
		const wide = width >= height;
		type SimLink = d3.SimulationLinkDatum<SceneNode> & (typeof edges)[number];
		const simLinks: SimLink[] = edges.map((edge) => ({ ...edge, source: nodes[edge.a], target: nodes[edge.b] }));

		const simulation = d3
			.forceSimulation<SceneNode>(nodes)
			.force(
				'link',
				d3
					.forceLink<SceneNode, SimLink>(simLinks)
					.distance(({ a, b, type }) => {
						if (compact) return 45;
						// A hub's labelled neighbours fill a disc around it, so the
						// distance has to grow with the square root of their number.
						return Math.max(type === 'explicit-link' ? 120 : 70, 30 * Math.sqrt(Math.max(degree(a), degree(b))));
					})
					// Category links gather each category's articles into a cluster.
					// Other links weaken with degree: a tag used once hugs its
					// article, while one shared across many articles doesn't glue
					// every cluster into one blob.
					.strength(({ a, b, type }) => {
						if (compact) return 0.7;
						if (type === 'category') return 0.15;
						return (type === 'tag' && selectedId ? 0.15 : 0.4) / Math.min(degree(a), degree(b));
					})
			)
			// Tags barely repel so they sit snugly around their article; the cap
			// stops disconnected pieces being flung to the far edges.
			.force(
				'charge',
				d3
					.forceManyBody<SceneNode>()
					.strength((d) => {
						if (compact) return -120;
						return d.type === 'category' ? -900 : d.type === 'tag' ? -110 : -220;
					})
					.distanceMax(compact ? 400 : 900)
			)
			.force('center', d3.forceCenter(width / 2, height / 2))
			// Light gravity keeps the clusters on screen without crushing them;
			// stronger along the canvas's short side so the graph fills its shape.
			.force('x', d3.forceX(width / 2).strength(compact ? 0.02 : wide ? 0.015 : 0.08))
			.force('y', d3.forceY(height / 2).strength(compact ? 0.02 : wide ? 0.08 : 0.015))
			.alpha(startAlpha)
			// About 300 ticks to settle, or 130 on a big graph.
			.alphaDecay(1 - 0.001 ** (1 / (n > 1000 ? 130 : 300)))
			// Ticked by hand, so layout and drawing share one frame budget.
			.stop();

		const setCollision = () => {
			simulation.force(
				'collision',
				compact
					? d3.forceCollide<SceneNode>().radius((d) => d.val + 8)
					: (rectCollide(nodes, (d) => {
							const i = indexOf.get(d.id)!;
							return {
								halfWidth: Math.max(d.val, labelWidth[i] / 2) + 5,
								above: d.val + 4,
								below: d.val + LABEL_GAP + labelHeight(i) + 4,
							};
						}) as d3.Force<SceneNode, undefined>)
			);
		};
		setCollision();

		// Most categories hold only one or two articles on small sites, so also
		// pull each collection's articles toward their shared centroid.
		if (isOverview) {
			const articles = nodes.filter((node) => node.type === 'article' && node.collection);
			simulation.force('cluster', ((alpha: number) => {
				const centroids = new Map<string, { x: number; y: number; k: number }>();
				for (const node of articles) {
					const c = centroids.get(node.collection!) ?? { x: 0, y: 0, k: 0 };
					c.x += node.x ?? 0;
					c.y += node.y ?? 0;
					c.k += 1;
					centroids.set(node.collection!, c);
				}
				for (const node of articles) {
					const c = centroids.get(node.collection!)!;
					if (c.k < 2) continue;
					node.vx = (node.vx ?? 0) + (c.x / c.k - (node.x ?? 0)) * 0.05 * alpha;
					node.vy = (node.vy ?? 0) + (c.y / c.k - (node.y ?? 0)) * 0.05 * alpha;
				}
			}) as d3.Force<SceneNode, undefined>);
		}

		let transform = d3.zoomIdentity;
		// Keep the whole graph framed until the reader takes over the viewport.
		let autoFit = !memory.views.has(sceneKey);
		let dragging = false;

		const settling = () => dragging || simulation.alpha() > simulation.alphaMin();
		const tickFor = (budget: number) => {
			const deadline = performance.now() + budget;
			do simulation.tick();
			while (settling() && !dragging && performance.now() < deadline);
		};

		const fitTransform = (ids?: Set<string>) => {
			const shown = ids ? nodes.filter((node) => ids.has(node.id)) : nodes;
			const [x0 = 0, x1 = 0] = d3.extent(shown, (d) => d.x ?? 0);
			const [y0 = 0, y1 = 0] = d3.extent(shown, (d) => d.y ?? 0);
			const pad = padding();
			const w = Math.max(50, width - pad.left - pad.right);
			const h = Math.max(50, height - pad.top - pad.bottom);
			const scale = Math.max(
				minScale,
				Math.min(compact ? 1 : 1.4, w / Math.max(x1 - x0, 1), h / Math.max(y1 - y0, 1))
			);
			return d3.zoomIdentity
				.translate(pad.left + w / 2, pad.top + h / 2)
				.scale(scale)
				.translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
		};

		// Big graphs need to zoom further out to fit.
		const minScale = Math.min(0.1, 2 / Math.sqrt(n));
		const zoom = d3
			.zoom<HTMLCanvasElement, unknown>()
			.scaleExtent([minScale, 5])
			.clickDistance(5)
			.on('zoom', (event: d3.D3ZoomEvent<HTMLCanvasElement, unknown>) => {
				if (event.sourceEvent) {
					autoFit = false;
					memory.views.set(sceneKey, event.transform);
				}
				// Panning moves everything together; only a new scale changes fit.
				if (event.transform.k !== transform.k) labelsDirty = true;
				transform = event.transform;
				moved();
			});

		interface DragSubject {
			node: SceneNode;
			x: number;
			y: number;
		}
		const drag = d3
			.drag<HTMLCanvasElement, unknown, DragSubject | undefined>()
			.clickDistance(5)
			// No node under the pointer: leave the gesture to d3.zoom.
			.subject((event) => {
				const i = hitTest(event.x, event.y);
				return i < 0 ? undefined : { node: nodes[i], x: sx[i], y: sy[i] };
			})
			.on('drag', (event) => {
				const { node, x, y } = event.subject as DragSubject;
				if (!dragging) {
					// Plain clicks shouldn't disturb the layout.
					if (Math.hypot(event.x - x, event.y - y) <= 5) return;
					dragging = true;
					autoFit = false;
					simulation.alphaTarget(0.1).alpha(Math.max(simulation.alpha(), 0.1));
				}
				[node.fx, node.fy] = transform.invert([event.x, event.y]);
				moved();
			})
			.on('end', (event) => {
				const { node } = event.subject as DragSubject;
				dragging = false;
				simulation.alphaTarget(0);
				node.fx = null;
				node.fy = null;
				requestDraw();
			});
		selection.call(drag as never).call(zoom);

		// Settle most of the layout before the first paint so the graph doesn't
		// open on a scramble. Any remainder animates in.
		if (settling()) tickFor(SETTLE_BUDGET);
		selection.call(zoom.transform, memory.views.get(sceneKey) ?? fitTransform());

		const remember = () => {
			if (!isOverview) return;
			for (const node of nodes) memory.flat.set(node.id, { x: node.x ?? 0, y: node.y ?? 0 });
			memory.flatAlpha = simulation.alpha();
		};

		return {
			advance: () => {
				if (!settling()) return;
				tickFor(frameBudget);
				labelsDirty = true;
				if (autoFit) selection.call(zoom.transform, fitTransform());
				moved();
			},
			project: () => {
				// Nodes grow slower than the gaps between them, so zooming in makes
				// room for more labels.
				const grow = Math.sqrt(transform.k);
				nodes.forEach((node, i) => {
					sx[i] = transform.applyX(node.x ?? 0);
					sy[i] = transform.applyY(node.y ?? 0);
					radius[i] = node.val * grow;
				});
			},
			backdrop: () => {},
			traceEdge: (a, b) => {
				ctx.moveTo(sx[a], sy[a]);
				ctx.lineTo(sx[b], sy[b]);
			},
			fit: (ids) => {
				autoFit = !ids;
				const target = fitTransform(ids);
				if (ids) memory.views.set(sceneKey, target);
				else memory.views.delete(sceneKey);
				if (reduceMotion || settling()) selection.call(zoom.transform, target);
				else selection.transition().duration(400).call(zoom.transform, target);
			},
			resize: () => {
				if (autoFit) selection.call(zoom.transform, fitTransform());
			},
			remeasure: setCollision,
			destroy: () => {
				remember();
				simulation.stop();
				selection.on('.drag', null);
			},
		};
	}

	// ---- Sphere view --------------------------------------------------------

	function createSphereView(): View {
		const globe = memory.globe;
		const layout = createSphereLayout(
			nodes,
			edges,
			isOverview ? memory.sphere : new Map(),
			isOverview ? memory.sphereAlpha : 1
		);
		const { x: px, y: py, z: pz } = layout;
		if (!layout.settled()) layout.run(SETTLE_BUDGET);

		// Crowded globes get smaller nodes; zooming in grows them back.
		const crowding = Math.max(0.3, Math.min(1, Math.sqrt(300 / n)));
		let cx = 0;
		let cy = 0;
		let baseRadius = 0;
		const measure = () => {
			const pad = padding();
			const top = pad.top - 10;
			cx = width / 2;
			cy = top + (height - top) / 2;
			baseRadius = Math.max(40, Math.min(width, height - top) * 0.4);
		};
		measure();

		let cosY = 1;
		let sinY = 0;
		let cosP = 1;
		let sinP = 0;
		let globeRadius = 1;
		// Result of the last projectPoint call, to avoid allocating per point.
		let outX = 0;
		let outY = 0;
		let outZ = 0;
		const projectPoint = (x: number, y: number, z: number) => {
			const x1 = x * cosY + z * sinY;
			const z1 = -x * sinY + z * cosY;
			const y2 = y * cosP - z1 * sinP;
			outZ = y * sinP + z1 * cosP;
			const s = (PERSPECTIVE / (PERSPECTIVE - outZ)) * globeRadius;
			outX = cx + x1 * s;
			outY = cy + y2 * s;
		};

		/** Angles that bring the middle of these nodes to the front. */
		const facing = (indices: Iterable<number>) => {
			let x = 0;
			let y = 0;
			let z = 0;
			for (const i of indices) {
				x += px[i];
				y += py[i];
				z += pz[i];
			}
			if (Math.hypot(x, y, z) < 1e-6) return { yaw: globe.yaw, pitch: globe.pitch };
			return {
				yaw: Math.atan2(-x, z),
				pitch: Math.max(-1.5, Math.min(1.5, Math.atan2(y, Math.hypot(x, z)))),
			};
		};
		if (globe.scene !== sceneKey) {
			// Open facing the isolated node, or the biggest hub.
			const front = selectedId ? indexOf.get(selectedId)! : byPriority[0];
			Object.assign(globe, facing([front]), { scale: 1, scene: sceneKey });
		}

		// Drag = rotate, wheel / pinch = zoom. d3.zoom gives us unified mouse +
		// touch gestures; its translation deltas drive rotation.
		let last = { x: 0, y: 0 };
		const zoom = d3
			.zoom<HTMLCanvasElement, unknown>()
			.scaleExtent([0.4, 8])
			.clickDistance(5)
			.on('start', (event: d3.D3ZoomEvent<HTMLCanvasElement, unknown>) => {
				turn?.stop();
				last = { x: event.transform.x, y: event.transform.y };
			})
			.on('zoom', (event: d3.D3ZoomEvent<HTMLCanvasElement, unknown>) => {
				const { x, y, k } = event.transform;
				if (event.sourceEvent && event.sourceEvent.type !== 'wheel' && k === globe.scale) {
					const speed = 1 / (baseRadius * globe.scale);
					globe.yaw += (x - last.x) * speed;
					globe.pitch = Math.max(-1.5, Math.min(1.5, globe.pitch - (y - last.y) * speed));
				}
				last = { x, y };
				globe.scale = k;
				labelsDirty = true;
				moved();
			});
		let turn: d3.Timer | undefined;
		selection.call(zoom);
		selection.call(zoom.transform, d3.zoomIdentity.scale(globe.scale));

		const traceArc = (
			ax: number, ay: number, az: number,
			bx: number, by: number, bz: number,
			endX: number, endY: number,
			split: boolean
		) => {
			// Midpoint of the great-circle arc.
			let mx = ax + bx;
			let my = ay + by;
			let mz = az + bz;
			const len = Math.hypot(mx, my, mz) || 1;
			mx /= len;
			my /= len;
			mz /= len;
			projectPoint(mx, my, mz);
			const midX = outX;
			const midY = outY;
			if (split) {
				traceArc(ax, ay, az, mx, my, mz, midX, midY, false);
				traceArc(mx, my, mz, bx, by, bz, endX, endY, false);
				return;
			}
			// Curve through the midpoint: one quadratic covers a short arc well.
			projectPoint(ax, ay, az);
			ctx.quadraticCurveTo(2 * midX - (outX + endX) / 2, 2 * midY - (outY + endY) / 2, endX, endY);
		};

		return {
			advance: () => {
				if (layout.settled()) return;
				layout.run(frameBudget);
				labelsDirty = true;
				moved();
			},
			project: () => {
				cosY = Math.cos(globe.yaw);
				sinY = Math.sin(globe.yaw);
				cosP = Math.cos(globe.pitch);
				sinP = Math.sin(globe.pitch);
				globeRadius = baseRadius * globe.scale;
				const grow = crowding * Math.sqrt(globe.scale);
				for (let i = 0; i < n; i++) {
					projectPoint(px[i], py[i], pz[i]);
					sx[i] = outX;
					sy[i] = outY;
					depth[i] = (outZ + 1) / 2;
					radius[i] = nodes[i].val * grow * (0.5 + 0.5 * depth[i]);
				}
			},
			backdrop: () => {
				ctx.beginPath();
				ctx.arc(cx, cy, globeRadius * (PERSPECTIVE / Math.sqrt(PERSPECTIVE ** 2 - 1)), 0, TAU);
				ctx.globalAlpha = 0.05;
				ctx.fillStyle = nodeColors[0];
				ctx.fill();
				ctx.globalAlpha = 0.6;
				ctx.strokeStyle = borderColor;
				ctx.lineWidth = 1;
				ctx.stroke();
				ctx.globalAlpha = 1;
			},
			traceEdge: (a, b) => {
				const dot = px[a] * px[b] + py[a] * py[b] + pz[a] * pz[b];
				ctx.moveTo(sx[a], sy[a]);
				traceArc(px[a], py[a], pz[a], px[b], py[b], pz[b], sx[b], sy[b], dot < 0.3);
			},
			fit: (ids) => {
				turn?.stop();
				selection.call(zoom.transform, d3.zoomIdentity);
				if (!ids) return;
				const target = facing([...ids].map((id) => indexOf.get(id)).filter((i) => i !== undefined));
				// Turn the short way round.
				const from = { yaw: globe.yaw, pitch: globe.pitch };
				const yawDelta = Math.atan2(Math.sin(target.yaw - from.yaw), Math.cos(target.yaw - from.yaw));
				const turnTo = (t: number) => {
					globe.yaw = from.yaw + yawDelta * t;
					globe.pitch = from.pitch + (target.pitch - from.pitch) * t;
					labelsDirty = true;
					moved();
				};
				if (reduceMotion) {
					turnTo(1);
					return;
				}
				const timer = d3.timer((elapsed) => {
					const t = Math.min(1, elapsed / 500);
					turnTo(d3.easeCubicInOut(t));
					if (t === 1) timer.stop();
				});
				turn = timer;
			},
			resize: measure,
			remeasure: () => {},
			destroy: () => {
				turn?.stop();
				if (!isOverview) return;
				nodes.forEach((node, i) => memory.sphere.set(node.id, [px[i], py[i], pz[i]]));
				memory.sphereAlpha = layout.alpha();
			},
		};
	}

	const view = sphere ? createSphereView() : createFlatView();

	// ---- Pointer and environment events -------------------------------------

	const setHovered = (i: number) => {
		if (i === hovered) return;
		hovered = i;
		canvas.style.cursor = i >= 0 ? 'pointer' : '';
		options.onHover(i >= 0 ? nodes[i] : null);
		updateHighlight();
	};
	selection
		.on('pointermove.scene', (event: PointerEvent) => {
			// Mid-drag the node under the pointer shouldn't change.
			if (event.pointerType === 'touch' || event.buttons) return;
			setHovered(hitTest(event.offsetX, event.offsetY));
		})
		.on('pointerleave.scene', () => setHovered(-1))
		// d3 swallows the click that ends a drag, so these are real clicks.
		.on('click.scene', (event: PointerEvent) => {
			const i = hitTest(event.offsetX, event.offsetY, event.pointerType === 'touch' ? 12 : 5);
			if (i >= 0) options.onActivate(nodes[i]);
			else options.onBackground();
		});

	const resizeObserver = new ResizeObserver(() => {
		if (canvas.clientWidth === width && canvas.clientHeight === height) return;
		width = canvas.clientWidth;
		height = canvas.clientHeight;
		if (width === 0 || height === 0) return; // collapsed
		view.resize();
		labelsDirty = true;
		// Resizing clears a canvas: repaint now rather than flash blank.
		draw();
	});
	resizeObserver.observe(canvas);

	const restyle = () => {
		readTheme();
		view.remeasure();
		labelsDirty = true;
		requestDraw();
	};
	// Web fonts can arrive after the first paint.
	document.fonts?.addEventListener('loadingdone', restyle);

	updateHighlight();

	return {
		setSearch: (next) => {
			search = next;
			updateHighlight();
		},
		fit: view.fit,
		restyle,
		destroy: () => {
			destroyed = true;
			cancelAnimationFrame(frame);
			clearTimeout(stillTimer);
			resizeObserver.disconnect();
			document.fonts?.removeEventListener('loadingdone', restyle);
			selection.interrupt();
			selection.on('.scene', null).on('.zoom', null);
			view.destroy();
			canvas.style.cursor = '';
			ctx.clearRect(0, 0, canvas.width, canvas.height);
		},
	};
}
