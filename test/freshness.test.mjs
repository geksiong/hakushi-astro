import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getFreshness, isoDay } from '../src/lib/freshness.ts';

const now = new Date(2026, 11, 9, 15);
const badge = (date, updated) => getFreshness({ date, updated }, now);

test('new lasts a week from the date and wins over updated', () => {
	assert.equal(badge('2026-12-09'), 'new');
	assert.equal(badge('2026-12-02'), 'new');
	assert.equal(badge('2026-12-01'), undefined);
	assert.equal(badge('2026-12-05', '2026-12-08'), 'new');
});

test('updated lasts a week from the updated date', () => {
	assert.equal(badge('2024-01-01', '2026-12-02'), 'updated');
	assert.equal(badge(undefined, '2026-12-08'), 'updated');
	assert.equal(badge('2026-06-01', '2026-12-01'), undefined);
});

test('old needs more than a year since the later date', () => {
	assert.equal(badge('2025-12-09'), undefined);
	assert.equal(badge('2025-12-08'), 'old');
	assert.equal(badge('2023-01-01', '2026-01-01'), undefined);
	assert.equal(badge('2023-01-01', '2024-01-01'), 'old');
});

test('undated and future articles have no badge', () => {
	assert.equal(badge(), undefined);
	assert.equal(badge('2026-12-10'), 'new'); // already today for the author
	assert.equal(badge('2026-12-20'), undefined);
});

test('isoDay reads dates and ignores anything else', () => {
	assert.equal(isoDay(new Date('2026-12-09')), '2026-12-09');
	assert.equal(isoDay('2026-12-09'), '2026-12-09');
	assert.equal(isoDay('soon'), undefined);
	assert.equal(isoDay(undefined), undefined);
});
