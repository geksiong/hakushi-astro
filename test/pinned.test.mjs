import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pinnedFirst } from '../src/lib/pinned.ts';

test('pinned articles come first and each part keeps the listing order', () => {
	const articles = [
		{ id: 'new', date: '2026-12-01' },
		{ id: 'old-pin', date: '2025-01-01', pinned: true },
		{ id: 'undated-pin', pinned: true },
		{ id: 'old', date: '2025-06-01', pinned: false },
		{ id: 'new-pin', date: '2026-06-01', pinned: true },
	];
	const byDate = (a, b) => (b.date ?? '').localeCompare(a.date ?? '');
	assert.deepEqual(
		articles.sort((a, b) => pinnedFirst(a, b) || byDate(a, b)).map(({ id }) => id),
		['new-pin', 'old-pin', 'undated-pin', 'new', 'old'],
	);
});
