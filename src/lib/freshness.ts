export type Freshness = 'new' | 'updated' | 'old';

/** Days an article counts as new or updated. */
const RECENT_DAYS = 7;

/** Calendar day (`YYYY-MM-DD`) of a frontmatter date, which is parsed as UTC midnight. */
export function isoDay(value: unknown): string | undefined {
	if (!(value instanceof Date) && typeof value !== 'string') return undefined;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10);
}

/**
 * Badge for an article with these calendar days, as seen on the local day of
 * `now`: `new` up to a week after `date`, else `updated` up to a week after
 * `updated`, else `old` once more than a year has passed since the later of
 * the two. Undated articles have none.
 */
export function getFreshness({ date, updated }: { date?: string; updated?: string }, now = new Date()): Freshness | undefined {
	const [year, month, day] = [now.getFullYear(), now.getMonth(), now.getDate()];
	const today = Date.UTC(year, month, day);
	const isRecent = (value?: string) => {
		if (!value) return false;
		const age = (today - Date.parse(value)) / 86_400_000;
		// The author's day can be one ahead of the reader's.
		return age >= -1 && age <= RECENT_DAYS;
	};
	if (isRecent(date)) return 'new';
	if (isRecent(updated)) return 'updated';
	const latest = [date, updated].filter(Boolean).sort().pop();
	const yearAgo = new Date(Date.UTC(year - 1, month, day)).toISOString().slice(0, 10);
	return latest && latest < yearAgo ? 'old' : undefined;
}
