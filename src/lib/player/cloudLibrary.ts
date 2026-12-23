import type { BoardTrack } from '#lib/board/editor.ts';
import type { Track } from '#lib/net/boardTypes.ts';

/**
 * СПИСОК ДЛЯ ПУЛЬТА — у межах, які дозволяє база.
 *
 * Правило відкидає НЕ ТРЕК, А ВСЮ БІБЛІОТЕКУ: одна назва на 240 знаків — і пульт
 * порожній. Тому межі тут ті самі, що в `library/tracks` у `database.rules.json`.
 */
const MAX_TITLE = 200;
const MAX_PATH = 400;
const MAX_KEY_LABEL = 12;

/** Обрізати, не лишивши половини емодзі: парний знак — дві одиниці коду. */
const cut = (text: string, max: number): string =>
	text.length <= max ? text : text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');

export interface CloudLibrary {
	tracks: Record<string, Track>;
	/** Назви треків, які пульт не побачить: шлях до файлу довший за межу. */
	skipped: string[];
}

export function toCloud(
	entries: readonly BoardTrack[],
	keyLabels: Readonly<Record<string, string>>
): CloudLibrary {
	const tracks: Record<string, Track> = {};
	const skipped: string[] = [];

	entries.forEach((entry, order) => {
		if (entry.path.length > MAX_PATH) {
			skipped.push(entry.title);
			return;
		}
		const key = keyLabels[entry.id];
		tracks[entry.id] = {
			title: cut(entry.title, MAX_TITLE),
			path: entry.path,
			durationMs: 0,
			order,
			...(key && key.length <= MAX_KEY_LABEL ? { key } : {}),
			...(entry.hotkey ? { hotkey: entry.hotkey } : {}),
			...(entry.color ? { color: entry.color } : {}),
			...(entry.icon ? { icon: entry.icon } : {}),
			/*
			 * Пульту їде САМ ФАКТ, а не тригер: у тригері адреса чужого сервера
			 * й заголовки з ключем доступу, а бібліотеку читає кожен, хто на
			 * дошці. Без цього рядка блискавку біля треку бачив би лише той, хто
			 * стоїть за комп'ютером, — а питання «чому воно заграло саме́»
			 * виникає саме в того, хто з телефоном.
			 */
			...(entry.trigger?.on ? { auto: true } : {})
		};
	});

	return { tracks, skipped };
}
