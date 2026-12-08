import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { ArrowRight, Globe, Maximize, Network, Search, X } from 'lucide-react';
import type { GraphJSON, GraphNodeJSON, GraphLinkJSON } from '../lib/graph-data';
import {
	LABEL_LINE_HEIGHT,
	buildAdjacency,
	labelPriority,
	nodeRadius,
	placeLabels,
	rectCollide,
	wrapLabel,
	type LabelBox,
} from '../lib/graph-layout';

type NodeDatum = GraphNodeJSON & d3.SimulationNodeDatum;

interface GraphBrowserProps {
	graph: GraphJSON;
	/** Highlight (and center context on) this article node. */
	focus?: string;
	isSubGraph?: boolean;
}

const FOCUS_COLOR = '#f59e0b';
const LAYOUT_KEY = 'hakushi:graph-layout';
/** Above this many articles the graph opens with tags switched off. */
const TAGS_OFF_ABOVE = 80;
const LABEL_GAP = 4;

/** What a hover or search lights up: the nodes themselves and what they touch. */
interface Highlight {
	primary: Set<string>;
	related: Set<string>;
}

function typeColor(type: GraphNodeJSON['type']): string {
	return type === 'article' ? 'var(--primary)' : type === 'category' ? 'var(--accent)' : 'var(--secondary)';
}

type GraphLayout = 'flat' | 'sphere';

interface Vec3 {
	x: number;
	y: number;
	z: number;
}

/** Evenly spread n points over the unit sphere (Fibonacci lattice). */
function fibonacciSphere(i: number, n: number): Vec3 {
	const y = 1 - (2 * (i + 0.5)) / n;
	const r = Math.sqrt(Math.max(0, 1 - y * y));
	const theta = Math.PI * (3 - Math.sqrt(5)) * i;
	return { x: Math.cos(theta) * r, y, z: Math.sin(theta) * r };
}

function normalize(v: Vec3): Vec3 {
	const len = Math.hypot(v.x, v.y, v.z) || 1;
	return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/** Spherical linear interpolation between two unit vectors. */
function slerp(a: Vec3, b: Vec3, t: number): Vec3 {
	const dot = Math.min(1, Math.max(-1, a.x * b.x + a.y * b.y + a.z * b.z));
	const omega = Math.acos(dot);
	if (omega < 1e-4) return a;
	const sin = Math.sin(omega);
	const wa = Math.sin((1 - t) * omega) / sin;
	const wb = Math.sin(t * omega) / sin;
	return { x: a.x * wa + b.x * wb, y: a.y * wa + b.y * wb, z: a.z * wa + b.z * wb };
}

function readStoredLayout(): GraphLayout {
	const param = new URLSearchParams(window.location.search).get('layout');
	if (param === 'sphere' || param === 'flat') return param;
	try {
		return window.localStorage.getItem(LAYOUT_KEY) === 'sphere' ? 'sphere' : 'flat';
	} catch {
		return 'flat';
	}
}

function cssVar(name: string, fallback: string): string {
	if (typeof window === 'undefined') return fallback;
	return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function TypeToggle({
	label,
	dotColor,
	checked,
	onChange,
}: {
	label: string;
	dotColor: string;
	checked: boolean;
	onChange: (value: boolean) => void;
}) {
	return (
		<button
			type="button"
			aria-pressed={checked}
			onClick={() => onChange(!checked)}
			className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
				checked
					? 'bg-[var(--bg-surface)] text-[var(--text-main)]'
					: 'text-[var(--text-muted)] opacity-50 hover:opacity-90'
			}`}
		>
			<span
				className="w-2 h-2 rounded-full shrink-0"
				style={{ backgroundColor: dotColor, opacity: checked ? 1 : 0.5 }}
			/>
			{label}
		</button>
	);
}

function NodeSummary({
	node,
	connections,
	isFocus,
}: {
	node: GraphNodeJSON;
	connections: number;
	isFocus: boolean;
}) {
	return (
		<>
			<p className="font-semibold text-[var(--text-main)] flex items-baseline gap-1.5">
				<span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: typeColor(node.type) }} />
				{node.name}
			</p>
			<p className="text-[var(--text-muted)] capitalize">Type: {node.type}</p>
			{node.collection && <p className="text-[var(--text-muted)]">Collection: {node.collection}</p>}
			<p className="text-[var(--text-muted)]">
				{connections} direct {connections === 1 ? 'connection' : 'connections'}
			</p>
			{isFocus && (
				<p className="font-semibold" style={{ color: FOCUS_COLOR }}>
					Current article
				</p>
			)}
		</>
	);
}

/**
 * Ported from the reference project's GraphBrowser.tsx. The graph itself is
 * generated at build time from every article collection (articles, their
 * categories, their tags and explicit [[wikilinks]]).
 */
export default function GraphBrowser({ graph, focus, isSubGraph = false }: GraphBrowserProps) {
	const containerRef = useRef<HTMLDivElement>(null);
	const svgRef = useRef<SVGSVGElement>(null);

	const [showCategories, setShowCategories] = useState(true);
	const [showTags, setShowTags] = useState(
		() => isSubGraph || graph.nodes.filter((n) => n.type === 'article').length <= TAGS_OFF_ABOVE
	);
	const [showSingleTags, setShowSingleTags] = useState(false);
	// Clicking a node isolates it and its direct connections.
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [searchQuery, setSearchQuery] = useState('');
	const [hoveredNode, setHoveredNode] = useState<GraphNodeJSON | null>(null);
	const [themeTick, setThemeTick] = useState(0);
	const [layout, setLayoutState] = useState<GraphLayout>('flat');
	// Sphere orientation + zoom, kept across redraws (theme change, filters).
	const sphereViewRef = useRef({ yaw: 0, pitch: -0.35, scale: 1 });

	useEffect(() => {
		if (!isSubGraph) setLayoutState(readStoredLayout());
	}, [isSubGraph]);

	const setLayout = (value: GraphLayout) => {
		setHoveredNode(null);
		setLayoutState(value);
		try {
			window.localStorage.setItem(LAYOUT_KEY, value);
		} catch {
			/* storage unavailable - layout just isn't remembered */
		}
	};
	const sphereMode = layout === 'sphere' && !isSubGraph;
	// Viewports the reader has panned/zoomed to, per scene ('' is the overview),
	// reapplied on redraw so they don't lose their place.
	const viewsRef = useRef(new Map<string, d3.ZoomTransform>());
	// Overview node positions, so filters and isolating a node don't reshuffle it.
	const positionsRef = useRef(new Map<string, { x: number; y: number }>());
	const toolbarRef = useRef<HTMLDivElement>(null);
	const searchHighlightRef = useRef<Highlight | null>(null);
	// Set by the current D3 scene for use from React.
	const sceneRef = useRef<{ refresh: () => void; fit: (ids?: Set<string>) => void } | null>(null);

	const select = (id: string | null) => {
		setHoveredNode(null);
		setSelectedId(id);
	};

	useEffect(() => {
		if (!selectedId) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') select(null);
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [selectedId]);

	// Re-render colors when the appearance scheme changes: applyTheme() writes
	// CSS custom properties + the dark class onto <html>, which we observe here
	// and turn into a D3 redraw (the SVG fills are sampled at draw time).
	useEffect(() => {
		const observer = new MutationObserver(() => setThemeTick((v) => v + 1));
		observer.observe(document.documentElement, {
			attributeFilter: ['style', 'class'],
		});
		return () => observer.disconnect();
	}, []);

	// Connections in the whole graph, whatever the filters currently hide.
	const fullAdjacency = useMemo(() => buildAdjacency(graph.links), [graph]);
	const degreeOf = (id: string) => fullAdjacency.get(id)?.size ?? 0;
	const selectedNode = selectedId ? graph.nodes.find((n) => n.id === selectedId) : undefined;
	const singleTagCount = useMemo(
		() => graph.nodes.filter((n) => n.type === 'tag' && (fullAdjacency.get(n.id)?.size ?? 0) < 2).length,
		[graph, fullAdjacency]
	);

	// Construct Nodes and Links
	const { nodes, links } = useMemo(() => {
		const nodeList: NodeDatum[] = [];
		const linkList: (GraphLinkJSON & d3.SimulationLinkDatum<NodeDatum>)[] = [];
		const neighbors = selectedId ? fullAdjacency.get(selectedId) : undefined;

		for (const raw of graph.nodes) {
			const degree = fullAdjacency.get(raw.id)?.size ?? 0;
			if (selectedId) {
				// An isolated neighbourhood is complete: filters don't apply.
				if (raw.id !== selectedId && !neighbors?.has(raw.id)) continue;
			} else if (!isSubGraph) {
				if (raw.type === 'category' && !showCategories) continue;
				if (raw.type === 'tag' && (!showTags || (!showSingleTags && degree < 2))) continue;
			}
			nodeList.push({ ...raw, val: isSubGraph ? raw.val : nodeRadius(raw.type, degree) });
		}

		const ids = new Set(nodeList.map((n) => n.id));
		for (const link of graph.links) {
			if (ids.has(link.source) && ids.has(link.target)) linkList.push({ ...link });
		}

		return { nodes: nodeList, links: linkList };
	}, [graph, fullAdjacency, isSubGraph, showCategories, showTags, showSingleTags, selectedId]);

	// Search highlights rather than filters, so matches keep their context. It
	// runs over the whole graph: a hidden tag still lights up its articles.
	const search = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		if (!q) return null;
		const visible = new Set(nodes.map((n) => n.id));
		const primary = new Set<string>();
		const related = new Set<string>();
		for (const node of graph.nodes) {
			if (!node.name.toLowerCase().includes(q) && !node.id.toLowerCase().includes(q)) continue;
			if (visible.has(node.id)) primary.add(node.id);
			for (const id of fullAdjacency.get(node.id) ?? []) if (visible.has(id)) related.add(id);
		}
		for (const id of primary) related.delete(id);
		return { primary, related };
	}, [graph, fullAdjacency, nodes, searchQuery]);

	// D3 Render & Simulation
	useEffect(() => {
		if (!svgRef.current || !containerRef.current || nodes.length === 0) return;

		const width = containerRef.current.clientWidth || 800;
		const height = containerRef.current.clientHeight || (isSubGraph ? 260 : 600);

		const svg = d3.select(svgRef.current);
		svg.selectAll('*').remove();

		// Color helpers
		const primaryColor = cssVar('--primary', '#6366f1');
		const accentColor = cssVar('--accent', '#06b6d4');
		const secondaryColor = cssVar('--secondary', '#a855f7');
		const borderColor = cssVar('--border', '#334155');
		const mutedColor = cssVar('--text-muted', '#94a3b8');

		const getNodeColor = (node: NodeDatum) => {
			if (node.id === focus) return FOCUS_COLOR;
			if (node.type === 'article') return primaryColor;
			if (node.type === 'category') return accentColor;
			if (node.type === 'tag') return secondaryColor;
			return '#94a3b8';
		};

		// forceLink mutates endpoint ids into node objects (and the memoised
		// links survive redraws), so always read endpoints through endId.
		const endId = (endpoint: unknown): string =>
			typeof endpoint === 'object' && endpoint !== null
				? ((endpoint as { id: string }).id ?? String(endpoint))
				: String(endpoint);
		const adjacency = buildAdjacency(
			links.map((link) => ({ ...link, source: endId(link.source), target: endId(link.target) }))
		);

		// Wrapped, measured labels, and the order they claim space in.
		const measure = document.createElement('canvas').getContext('2d');
		const fontFamily = getComputedStyle(containerRef.current).fontFamily;
		const fontSize = isSubGraph ? 10 : 12;
		const fontWeight = (d: NodeDatum) => (d.type === 'tag' ? 400 : d.type === 'category' ? 700 : 600);
		const labelInfo = new Map(
			nodes.map((d) => {
				const lines = wrapLabel(d.name);
				if (measure) measure.font = `${fontWeight(d)} ${fontSize}px ${fontFamily}`;
				const width = Math.max(...lines.map((l) => measure?.measureText(l).width ?? l.length * 7), 0);
				return [d.id, { lines, width, height: lines.length * LABEL_LINE_HEIGHT }] as const;
			})
		);
		const priority = new Map(
			nodes.map((d) => [d.id, labelPriority(d.type, fullAdjacency.get(d.id)?.size ?? 0)] as const)
		);
		const byPriority = [...nodes].sort(
			(a, b) => priority.get(b.id)! - priority.get(a.id)! || a.id.localeCompare(b.id)
		);

		let hoveredId: string | null = null;
		const currentHighlight = (): Highlight | null => {
			if (hoveredId) {
				return { primary: new Set([hoveredId]), related: adjacency.get(hoveredId) ?? new Set() };
			}
			const found = searchHighlightRef.current;
			return found && found.primary.size + found.related.size > 0 ? found : null;
		};
		/** Label candidates, most important first; a highlight narrows them. */
		const labelOrder = (hl: Highlight | null): NodeDatum[] => {
			if (!hl) return isSubGraph ? [] : byPriority;
			return [
				...byPriority.filter((d) => hl.primary.has(d.id)),
				...byPriority.filter((d) => hl.related.has(d.id) && !hl.primary.has(d.id)),
			];
		};
		const appendLabels = (
			groups: d3.Selection<SVGGElement, NodeDatum, SVGGElement, unknown>
		): d3.Selection<SVGTextElement, NodeDatum, SVGGElement, unknown> => {
			const text = groups
				.append('text')
				.attr('text-anchor', 'middle')
				.attr('font-size', `${fontSize}px`)
				.attr('font-weight', fontWeight)
				.attr('fill', 'currentColor')
				// A background-coloured outline keeps text readable over edges.
				.attr('stroke', cssVar('--bg-main', '#ffffff'))
				.attr('stroke-width', 3)
				.attr('stroke-linejoin', 'round')
				.attr('paint-order', 'stroke')
				.attr('class', 'text-[var(--text-main)] pointer-events-none select-none');
			text
				.selectAll('tspan')
				.data((d) => labelInfo.get(d.id)!.lines)
				.enter()
				.append('tspan')
				.attr('x', 0)
				.attr('y', (_, i) => i * LABEL_LINE_HEIGHT + fontSize)
				.text((line) => line);
			return text;
		};
		const activate = (d: NodeDatum) => {
			if (isSubGraph) {
				// The small article sidebar graph has no details panel.
				if (d.url) window.location.assign(d.url);
			} else {
				select(d.id);
			}
		};
		if (!isSubGraph) {
			svg.on('click.clear', (event: MouseEvent) => {
				if (event.target === svgRef.current) select(null);
			});
		}

		/**
		 * Spherical layout: nodes live on the surface of a unit sphere. A small
		 * custom force loop (pairwise repulsion + link springs, re-projected onto
		 * the sphere every step) spreads them out, and the globe is drawn with a
		 * mild perspective projection. Drag rotates, wheel / pinch zooms, and it
		 * drifts slowly while idle.
		 */
		function renderSphere() {
			const view = sphereViewRef.current;
			const n = nodes.length;
			const index = new Map(nodes.map((node, i) => [node.id, i]));
			// Seed deterministically, grouping articles near their category so
			// the layout settles quickly into readable clusters.
			const order = [...nodes.keys()].sort((a, b) => {
				const ka = nodes[a].collection ?? nodes[a].type;
				const kb = nodes[b].collection ?? nodes[b].type;
				return ka.localeCompare(kb) || nodes[a].id.localeCompare(nodes[b].id);
			});
			const pos: Vec3[] = new Array(n);
			order.forEach((nodeIdx, i) => {
				pos[nodeIdx] = fibonacciSphere(i, n);
			});
			const edges = links
				.map((link) => ({
					a: index.get(endId(link.source)),
					b: index.get(endId(link.target)),
					type: link.type,
				}))
				.filter((e): e is { a: number; b: number; type: GraphLinkJSON['type'] } =>
					e.a !== undefined && e.b !== undefined
				);

			// Spring rest length (chord) that would tile the sphere evenly.
			const restLength = Math.min(0.9, 2.6 / Math.sqrt(Math.max(n, 1)));
			let alpha = 1;
			const layoutStep = () => {
				const force: Vec3[] = pos.map(() => ({ x: 0, y: 0, z: 0 }));
				const repulse = 0.25 / n;
				for (let i = 0; i < n; i++) {
					for (let j = i + 1; j < n; j++) {
						const dx = pos[i].x - pos[j].x;
						const dy = pos[i].y - pos[j].y;
						const dz = pos[i].z - pos[j].z;
						const d2 = dx * dx + dy * dy + dz * dz + 1e-4;
						const f = repulse / (d2 * Math.sqrt(d2));
						force[i].x += dx * f;
						force[i].y += dy * f;
						force[i].z += dz * f;
						force[j].x -= dx * f;
						force[j].y -= dy * f;
						force[j].z -= dz * f;
					}
				}
				for (const { a, b } of edges) {
					const dx = pos[b].x - pos[a].x;
					const dy = pos[b].y - pos[a].y;
					const dz = pos[b].z - pos[a].z;
					const d = Math.hypot(dx, dy, dz) || 1e-4;
					const f = (0.4 * (d - restLength)) / d;
					force[a].x += dx * f;
					force[a].y += dy * f;
					force[a].z += dz * f;
					force[b].x -= dx * f;
					force[b].y -= dy * f;
					force[b].z -= dz * f;
				}
				const maxStep = 0.08 * alpha;
				for (let i = 0; i < n; i++) {
					const f = force[i];
					const len = Math.hypot(f.x, f.y, f.z);
					const k = len > maxStep ? maxStep / len : 1;
					pos[i] = normalize({
						x: pos[i].x + f.x * k,
						y: pos[i].y + f.y * k,
						z: pos[i].z + f.z * k,
					});
				}
				alpha *= 0.985;
			};
			// Settle most of the layout up front so the globe doesn't open on a
			// scramble; the remainder animates in.
			const budget = Math.max(20, Math.min(200, Math.floor(4e6 / Math.max(n * n, 1))));
			for (let i = 0; i < budget && alpha > 0.05; i++) layoutStep();

			// Leave room for the control bar overlaying the top of the canvas.
			const TOOLBAR = 80;
			const cx = width / 2;
			const cy = TOOLBAR + (height - TOOLBAR) / 2;
			const baseRadius = Math.min(width, height - TOOLBAR) * 0.36;
			const PERSPECTIVE = 3.2;

			const project = (p: Vec3) => {
				const cosY = Math.cos(view.yaw);
				const sinY = Math.sin(view.yaw);
				const cosP = Math.cos(view.pitch);
				const sinP = Math.sin(view.pitch);
				const x1 = p.x * cosY + p.z * sinY;
				const z1 = -p.x * sinY + p.z * cosY;
				const y2 = p.y * cosP - z1 * sinP;
				const z2 = p.y * sinP + z1 * cosP;
				const s = PERSPECTIVE / (PERSPECTIVE - z2);
				const r = baseRadius * view.scale;
				return { x: cx + x1 * r * s, y: cy + y2 * r * s, z: z2, s };
			};

			// Globe backdrop
			const defs = svg.append('defs');
			const gradient = defs
				.append('radialGradient')
				.attr('id', 'graph-globe-fill')
				.attr('cx', '35%')
				.attr('cy', '30%')
				.attr('r', '75%');
			gradient.append('stop').attr('offset', '0%').attr('stop-color', primaryColor).attr('stop-opacity', 0.1);
			gradient.append('stop').attr('offset', '100%').attr('stop-color', primaryColor).attr('stop-opacity', 0.02);

			const globe = svg
				.append('circle')
				.attr('fill', 'url(#graph-globe-fill)')
				.attr('stroke', borderColor)
				.attr('stroke-opacity', 0.6);

			const g = svg.append('g').attr('class', 'graph-container');
			const linkLayer = g.append('g').attr('fill', 'none');
			const nodeLayer = g.append('g');

			const ARC_SEGMENTS = 10;
			const line = d3
				.line<{ x: number; y: number }>()
				.x((p) => p.x)
				.y((p) => p.y)
				.curve(d3.curveCatmullRom);
			const linkElements = linkLayer
				.selectAll<SVGPathElement, (typeof edges)[number]>('path')
				.data(edges)
				.enter()
				.append('path')
				// --border is too faint once depth-faded; use the muted text tone.
				.attr('stroke', mutedColor)
				.attr('stroke-width', (d) => (d.type === 'explicit-link' ? 2 : 1))
				.attr('stroke-dasharray', (d) => (d.type === 'tag' ? '3,3' : 'none'));

			const nodeElements = nodeLayer
				.selectAll<SVGGElement, NodeDatum>('g')
				.data(nodes)
				.enter()
				.append('g')
				.attr('cursor', 'pointer');

			nodeElements
				.filter((d) => d.id === focus)
				.append('circle')
				.attr('class', 'pointer-events-none')
				.attr('r', (d) => d.val + 5)
				.attr('fill', 'none')
				.attr('stroke', FOCUS_COLOR)
				.attr('stroke-width', 1.5)
				.attr('stroke-dasharray', '3,3');

			nodeElements
				.append('circle')
				.attr('r', (d) => d.val)
				.attr('fill', (d) => getNodeColor(d))
				.attr('stroke', '#ffffff')
				.attr('stroke-width', 1.5);

			const labels = appendLabels(nodeElements).attr('transform', (d) => `translate(0,${d.val + LABEL_GAP})`);

			const depthOpacity = (z: number) => 0.18 + 0.82 * ((z + 1) / 2) ** 1.5;

			const draw = () => {
				const r = baseRadius * view.scale;
				globe.attr('cx', cx).attr('cy', cy).attr('r', r * (PERSPECTIVE / Math.sqrt(PERSPECTIVE ** 2 - 1)));
				const projected = pos.map(project);
				const hl = currentHighlight();
				const hoveredIndex = hoveredId ? index.get(hoveredId) : undefined;
				const highlightColor = hoveredIndex !== undefined ? getNodeColor(nodes[hoveredIndex]) : mutedColor;
				const touches = (a: number, b: number) =>
					hoveredIndex !== undefined && (a === hoveredIndex || b === hoveredIndex);

				const nodeScale = (p: { z: number; s: number }) => 0.55 + 0.45 * ((p.z + 1) / 2) * p.s;

				nodeElements
					.attr('transform', (_, i) => {
						const p = projected[i];
						return `translate(${p.x},${p.y}) scale(${nodeScale(p)})`;
					})
					.attr('opacity', (d, i) => {
						const base = depthOpacity(projected[i].z);
						if (!hl) return base;
						if (hl.primary.has(d.id) || hl.related.has(d.id) || d.id === focus) return Math.max(base, 0.9);
						return base * 0.12;
					});
				// Only label the near hemisphere, and only where there's room.
				const boxes: LabelBox[] = [];
				for (const d of labelOrder(hl)) {
					const p = projected[index.get(d.id)!];
					if (!hl && p.z <= 0.15) continue;
					const { width: w, height: h } = labelInfo.get(d.id)!;
					const k = nodeScale(p);
					boxes.push({
						id: d.id,
						left: p.x - (w / 2) * k,
						top: p.y + (d.val + LABEL_GAP) * k,
						width: w * k,
						height: h * k,
					});
				}
				const shown = placeLabels(boxes);
				labels.attr('opacity', (d) => {
					if (!shown.has(d.id)) return 0;
					return hl ? 1 : Math.min(1, (projected[index.get(d.id)!].z - 0.15) * 2.5);
				});
				// Paint far nodes first so near ones sit on top.
				nodeElements.sort((a, b) => projected[index.get(a.id)!].z - projected[index.get(b.id)!].z);

				linkElements
					.attr('d', ({ a, b }) => {
						const pts = [];
						for (let k = 0; k <= ARC_SEGMENTS; k++) pts.push(project(slerp(pos[a], pos[b], k / ARC_SEGMENTS)));
						return line(pts);
					})
					.attr('stroke-opacity', ({ a, b }) => {
						const depth = depthOpacity((projected[a].z + projected[b].z) / 2) * 0.4;
						if (hoveredId) return touches(a, b) ? 1 : 0.03;
						if (!hl) return depth;
						return hl.primary.has(nodes[a].id) || hl.primary.has(nodes[b].id) ? Math.max(depth, 0.5) : 0.03;
					})
					.attr('stroke', ({ a, b }) => (touches(a, b) ? highlightColor : mutedColor))
					.attr('stroke-width', (d) => (d.type === 'explicit-link' ? 2 : 1) + (touches(d.a, d.b) ? 1.5 : 0))
					.attr('stroke-dasharray', (d) => (d.type === 'tag' && !touches(d.a, d.b) ? '3,3' : 'none'));
				if (hoveredId) linkElements.filter((d) => touches(d.a, d.b)).raise();
			};

			// Drag = rotate, wheel / pinch = zoom. d3.zoom gives us unified
			// mouse + touch gestures; its translation deltas drive rotation.
			let last = { x: 0, y: 0 };
			let interacting = false;
			let dragMoved = false;
			const zoom = d3
				.zoom<SVGSVGElement, unknown>()
				.scaleExtent([0.4, 4])
				.on('start', (event) => {
					interacting = true;
					dragMoved = false;
					last = { x: event.transform.x, y: event.transform.y };
				})
				.on('zoom', (event) => {
					const t = event.transform;
					const dx = t.x - last.x;
					const dy = t.y - last.y;
					last = { x: t.x, y: t.y };
					if (event.sourceEvent && event.sourceEvent.type !== 'wheel' && Math.hypot(dx, dy) > 0) {
						dragMoved = true;
						const speed = 1 / (baseRadius * view.scale);
						view.yaw += dx * speed;
						view.pitch = Math.max(-1.5, Math.min(1.5, view.pitch - dy * speed));
					}
					view.scale = t.k;
					draw();
				})
				.on('end', () => {
					interacting = false;
				});
			svg.call(zoom as never);
			svg.call(zoom.transform as never, d3.zoomIdentity.scale(view.scale));

			nodeElements
				.on('mouseenter', (_, d) => {
					hoveredId = d.id;
					setHoveredNode(d);
					draw();
				})
				.on('mouseleave', () => {
					hoveredId = null;
					setHoveredNode(null);
					draw();
				})
				.on('click', (_, d) => {
					if (dragMoved) {
						dragMoved = false;
						return;
					}
					activate(d);
				});

			sceneRef.current = {
				refresh: draw,
				fit: () => {
					svg.call(zoom.transform as never, d3.zoomIdentity);
				},
			};

			const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
			let lastTime = 0;
			const timer = d3.timer((elapsed) => {
				const dt = Math.min(64, elapsed - lastTime);
				lastTime = elapsed;
				let changed = false;
				if (alpha > 0.02) {
					layoutStep();
					changed = true;
				}
				if (!reduceMotion && !interacting && !hoveredId) {
					view.yaw += dt * 0.00004;
					changed = true;
				}
				if (changed) draw();
			});
			draw();

			return () => {
				timer.stop();
				sceneRef.current = null;
			};
		}

		if (sphereMode) {
			return renderSphere();
		}

		const g = svg.append('g').attr('class', 'graph-container');
		const sceneKey = selectedId ?? '';

		// Reuse known overview positions. Newcomers (tags just switched on) start
		// beside a neighbour instead of flying in from the middle.
		let unplaced = 0;
		if (!isSubGraph && !selectedId) {
			for (const node of nodes) {
				if (node.x !== undefined) continue;
				const known = positionsRef.current.get(node.id);
				if (known) {
					node.x = known.x;
					node.y = known.y;
				}
			}
			nodes.forEach((node, i) => {
				if (node.x !== undefined) return;
				unplaced++;
				for (const id of adjacency.get(node.id) ?? []) {
					const near = positionsRef.current.get(id);
					if (!near) continue;
					node.x = near.x + Math.cos(i) * 30;
					node.y = near.y + Math.sin(i) * 30;
					break;
				}
			});
		} else {
			unplaced = nodes.filter((n) => n.x === undefined).length;
		}
		const startAlpha = unplaced === 0 ? 0.02 : unplaced === nodes.length ? 1 : 0.6;

		const degree = (id: string) => adjacency.get(id)?.size ?? 1;

		// Force Simulation
		const simulation = d3
			.forceSimulation<NodeDatum>(nodes)
			.force(
				'link',
				d3
					.forceLink<NodeDatum, GraphLinkJSON & d3.SimulationLinkDatum<NodeDatum>>(links)
					.id((d) => d.id)
					.distance((d) => {
						if (isSubGraph) return 45;
						// A hub's labelled neighbours fill a disc around it, so the
						// distance has to grow with the square root of their number.
						const hub = Math.max(degree(endId(d.source)), degree(endId(d.target)));
						return Math.max(d.type === 'explicit-link' ? 120 : 70, 30 * Math.sqrt(hub));
					})
					// Category links are firm springs so each category's articles
					// gather into a cluster. Other links use d3's degree-based
					// default: a tag used once hugs its article, while a tag shared
					// across many articles pulls weakly and doesn't glue every
					// cluster into one blob.
					.strength((d) => {
						if (isSubGraph) return 0.7;
						if (d.type === 'category') return 0.15;
						const deg = Math.min(degree(endId(d.source)), degree(endId(d.target)));
						return (d.type === 'tag' ? (selectedId ? 0.15 : 0.4) : 0.4) / deg;
					})
			)
			// Tags barely repel so they sit snugly around their article; the cap
			// stops disconnected pieces being flung to the far edges.
			.force(
				'charge',
				d3
					.forceManyBody<NodeDatum>()
					.strength((d) => {
						if (isSubGraph) return -120;
						return d.type === 'category' ? -900 : d.type === 'tag' ? -110 : -220;
					})
					.distanceMax(isSubGraph ? 400 : 900)
			)
			.force('center', d3.forceCenter(width / 2, height / 2))
			// Light gravity keeps the clusters on screen without crushing them;
			// stronger along the canvas's short side so the graph fills its shape.
			.force('x', d3.forceX(width / 2).strength(isSubGraph ? 0.02 : width >= height ? 0.015 : 0.08))
			.force('y', d3.forceY(height / 2).strength(isSubGraph ? 0.02 : width >= height ? 0.08 : 0.015))
			.alpha(startAlpha)
			.stop();

		if (isSubGraph) {
			simulation.force('collision', d3.forceCollide<NodeDatum>().radius((d) => d.val + 8));
		} else {
			simulation.force(
				'collision',
				rectCollide(nodes, (d) => {
					const label = labelInfo.get(d.id)!;
					return {
						halfWidth: Math.max(d.val, label.width / 2) + 5,
						above: d.val + 4,
						below: d.val + LABEL_GAP + label.height + 4,
					};
				}) as d3.Force<NodeDatum, undefined>
			);
		}

		// Most categories hold only one or two articles, so the visible groups
		// are collections: pull each collection's articles toward their shared
		// centroid. Categories and tags follow along via their links.
		if (!isSubGraph && !selectedId) {
			const clusterForce = (alpha: number) => {
				const centroids = new Map<string, { x: number; y: number; k: number }>();
				for (const node of nodes) {
					if (node.type !== 'article' || !node.collection) continue;
					const c = centroids.get(node.collection) ?? { x: 0, y: 0, k: 0 };
					c.x += node.x ?? 0;
					c.y += node.y ?? 0;
					c.k += 1;
					centroids.set(node.collection, c);
				}
				for (const node of nodes) {
					if (node.type !== 'article' || !node.collection) continue;
					const c = centroids.get(node.collection)!;
					if (c.k < 2) continue;
					node.vx = (node.vx ?? 0) + (c.x / c.k - (node.x ?? 0)) * 0.05 * alpha;
					node.vy = (node.vy ?? 0) + (c.y / c.k - (node.y ?? 0)) * 0.05 * alpha;
				}
			};
			simulation.force('cluster', clusterForce as d3.Force<NodeDatum, undefined>);
		}

		// Links render
		const linkElements = g
			.append('g')
			.selectAll<SVGLineElement, GraphLinkJSON & d3.SimulationLinkDatum<NodeDatum>>('line')
			.data(links)
			.enter()
			.append('line')
			.attr('vector-effect', 'non-scaling-stroke')
			.style('transition', 'stroke-opacity 150ms ease, stroke 150ms ease, stroke-width 150ms ease');

		// Nodes render
		let dragMoved = false;
		let dragStartX = 0;
		let dragStartY = 0;
		// Keep the whole graph framed until the reader takes over the viewport.
		let autoFit = !viewsRef.current.has(sceneKey);

		const nodeElements = g
			.append('g')
			.selectAll<SVGGElement, NodeDatum>('g')
			.data(nodes)
			.enter()
			.append('g')
			.attr('cursor', 'pointer')
			.call(
				d3
					.drag<SVGGElement, NodeDatum>()
					.on('start', (event) => {
						dragMoved = false;
						const source = event.sourceEvent as PointerEvent | undefined;
						dragStartX = source?.clientX ?? 0;
						dragStartY = source?.clientY ?? 0;
					})
					.on('drag', (event, d) => {
						const source = event.sourceEvent as PointerEvent | undefined;
						if (!dragMoved) {
							// Plain clicks shouldn't disturb the layout.
							if (source && Math.hypot(source.clientX - dragStartX, source.clientY - dragStartY) <= 5) return;
							dragMoved = true;
							autoFit = false;
							simulation.alphaTarget(0.1).restart();
						}
						d.fx = event.x;
						d.fy = event.y;
					})
					.on('end', (_, d) => {
						simulation.alphaTarget(0);
						d.fx = null;
						d.fy = null;
					}) as never
			);

		// Current-article halo ring (sits under the node circle)
		const focusRings = nodeElements
			.filter((d) => d.id === focus)
			.append('circle')
			.attr('class', 'pointer-events-none')
			.attr('r', (d) => d.val + 5)
			.attr('fill', 'none')
			.attr('stroke', FOCUS_COLOR)
			.attr('stroke-width', 1.5)
			.attr('stroke-dasharray', '3,3')
			.attr('opacity', 0.9);

		focusRings
			.append('animate')
			.attr('attributeName', 'r')
			.attr('values', (d) => `${d.val + 5};${d.val + 8};${d.val + 5}`)
			.attr('dur', '2.4s')
			.attr('repeatCount', 'indefinite');

		// Invisible, larger hit area: nodes get small when zoomed out.
		nodeElements
			.append('circle')
			.attr('r', (d) => d.val + 5)
			.attr('fill', 'transparent');

		// Node Circles
		nodeElements
			.append('circle')
			.attr('r', (d) => d.val)
			.attr('fill', (d) => getNodeColor(d))
			.attr('stroke', '#ffffff')
			.attr('stroke-width', 1.5);

		// Labels get their own layer so no node covers them.
		const labelGroups = g
			.append('g')
			.selectAll<SVGGElement, NodeDatum>('g')
			.data(nodes)
			.enter()
			.append('g')
			.attr('class', 'pointer-events-none');
		appendLabels(labelGroups as never);

		let k = 1;
		// Labels keep a constant size on screen and nodes grow slower than the
		// gaps between them, so zooming in makes room for more labels.
		const updateLabels = () => {
			const nodeScale = Math.sqrt(k);
			const hl = currentHighlight();
			const boxes = labelOrder(hl).map((d): LabelBox => {
				const { width: w, height: h } = labelInfo.get(d.id)!;
				return {
					id: d.id,
					left: (d.x ?? 0) * k - w / 2 - 4,
					top: (d.y ?? 0) * k + d.val * nodeScale + LABEL_GAP,
					width: w + 8,
					height: h + 2,
					// Landmarks stay labelled even in a crowd.
					overNodes:
						d.type === 'category' ||
						d.id === selectedId ||
						(d.type === 'tag' && (fullAdjacency.get(d.id)?.size ?? 0) >= 10),
				};
			});
			// With a highlight on, the other nodes are faded and can be covered.
			const obstacles = hl
				? []
				: nodes.map((d): LabelBox => {
						const r = d.val * nodeScale;
						return { id: d.id, left: (d.x ?? 0) * k - r, top: (d.y ?? 0) * k - r, width: r * 2, height: r * 2 };
					});
			const shown = placeLabels(boxes, obstacles);
			labelGroups
				.attr('display', (d) => (shown.has(d.id) ? null : 'none'))
				.filter((d) => shown.has(d.id))
				.attr(
					'transform',
					(d) => `translate(${d.x ?? 0},${(d.y ?? 0) + (d.val * nodeScale + LABEL_GAP) / k}) scale(${1 / k})`
				);
		};
		const updateNodes = () => {
			const scale = 1 / Math.sqrt(k);
			nodeElements.attr('transform', (d) => `translate(${d.x ?? 0},${d.y ?? 0}) scale(${scale})`);
		};

		// Light up the hovered node (or the search matches), direct neighbours and
		// connecting edges while fading everything else. The focused article
		// always stays lit so the reader keeps their bearings.
		const applyHighlight = () => {
			const hl = currentHighlight();
			nodeElements.attr('opacity', (d) => {
				if (!hl || hl.primary.has(d.id) || d.id === focus) return 1;
				if (hl.related.has(d.id)) return hoveredId ? 1 : 0.55;
				return 0.1;
			});
			// Connected edges take the hovered node's colour, thicken and solidify
			// (tag dashes included) and are raised above the faded edges.
			const hovered = hoveredId ? nodes.find((n) => n.id === hoveredId) : undefined;
			const highlightColor = hovered ? getNodeColor(hovered) : primaryColor;
			const touches = (d: { source: unknown; target: unknown }) =>
				!!hl && (hl.primary.has(endId(d.source)) || hl.primary.has(endId(d.target)));
			const baseWidth = (d: GraphLinkJSON) => (d.type === 'explicit-link' ? 2 : 1);
			linkElements
				.attr('stroke', (d) => (touches(d) ? highlightColor : mutedColor))
				.attr('stroke-opacity', (d) => (!hl ? 0.3 : touches(d) ? (hoveredId ? 1 : 0.5) : 0.06))
				.attr('stroke-width', (d) => baseWidth(d) + (hoveredId && touches(d) ? 1 : 0))
				.attr('stroke-dasharray', (d) => (d.type === 'tag' && !touches(d) ? '3,3' : 'none'));
			if (hl) linkElements.filter(touches).raise();
			updateLabels();
		};

		// Zoom behavior
		const zoom = d3
			.zoom<SVGSVGElement, unknown>()
			.scaleExtent([0.1, 5])
			.on('zoom', (event) => {
				if (event.sourceEvent) {
					autoFit = false;
					viewsRef.current.set(sceneKey, event.transform);
				}
				g.attr('transform', event.transform);
				// Panning moves everything together; only a new scale changes fit.
				if (event.transform.k !== k) {
					k = event.transform.k;
					updateNodes();
					updateLabels();
				}
			});
		svg.call(zoom as never);

		const fitTransform = (ids?: Set<string>) => {
			const shown = ids ? nodes.filter((n) => ids.has(n.id)) : nodes;
			const [x0 = 0, x1 = 0] = d3.extent(shown, (n) => n.x ?? 0);
			const [y0 = 0, y1 = 0] = d3.extent(shown, (n) => n.y ?? 0);
			const w = containerRef.current?.clientWidth || width;
			const h = containerRef.current?.clientHeight || height;
			// Clear the toolbar above, and leave room for labels at the edges.
			const side = isSubGraph ? 24 : Math.min(70, w * 0.12);
			const top = isSubGraph ? 24 : (toolbarRef.current?.offsetHeight ?? 60) + 40;
			// Keep an isolated neighbourhood clear of its details panel.
			const panelBeside = !!selectedId && w >= 800;
			const left = panelBeside ? 320 : side;
			const bottom = isSubGraph ? 24 : selectedId && !panelBeside ? 190 : 50;
			const scale = Math.max(
				0.1,
				Math.min(
					isSubGraph ? 1 : 1.4,
					(w - left - side) / Math.max(x1 - x0, 1),
					(h - top - bottom) / Math.max(y1 - y0, 1)
				)
			);
			return d3.zoomIdentity
				.translate(left + (w - left - side) / 2, top + (h - top - bottom) / 2)
				.scale(scale)
				.translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
		};

		// Event Listeners
		nodeElements
			.on('mouseenter', (_, d) => {
				hoveredId = d.id;
				setHoveredNode(d);
				applyHighlight();
			})
			.on('mouseleave', () => {
				hoveredId = null;
				setHoveredNode(null);
				applyHighlight();
			})
			.on('click', (_, d) => {
				if (dragMoved) {
					dragMoved = false;
					return;
				}
				activate(d);
			});

		const draw = () => {
			linkElements
				.attr('x1', (d) => (d.source as NodeDatum).x ?? 0)
				.attr('y1', (d) => (d.source as NodeDatum).y ?? 0)
				.attr('x2', (d) => (d.target as NodeDatum).x ?? 0)
				.attr('y2', (d) => (d.target as NodeDatum).y ?? 0);
			if (autoFit) svg.call(zoom.transform as never, fitTransform());
			updateNodes();
			updateLabels();
			if (!isSubGraph && !selectedId) {
				for (const n of nodes) positionsRef.current.set(n.id, { x: n.x ?? 0, y: n.y ?? 0 });
			}
		};

		sceneRef.current = {
			refresh: applyHighlight,
			fit: (ids) => {
				autoFit = false;
				const target = fitTransform(ids);
				if (ids) viewsRef.current.set(sceneKey, target);
				else viewsRef.current.delete(sceneKey);
				const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
				svg
					.transition()
					.duration(reduceMotion ? 0 : 400)
					.call(zoom.transform as never, target);
			},
		};

		// Settle most of the layout before the first paint, within a time budget,
		// so the graph doesn't open on a scramble. Any remainder animates in.
		const deadline = performance.now() + 400;
		while (simulation.alpha() > simulation.alphaMin() && performance.now() < deadline) simulation.tick();

		const savedView = viewsRef.current.get(sceneKey);
		svg.call(zoom.transform as never, savedView ?? fitTransform());
		applyHighlight();
		draw();
		simulation.on('tick', draw);
		if (simulation.alpha() > simulation.alphaMin()) simulation.restart();

		return () => {
			simulation.stop();
			svg.interrupt();
			sceneRef.current = null;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [nodes, links, focus, isSubGraph, themeTick, sphereMode]);

	// Declared after the render effect so it always reaches the current scene.
	useEffect(() => {
		searchHighlightRef.current = search;
		sceneRef.current?.refresh();
	}, [search]);

	return (
		<div
			ref={containerRef}
			className={`relative w-full text-[var(--text-main)] ${
				isSubGraph ? 'h-64 rounded-lg' : 'h-[calc(100vh-8rem)] rounded-lg'
			} border border-[var(--border)] overflow-hidden`}
		>
			{/* Control Overlay Bar */}
			{!isSubGraph && (
				<div ref={toolbarRef} className="absolute top-4 left-4 right-4 z-10 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 sm:gap-3 p-3 rounded-lg bg-[var(--bg-surface)]/85 backdrop-blur-md border border-[var(--border)] text-xs">
					<div className="flex items-center gap-2 flex-1 min-w-[220px]">
						<Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
						<input
							type="text"
							placeholder="Search graph nodes..."
							value={searchQuery}
							onChange={(e) => {
								if (selectedId) select(null);
								setSearchQuery(e.target.value);
							}}
							onKeyDown={(e) => {
								if (e.key === 'Escape') setSearchQuery('');
								if (e.key === 'Enter' && search) {
									const ids = search.primary.size > 0 ? search.primary : search.related;
									if (ids.size > 0) sceneRef.current?.fit(ids);
								}
							}}
							aria-label="Search graph nodes"
							title="Press Enter to zoom to the matches"
							className="w-full px-2 py-1 rounded-md bg-[var(--bg-sidebar)] border border-[var(--border)] text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-[var(--primary)] text-xs"
						/>
						{search && (
							<span role="status" className="shrink-0 whitespace-nowrap text-[var(--text-muted)]">
								{search.primary.size} {search.primary.size === 1 ? 'match' : 'matches'}
								{search.related.size > 0 && `, ${search.related.size} related`}
							</span>
						)}
					</div>

					{/* Stacked as one row of its own below sm, inline via contents at sm+ */}
					<div className="flex flex-wrap items-center justify-between gap-2 sm:contents">
						{/* Show / Hide Node Types */}
						<div className="flex items-center gap-1 bg-[var(--bg-sidebar)]/60 p-1 rounded-md">
							<TypeToggle
								label="categories"
								dotColor="var(--accent)"
								checked={showCategories}
								onChange={(value) => {
									select(null);
									setShowCategories(value);
								}}
							/>
							<TypeToggle
								label="tags"
								dotColor="var(--secondary)"
								checked={showTags}
								onChange={(value) => {
									select(null);
									setShowTags(value);
								}}
							/>
							{showTags && singleTagCount > 0 && (
								<TypeToggle
									label="single-use tags"
									dotColor="var(--secondary)"
									checked={showSingleTags}
									onChange={(value) => {
										select(null);
										setShowSingleTags(value);
									}}
								/>
							)}
						</div>

						<div
							role="group"
							aria-label="Graph layout"
							className="flex items-center gap-1 bg-[var(--bg-sidebar)]/60 p-1 rounded-md"
						>
							{(
								[
									['flat', 'Flat', Network],
									['sphere', 'Sphere', Globe],
								] as const
							).map(([value, label, Icon]) => (
								<button
									key={value}
									type="button"
									aria-pressed={layout === value}
									onClick={() => setLayout(value)}
									className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
										layout === value
											? 'bg-[var(--bg-surface)] text-[var(--text-main)]'
											: 'text-[var(--text-muted)] opacity-60 hover:opacity-100'
									}`}
								>
									<Icon className="w-3.5 h-3.5" />
									{label}
								</button>
							))}
						</div>

						<div className="flex items-center gap-2 text-[var(--text-muted)] text-xs">
							<span>{nodes.length} Nodes</span>
							<span className="hidden sm:inline">•</span>
							<span className="hidden sm:inline">{links.length} Edges</span>
							<button
								type="button"
								onClick={() => sceneRef.current?.fit()}
								aria-label="Fit graph to view"
								title="Fit graph to view"
								className="p-1 rounded-md hover:text-[var(--text-main)] hover:bg-[var(--bg-sidebar)] transition-colors"
							>
								<Maximize className="w-3.5 h-3.5" />
							</button>
						</div>
					</div>
				</div>
			)}

			{/* SVG Canvas - touch-none lets d3-zoom own pinch/pan gestures */}
			<svg
				ref={svgRef}
				className="w-full h-full touch-none cursor-grab active:cursor-grabbing"
			/>

			{nodes.length === 0 && (
				<div className="absolute inset-0 flex items-center justify-center text-[var(--text-muted)] text-xs pointer-events-none">
					No nodes match the current filters.
				</div>
			)}

			{/* Details: the isolated node (with actions) and whatever is hovered */}
			{!isSubGraph && (hoveredNode || selectedNode) && (
				<div className="absolute bottom-4 left-4 right-4 z-10 flex flex-col items-start gap-2 text-xs pointer-events-none">
					{hoveredNode && hoveredNode.id !== selectedId && (
						<div className="max-w-sm p-3 rounded-lg bg-[var(--bg-surface)]/95 border border-[var(--border)] backdrop-blur-md space-y-1">
							<NodeSummary node={hoveredNode} connections={degreeOf(hoveredNode.id)} isFocus={hoveredNode.id === focus} />
						</div>
					)}
					{selectedNode && (
						<div className="max-w-sm p-3 rounded-lg bg-[var(--bg-surface)]/95 border border-[var(--border)] backdrop-blur-md space-y-1 pointer-events-auto">
							<NodeSummary node={selectedNode} connections={degreeOf(selectedNode.id)} isFocus={selectedNode.id === focus} />
							<div className="flex items-center gap-2 pt-2">
								{selectedNode.url && (
									<a
										href={selectedNode.url}
										className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--primary)] font-medium text-[var(--primary)] hover:bg-[var(--bg-sidebar)] transition-colors"
									>
										Open {selectedNode.type}
										<ArrowRight className="w-3.5 h-3.5" />
									</a>
								)}
								<button
									type="button"
									onClick={() => select(null)}
									className="flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-sidebar)] transition-colors"
								>
									<X className="w-3.5 h-3.5" />
									Show full graph
								</button>
							</div>
						</div>
					)}
				</div>
			)}
		</div>
	);
}
