/**
 * ОДИН ЗАПИС У ДОРОЗІ, решта — одним наступним.
 *
 * Без мережі запис у базу не завершується, доки звʼязок не повернеться. Година
 * правок офлайн поставила б у чергу сотні копій того самого списку, а потрібна
 * з них одна — остання. `run` мусить читати дані сам, у мить запуску, і не кидати.
 */
export function latestOnly(run: () => Promise<void>): () => Promise<void> {
	let current: Promise<void> | null = null;
	let again = false;

	const loop = async () => {
		do {
			again = false;
			await run();
		} while (again);
	};

	return () => {
		if (current) again = true;
		else current = loop().finally(() => (current = null));
		return current;
	};
}
