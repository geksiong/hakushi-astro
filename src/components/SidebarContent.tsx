import { useEffect, useState } from 'react';
import {
	BookOpen,
	Calendar,
	ChevronRight,
	ExternalLink,
	FileText,
	Folder,
	GitFork,
	Globe,
	Home,
	Info,
	Layers,
	Library,
	Link as LinkIcon,
	Mail,
	MessageCircle,
	Microscope,
	Network,
	Rss,
	Share2,
	Tag,
	ListTree,
	type LucideIcon,
} from 'lucide-react';
import config from 'virtual:hakushi/config';
import PinnedIcon from './PinnedIcon';
import { getNavArticles, type NavArticle } from '../lib/nav-articles';
import type { CollectionConfig } from '../lib/collections';
import type { SidebarLink } from '../lib/sidebar';

interface SidebarContentProps {
	collections: CollectionConfig[];
	currentSlug: string;
	selectedCollectionId?: string;
	/** Called after navigation links are clicked - closes the mobile drawer. */
	onNavigate?: () => void;
	/** Set by ReaderShell (via Sidebar) on /graph so SSR shows the final state. */
	isGraphPage?: boolean;
	/** Set by ReaderShell (via Sidebar) on /about so SSR shows the final state. */
	isAboutPage?: boolean;
	/** Configurable pages/sites listed below the collections. */
	links?: SidebarLink[];
}

/** Icons a collection or sidebar link can name via `iconName`. */
const ICONS: Record<string, LucideIcon> = {
	BookOpen,
	Calendar,
	Microscope,
	FileText,
	Share2,
	Folder,
	Layers,
	Info,
	Link: LinkIcon,
	Globe,
	Mail,
	GitFork,
	// lucide dropped brand icons - 'Github' maps to a git stand-in.
	Github: GitFork,
	ExternalLink,
	Home,
	Rss,
	MessageCircle,
	Network,
};
const ICON = 'w-3.5 h-3.5 shrink-0';

const ROW = 'flex items-center rounded-md transition-colors';
const ACTIVE = 'bg-[var(--primary)]/[0.08] text-[var(--primary)] font-medium';
const IDLE = 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--border)]/40';

interface ArticleGroup {
	key: string;
	label: string;
	items: NavArticle[];
}

/** Second-level key of an article: its year in dated collections, its category otherwise. */
function groupKey(col: CollectionConfig, article: NavArticle): string | undefined {
	return col.type === 'dated' ? article.date?.slice(0, 4) : article.category;
}

/**
 * Split a collection's articles (already newest first) into second-level
 * groups - years, newest first, for dated collections; categories, A-Z,
 * otherwise - plus the articles that belong to none (undated/uncategorized).
 * Pinned articles are listed above the groups instead of inside one.
 */
function groupArticles(col: CollectionConfig, items: NavArticle[]): { pinned: NavArticle[]; groups: ArticleGroup[]; loose: NavArticle[] } {
	const byKey = new Map<string, ArticleGroup>();
	const pinned: NavArticle[] = [];
	const loose: NavArticle[] = [];
	for (const item of items) {
		if (item.pinned) {
			pinned.push(item);
			continue;
		}
		const key = groupKey(col, item);
		if (!key) {
			loose.push(item);
			continue;
		}
		if (!byKey.has(key)) byKey.set(key, { key, label: key, items: [] });
		byKey.get(key)!.items.push(item);
	}
	const groups = [...byKey.values()].sort((a, b) =>
		col.type === 'dated' ? b.key.localeCompare(a.key) : a.label.localeCompare(b.label)
	);
	return { pinned, groups, loose };
}

const groupId = (collectionId: string, key: string) => `${collectionId}/${key}`;

/**
 * The browse UI shared by the desktop inline sidebar (Sidebar.tsx) and the
 * mobile drawer (MobileNav.tsx): one tree of collections, each expanding to
 * its articles, with the graph and configurable links pinned below. Only the
 * collection tree scrolls, so the links stay visible however long it gets.
 */
export default function SidebarContent({
	collections,
	currentSlug,
	selectedCollectionId,
	onNavigate,
	isGraphPage: graphPageProp = false,
	isAboutPage: aboutPageProp = false,
	links = [],
}: SidebarContentProps) {
	const articles = getNavArticles();

	// Server-known first (via ReaderShell on /graph, so SSR shows the final
	// state with no flash); the URL check covers uses without the prop
	// (e.g. the mobile drawer).
	const [isGraphPage, setIsGraphPage] = useState<boolean>(graphPageProp);
	useEffect(() => {
		if (!graphPageProp) {
			setIsGraphPage(window.location.pathname.replace(/\/+$/, '') === '/graph');
		}
	}, [graphPageProp]);

	// Current path for highlighting configurable sidebar links. Server-known
	// first for /about (via ReaderShell, so SSR shows the final state);
	// the URL check covers the mobile drawer and other internal links.
	const normalizePath = (p: string) => p.replace(/\/+$/, '') || '/';
	const [currentPath, setCurrentPath] = useState<string>(aboutPageProp ? '/about' : '');
	useEffect(() => {
		setCurrentPath(normalizePath(window.location.pathname));
	}, []);
	const isAboutPage = aboutPageProp || currentPath === '/about';
	const isTagsPage = currentPath === '/tags' || currentPath.startsWith('/tags/');
	const isTermsPage = currentPath === '/terms';
	// CollectionPage passes `all`, so SSR shows the final state.
	const isAllArticlesPage = selectedCollectionId === 'all' || currentPath === '/articles';
	// Any non-collection, non-graph internal link also deselects collections.
	const noCollectionSelected =
		isGraphPage ||
		isAboutPage ||
		isTagsPage ||
		isTermsPage ||
		links.some((l) => !l.external && normalizePath(l.href) === currentPath);
	const isLinkActive = (link: SidebarLink) =>
		!link.external && currentPath !== '' && normalizePath(link.href) === currentPath;

	// Only the collection being viewed, and the group holding the current
	// article, start expanded.
	const initiallyOpen = (): Record<string, boolean> => {
		if (!selectedCollectionId) return {};
		const open: Record<string, boolean> = { [selectedCollectionId]: true };
		const col = collections.find((c) => c.id === selectedCollectionId);
		const current = articles.find((n) => n.collection === selectedCollectionId && n.slug === currentSlug);
		const key = col && current && !current.pinned ? groupKey(col, current) : undefined;
		if (key) open[groupId(selectedCollectionId, key)] = true;
		return open;
	};
	const [openFolders, setOpenFolders] = useState<Record<string, boolean>>(initiallyOpen);
	useEffect(() => {
		setOpenFolders((prev) => ({ ...prev, ...initiallyOpen() }));
	}, [selectedCollectionId, currentSlug]);

	const toggleFolder = (id: string) => {
		setOpenFolders((prev) => ({ ...prev, [id]: !prev[id] }));
	};

	return (
		<>
			<nav aria-label="Collections" className="flex-1 min-h-0 overflow-y-auto p-3 space-y-0.5">
				{config.allArticlesRoute && (
					<a
						href="/articles"
						onClick={() => onNavigate?.()}
						aria-current={isAllArticlesPage ? 'page' : undefined}
						title="Browse every article"
						className={`${ROW} gap-2 py-1.5 pr-2 pl-[1.625rem] ${isAllArticlesPage ? ACTIVE : 'text-[var(--text-main)] hover:bg-[var(--border)]/40'}`}
					>
						<Library className={ICON} />
						All articles
					</a>
				)}
				{collections.map((col) => {
					// Newest first, undated last: the collection page's default order.
					const items = articles
						.filter((n) => n.collection === col.id)
						.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
					const isOpen = openFolders[col.id] ?? false;
					const { pinned, groups, loose } = groupArticles(col, items);
					const renderArticle = (note: NavArticle) => {
						const isCurrent = currentSlug === note.slug;
						return (
							<a
								key={note.slug}
								href={`/${note.collection}/${note.slug}`}
								onClick={() => onNavigate?.()}
								aria-current={isCurrent ? 'page' : undefined}
								title={note.title}
								className={`${ROW} gap-2 px-2 py-1.5 ${isCurrent ? ACTIVE : IDLE}`}
							>
								{col.type === 'dated' && note.date && (
									<time dateTime={note.date} className="shrink-0 text-xs tabular-nums opacity-70">
										{note.date}
									</time>
								)}
								<span className="truncate"><PinnedIcon pinned={note.pinned} />{note.title}</span>
							</a>
						);
					};
					// The collection row is active on its index page; on one of
					// its articles the article row carries the highlight instead.
					const isSelected =
						selectedCollectionId === col.id &&
						!noCollectionSelected &&
						!items.some((n) => n.slug === currentSlug);
					const ColIcon = ICONS[col.iconName ?? 'Folder'] ?? Folder;

					return (
						<div key={col.id}>
							<div className={`${ROW} ${isSelected ? ACTIVE : IDLE}`}>
								<button
									type="button"
									onClick={() => toggleFolder(col.id)}
									aria-expanded={isOpen}
									aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${col.name}`}
									className="p-1.5 shrink-0 text-[var(--text-muted)] hover:text-[var(--text-main)]"
								>
									<ChevronRight
										className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-90' : ''}`}
									/>
								</button>
								<a
									href={`/${col.id}`}
									onClick={() => onNavigate?.()}
									aria-current={isSelected ? 'page' : undefined}
									title={col.description}
									className={`flex-1 min-w-0 flex items-center gap-2 py-1.5 pr-2 ${isSelected ? '' : 'text-[var(--text-main)]'}`}
								>
									<ColIcon className={ICON} />
									<span className="truncate">{col.name}</span>
								</a>
							</div>

							{isOpen && (
								<div className="ml-[1.1rem] pl-2 border-l border-[var(--border)] space-y-0.5 py-0.5">
									{items.length === 0 ? (
										<p className="px-2 py-1.5 text-[var(--text-muted)] italic">No articles yet.</p>
									) : (
										<>
											{pinned.map(renderArticle)}
											{groups.map((group) => {
												const id = groupId(col.id, group.key);
												const groupOpen = openFolders[id] ?? false;
												return (
													<div key={id}>
														<button
															type="button"
															onClick={() => toggleFolder(id)}
															aria-expanded={groupOpen}
															title={`${group.label} · ${group.items.length}`}
															className={`${ROW} w-full gap-1 px-1 py-1.5 text-left ${IDLE}`}
														>
															<ChevronRight
																className={`w-3.5 h-3.5 shrink-0 transition-transform ${groupOpen ? 'rotate-90' : ''}`}
															/>
															<span className="truncate">{group.label}</span>
															<span className="ml-auto pl-2 text-xs opacity-60 tabular-nums">{group.items.length}</span>
														</button>
														{groupOpen && (
															<div className="ml-[0.6rem] pl-2 border-l border-[var(--border)] space-y-0.5 py-0.5">
																{group.items.map(renderArticle)}
															</div>
														)}
													</div>
												);
											})}
											{loose.map(renderArticle)}
										</>
									)}
								</div>
							)}
						</div>
					);
				})}
			</nav>

			{/* Graph, tags and configurable pages & external sites */}
			<nav aria-label="Pages" className="shrink-0 p-3 space-y-0.5 border-t border-[var(--border)]">
				<a
					href="/graph"
					onClick={() => onNavigate?.()}
					aria-current={isGraphPage ? 'page' : undefined}
					title="Visualize article connections"
					className={`${ROW} gap-2 px-2 py-1.5 ${isGraphPage ? ACTIVE : IDLE}`}
				>
					<Network className={ICON} />
					Knowledge Graph
				</a>
				<a
					href="/tags"
					onClick={() => onNavigate?.()}
					aria-current={isTagsPage ? 'page' : undefined}
					title="Browse every tag"
					className={`${ROW} gap-2 px-2 py-1.5 ${isTagsPage ? ACTIVE : IDLE}`}
				>
					<Tag className={ICON} />
					Tags
				</a>
				<a href="/terms" onClick={() => onNavigate?.()} aria-current={isTermsPage ? 'page' : undefined} title="Browse indexed terms" className={`${ROW} gap-2 px-2 py-1.5 ${isTermsPage ? ACTIVE : IDLE}`}>
					<ListTree className={ICON} />
					Term Index
				</a>
				{links.map((link) => {
					const isActive = isLinkActive(link);
					const Icon = ICONS[link.iconName ?? 'Link'] ?? LinkIcon;
					return (
						<a
							key={link.href}
							href={link.href}
							onClick={() => onNavigate?.()}
							aria-current={isActive ? 'page' : undefined}
							title={link.description || link.label}
							target={link.external ? '_blank' : undefined}
							rel={link.external ? 'noopener noreferrer' : undefined}
							className={`${ROW} gap-2 px-2 py-1.5 ${isActive ? ACTIVE : IDLE}`}
						>
							<Icon className={ICON} />
							<span className="truncate">{link.label}</span>
						</a>
					);
				})}
			</nav>
		</>
	);
}
