import { describe, expect, it, vi } from 'vitest';
import { executeRemote } from './remoteCommand';
import type { AudioEngine } from '#lib/audio/engine.svelte.ts';
import type { BoardTrack } from '#lib/board/editor.ts';

describe('executeRemote', () => {
	const dummyTracks: BoardTrack[] = [
		{
			id: 't1',
			title: 'Track 1',
			fileName: 'track1.mp3',
			path: 'track1.mp3',
			visibility: 'all',
			hotkey: null,
			color: null,
			icon: null,
			plays: 1,
			gapSec: 0,
			trigger: null
		},
		{
			id: 't2',
			title: 'Hidden',
			fileName: 'track2.mp3',
			path: 'track2.mp3',
			visibility: 'none',
			hotkey: null,
			color: null,
			icon: null,
			plays: 1,
			gapSec: 0,
			trigger: null
		}
	];

	const repeatOf = () => ({ plays: 1, gapSec: 0 });

	it('відхиляє команду play для невидимого треку', async () => {
		const engine = { play: vi.fn() } as unknown as AudioEngine;
		const res = await executeRemote(
			engine,
			{ by: 'u1', type: 'play', value: 't2', at: 1 },
			dummyTracks,
			repeatOf
		);
		expect(res).toBe('error.fileGone');
		expect(engine.play).not.toHaveBeenCalled();
	});

	it('виконує play для доступного треку', async () => {
		const engine = { play: vi.fn() } as unknown as AudioEngine;
		const res = await executeRemote(
			engine,
			{ by: 'u1', type: 'play', value: 't1', at: 1 },
			dummyTracks,
			repeatOf
		);
		expect(res).toBeNull();
		expect(engine.play).toHaveBeenCalledWith('t1', { plays: 1, gapSec: 0 });
	});

	it('виконує pause, resume, stop', async () => {
		const engine = {
			pause: vi.fn(),
			resume: vi.fn(),
			stop: vi.fn(),
			setVolume: vi.fn(),
			seek: vi.fn()
		} as unknown as AudioEngine;

		await executeRemote(engine, { by: 'u1', type: 'pause', at: 1 }, dummyTracks, repeatOf);
		expect(engine.pause).toHaveBeenCalled();

		await executeRemote(engine, { by: 'u1', type: 'resume', at: 1 }, dummyTracks, repeatOf);
		expect(engine.resume).toHaveBeenCalled();

		await executeRemote(engine, { by: 'u1', type: 'stop', at: 1 }, dummyTracks, repeatOf);
		expect(engine.stop).toHaveBeenCalled();
	});

	it('«далі» й «назад» обходять треки, яких пульт не бачить', async () => {
		const track = (id: string, visibility: BoardTrack['visibility']) => ({
			...dummyTracks[0],
			id,
			visibility
		});
		const list = [track('А', 'all'), track('Б', 'player'), track('В', 'all'), track('Г', 'none')];
		const press = async (type: 'next' | 'prev', trackId: string | null, tracks = list) => {
			const play = vi.fn();
			const engine = { play, trackId } as unknown as AudioEngine;
			await executeRemote(engine, { by: 'u1', type, at: 1 }, tracks, repeatOf);
			return play.mock.calls[0]?.[0];
		};

		expect(await press('next', 'А')).toBe('В');
		expect(await press('next', 'В')).toBe('А');
		expect(await press('prev', 'А')).toBe('В');
		// Грає схований — «далі» веде на перший видимий ПІСЛЯ нього.
		expect(await press('next', 'Б')).toBe('В');
		expect(await press('next', null)).toBe('А');
		expect(await press('prev', null)).toBe('В');
		expect(await press('next', 'Б', [track('Б', 'player')])).toBeUndefined();
	});
});
