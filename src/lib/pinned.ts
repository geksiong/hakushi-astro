/**
 * Sort comparison that puts pinned articles first. It is 0 between two pinned
 * or two unpinned articles, so chain the listing's own order after it:
 * `pinnedFirst(a, b) || byDate(a, b)`.
 */
export function pinnedFirst(a: { pinned?: boolean }, b: { pinned?: boolean }): number {
	return Number(b.pinned ?? false) - Number(a.pinned ?? false);
}
