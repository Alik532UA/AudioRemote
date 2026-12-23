import type { BoardTrack } from '#lib/board/editor.ts';

/**
 * СВОЇ ПРАВКИ ПОВЕРХ СВІЖОГО СПИСКУ.
 *
 * Поки адміністратор набирав підпис, дошку змінив хтось інший. Надіслати свій
 * список цілим — стерти чуже; узяти чужий — викинути набране. Тому зі свого
 * береться лише те поле, яке справді змінили: `base` — список, від якого правили.
 *
 * Треків, яких у свіжому списку вже немає, не повертаємо: файлу в папці немає.
 */
export function rebase(
	base: readonly BoardTrack[],
	mine: readonly BoardTrack[],
	fresh: readonly BoardTrack[]
): BoardTrack[] {
	const find = (list: readonly BoardTrack[], id: string) => list.find((entry) => entry.id === id);

	const merged = fresh.map((entry) => {
		const before = find(base, entry.id);
		const after = find(mine, entry.id);
		if (!before || !after) return entry;

		const changed = (Object.keys(after) as (keyof BoardTrack)[]).filter(
			(field) => JSON.stringify(after[field]) !== JSON.stringify(before[field])
		);
		return { ...entry, ...Object.fromEntries(changed.map((field) => [field, after[field]])) };
	});

	const moved = mine.some((entry, at) => entry.id !== base[at]?.id);
	if (!moved) return merged;

	// Порядок теж рішення: переставили — беремо свій, а нові файли йдуть у хвіст.
	const ordered = mine.flatMap((entry) => find(merged, entry.id) ?? []);
	return [...ordered, ...merged.filter((entry) => !find(ordered, entry.id))];
}
