import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Globe, Maximize, Network, Search, X } from 'lucide-react';
import type { GraphJSON, GraphNodeJSON } from '../lib/graph-data';
import { buildAdjacency, nodeRadius } from '../lib/graph-layout';
import { FOCUS_COLOR, createGraphScene, createSceneMemory, type GraphScene, type SceneNode } from '../lib/graph-scene';

interface GraphBrowserProps {
	graph: GraphJSON;
	/** Highlight (and center context on) this article node. */
	focus?: string;
	isSubGraph?: boolean;
}

const LAYOUT_KEY = 'hakushi:graph-layout';
/** Above this many articles the graph opens with tags switched off. */
const TAGS_OFF_ABOVE = 80;

function typeColor(type: GraphNodeJSON['type']): string {
	return type === 'article' ? 'var(--primary)' : type === 'category' ? 'var(--accent)' : 'var(--secondary)';
}

type GraphLayout = 'flat' | 'sphere';

function readStoredLayout(): GraphLayout {
	const param = new URLSearchParams(window.location.search).get('layout');
	if (param === 'sphere' || param === 'flat') return param;
	try {
		return window.localStorage.getItem(LAYOUT_KEY) === 'sphere' ? 'sphere' : 'flat';
	} catch {
		return 'flat';
	}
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
	const canvasRef = useRef<HTMLCanvasElement>(null);

	const [showCategories, setShowCategories] = useState(true);
	const [showTags, setShowTags] = useState(
		() => isSubGraph || graph.nodes.filter((n) => n.type === 'article').length <= TAGS_OFF_ABOVE
	);
	const [showSingleTags, setShowSingleTags] = useState(false);
	// Clicking a node isolates it and its direct connections.
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [searchQuery, setSearchQuery] = useState('');
	const [hoveredNode, setHoveredNode] = useState<GraphNodeJSON | null>(null);
	// Unknown until mounted: the stored choice can't be read during SSR, and
	// laying out the wrong view first would be wasted work.
	const [layout, setLayoutState] = useState<GraphLayout | null>(isSubGraph ? 'flat' : null);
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
	// Positions and viewports, kept while filters, layout or selection change.
	const [memory] = useState(createSceneMemory);
	const toolbarRef = useRef<HTMLDivElement>(null);
	const sceneRef = useRef<GraphScene | null>(null);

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

	// applyTheme() writes CSS custom properties + the dark class onto <html>;
	// the canvas samples colours and fonts, so tell it when they change.
	useEffect(() => {
		const observer = new MutationObserver(() => sceneRef.current?.restyle());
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
		const nodeList: SceneNode[] = [];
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
		return {
			nodes: nodeList,
			links: graph.links.filter((link) => ids.has(link.source) && ids.has(link.target)),
		};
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

	// Draw the graph
	useEffect(() => {
		if (!canvasRef.current || !layout || nodes.length === 0) return;
		const scene = createGraphScene({
			canvas: canvasRef.current,
			nodes,
			links,
			degree: degreeOf,
			focus,
			selectedId,
			compact: isSubGraph,
			sphere: sphereMode,
			search,
			memory,
			toolbarHeight: () => toolbarRef.current?.offsetHeight ?? 60,
			onHover: setHoveredNode,
			onActivate: (node) => {
				// The small graph beside an article has no details panel.
				if (!isSubGraph) select(node.id);
				else if (node.url) window.location.assign(node.url);
			},
			onBackground: () => {
				if (!isSubGraph) select(null);
			},
		});
		sceneRef.current = scene;
		return () => {
			sceneRef.current = null;
			scene.destroy();
		};
		// `search` is only the starting value here; the effect below updates it.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [nodes, links, focus, isSubGraph, layout]);

	useEffect(() => {
		sceneRef.current?.setSearch(search);
	}, [search]);

	return (
		<div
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

			{/* touch-none lets d3-zoom own pinch/pan gestures */}
			<canvas
				ref={canvasRef}
				role="img"
				aria-label={`Knowledge graph: ${nodes.length} nodes, ${links.length} connections`}
				className="block w-full h-full touch-none cursor-grab active:cursor-grabbing"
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
