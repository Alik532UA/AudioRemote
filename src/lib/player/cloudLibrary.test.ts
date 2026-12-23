import { describe, expect, it } from 'vitest';
import { packDecisions, packTracks, unpackTracks } from '#lib/board/trackWire.ts';
import type { BoardTrack } from '#lib/board/editor.ts';
import { emptyTrigger } from '#lib/triggers/trigger.ts';
import { toCloud } from './cloudLibrary';

const track = (id: string, change: Partial<BoardTrack> = {}): BoardTrack => ({
	id,
	path: `${id}.mp3`,
	title: id,
	fileName: id,
	color: null,
	icon: null,
	hotkey: null,
	visibility: 'all',
	plays: 1,
	gapSec: 0,
	trigger: null,
	...change
});

describe('список для пульта вміщається в межі бази', () => {
	it('назва на 240 знаків їде вкороченою, місцева лишається', () => {
		const long = track('a', { title: 'я'.repeat(240) });
		expect(toCloud([long], {}).tracks.a.title).toHaveLength(200);
		expect(long.title).toHaveLength(240);
	});

	it('емодзі на межі не ріжеться навпіл', () => {
		const { title } = toCloud([track('a', { title: 'я'.repeat(199) + '🎵' })], {}).tracks.a;
		expect(title).toBe('я'.repeat(199));
	});

	it('задовгий шлях пропускає один трек, а не всю бібліотеку, і називає його', () => {
		const { tracks, skipped } = toCloud(
			[track('a'), track('b', { path: `${'п'.repeat(401)}.mp3`, title: 'Довгий' }), track('c')],
			{ a: '1', c: '3' }
		);
		expect(Object.keys(tracks)).toEqual(['a', 'c']);
		expect(tracks.c.key).toBe('3');
		expect(skipped).toEqual(['Довгий']);
	});
});

describe('список для адміністратора', () => {
	const full = track('a', {
		path: 'тека/Гонг.mp3',
		fileName: 'Гонг',
		title: 'Своє',
		color: 'azure',
		icon: '🎵',
		hotkey: 'KeyQ',
		visibility: 'player',
		plays: 3,
		gapSec: 5,
		trigger: emptyTrigger()
	});

	it('дорога туди дає той самий список', () => {
		const plain = track('b', { path: 'тека/b.mp3' });
		expect(unpackTracks(JSON.stringify(packTracks([full, plain])))).toEqual([full, plain]);
	});

	it('повний запис від старої збірки читається так само', () => {
		expect(unpackTracks(JSON.stringify([full]))).toEqual([full]);
		expect(unpackTracks('{')).toEqual([]);
	});

	it('дві тисячі треків уміщаються в один запис каналу', () => {
		const many = Array.from({ length: 2000 }, (_, at) => {
			const name = `Дитячий хор — пісня номер ${at}`;
			return track(String(at).padStart(16, '0'), {
				path: `Новорічне свято/${name}.mp3`,
				title: name,
				fileName: name
			});
		});
		expect(JSON.stringify(many).length).toBeGreaterThan(300_000);
		expect(JSON.stringify(packTracks(many)).length).toBeLessThan(300_000);
		expect(JSON.stringify(packDecisions(many)).length).toBeLessThan(100_000);
	});
});
