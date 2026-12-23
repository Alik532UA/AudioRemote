import { describe, expect, it } from 'vitest';
import {
	DEFAULT_PLAY,
	parseConfig,
	serializeConfig,
	type BoardConfig
} from '#lib/audio/boardConfig.ts';
import type { SourceTrack } from '#lib/audio/source.ts';
import { toConfig, toEntries } from './configMap';

const file = (name: string): SourceTrack => ({ id: name, title: name, path: `${name}.mp3` });
const saved: BoardConfig = {
	schema: 1,
	tracks: [
		{ path: 'А.mp3' },
		{ path: 'Б.mp3', color: 'azure', hotkey: 'KeyQ', plays: 3 },
		{ path: 'В.mp3' }
	]
};
const day = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe('трек, якого зараз немає в теці', () => {
	it('переживає чужу правку й повертається на своє місце з усіма рішеннями', () => {
		const without = toEntries([file('А'), file('В')], saved);
		without[0].color = 'ruby';
		const written = toConfig(without, DEFAULT_PLAY, saved, day('2026-12-23'));
		expect(written.tracks[1]).toEqual({ ...saved.tracks[1], missingSince: '2026-12-23' });

		// Через справжній файл: поле мусить пережити розбір.
		const read = parseConfig(serializeConfig(written));
		const back = toEntries([file('А'), file('Б'), file('В')], read);
		expect(back.map((entry) => entry.id)).toEqual(['А', 'Б', 'В']);
		expect(back[1]).toMatchObject({ color: 'azure', hotkey: 'KeyQ', plays: 3 });

		const again = toConfig(back, DEFAULT_PLAY, read, day('2026-12-24'));
		expect(again.tracks[1]).not.toHaveProperty('missingSince');
	});

	it('дата зникнення не оновлюється, і через три місяці трек забувається', () => {
		const present = toEntries([file('А')], saved);
		const first = toConfig(present, DEFAULT_PLAY, saved, day('2026-01-01'));
		const later = toConfig(present, DEFAULT_PLAY, first, day('2026-03-01'));
		expect(later.tracks.map((track) => track.missingSince)).toEqual([
			undefined,
			'2026-01-01',
			'2026-01-01'
		]);
		expect(toConfig(present, DEFAULT_PLAY, later, day('2026-04-10')).tracks).toHaveLength(1);
	});

	it('клавіша, яку тим часом дали іншому, двом треком не дістається', () => {
		const present = toEntries([file('А')], saved);
		present[0].hotkey = 'KeyQ';
		const { tracks } = toConfig(present, DEFAULT_PLAY, saved, day('2026-12-23'));
		expect(tracks.filter((track) => track.hotkey === 'KeyQ')).toHaveLength(1);
	});
});
