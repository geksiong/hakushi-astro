import { useEffect, useState } from 'react';
import config from 'virtual:hakushi/config';
import { formatDate } from '../lib/dates';
import { getFreshness, type Freshness } from '../lib/freshness';

interface Props {
	date?: string;
	updated?: string;
}

const BADGES: Record<Freshness, { label: string; className: string }> = {
	new: { label: 'New', className: 'bg-[var(--primary)]/10 text-[var(--primary)]' },
	updated: { label: 'Updated', className: 'bg-[var(--accent)]/10 text-[var(--accent)]' },
	old: { label: 'Old', className: 'bg-[var(--border)]/50 text-[var(--text-muted)]' },
};

/**
 * New / Updated / Old badge. Worked out in the browser, since a static page
 * can be read long after it was built.
 */
export default function ArticleBadge({ date, updated }: Props) {
	const [freshness, setFreshness] = useState<Freshness>();
	useEffect(() => {
		setFreshness(config.badges ? getFreshness({ date, updated }) : undefined);
	}, [date, updated]);

	if (!freshness) return null;
	const { label, className } = BADGES[freshness];
	const latest = [date, updated].filter(Boolean).sort().pop();
	const title = {
		new: `Published ${formatDate(date)}`,
		updated: `Updated ${formatDate(updated)}`,
		old: `Last changed ${formatDate(latest)}; may be out of date`,
	}[freshness];
	return (
		<span data-article-badge={freshness} title={title} className={`ml-2 inline-block px-1.5 rounded text-[11px] font-medium ${className}`}>
			{label}
		</span>
	);
}
