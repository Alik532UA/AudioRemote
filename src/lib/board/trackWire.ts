import { titleFromName } from '#lib/audio/source.ts';
import type { BoardTrack } from './editor';

/**
 * СПИСОК ТРЕКІВ У ДОРОЗІ між плеєром і адміністратором.
 *
 * Канал приймає не більше 300 000 знаків, а повний запис порожнього треку — це
 * сотня знаків самих `null`. Тому типове не пишеться, як і у файлі біля музики:
 * дві тисячі треків уміщаються, і читач відновлює те саме.
 */
type Packed = Pick<BoardTrack, 'id'> & Partial<BoardTrack>;

const nameOf = (path: string): string => titleFromName(path.split('/').pop() ?? path);

/** Лише рішення людини — те, що адміністратор надсилає назад. */
export const packDecisions = (entries: readonly BoardTrack[]): Packed[] =>
	entries.map((entry) => ({
		id: entry.id,
		...(entry.title !== entry.fileName ? { title: entry.title } : {}),
		...(entry.color ? { color: entry.color } : {}),
		...(entry.icon ? { icon: entry.icon } : {}),
		...(entry.hotkey ? { hotkey: entry.hotkey } : {}),
		...(entry.visibility !== 'all' ? { visibility: entry.visibility } : {}),
		...(entry.plays > 1 ? { plays: entry.plays } : {}),
		...(entry.gapSec > 0 ? { gapSec: entry.gapSec } : {}),
		...(entry.trigger ? { trigger: entry.trigger } : {})
	}));

/** Рішення разом із шляхом: пульт папки не бачить, тож назву бере звідси. */
export const packTracks = (entries: readonly BoardTrack[]): Packed[] =>
	packDecisions(entries).map((packed, at) => ({
		...packed,
		path: entries[at].path,
		...(entries[at].fileName !== nameOf(entries[at].path) ? { fileName: entries[at].fileName } : {})
	}));

/** Список із каналу. Зіпсоване — порожньо, а не падіння сторінки. */
export function unpackTracks(json: string): BoardTrack[] {
	try {
		const parsed: unknown = JSON.parse(json);
		return Array.isArray(parsed) ? (parsed as Packed[]).map(unpack) : [];
	} catch {
		return [];
	}
}

function unpack(packed: Packed): BoardTrack {
	const path = packed.path ?? '';
	const fileName = packed.fileName ?? nameOf(path);
	return {
		id: packed.id,
		path,
		fileName,
		title: packed.title ?? fileName,
		color: packed.color ?? null,
		icon: packed.icon ?? null,
		hotkey: packed.hotkey ?? null,
		visibility: packed.visibility ?? 'all',
		plays: packed.plays ?? 1,
		gapSec: packed.gapSec ?? 0,
		trigger: packed.trigger ?? null
	};
}
