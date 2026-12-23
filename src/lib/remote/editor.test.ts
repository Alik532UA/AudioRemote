// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardTrack } from '#lib/board/editor.ts';
import type { Ack, AdminTracks } from '#lib/net/boardTypes.ts';

/** Канал: знімки приходять у `arrive`, надіслане лежить у `sent`. */
let arrive: (tracks: AdminTracks | null) => void = () => {};
let sent: { rev: number; tracks: Partial<BoardTrack>[] }[] = [];
let answers: (Ack | null)[] = [];

vi.mock('#lib/net/admin.ts', () => ({
	watchTracks: async (_key: string, onTracks: typeof arrive) => {
		arrive = onTracks;
		return () => {};
	}
}));
vi.mock('#lib/net/commands.ts', () => ({
	sendCommand: async (_path: string, _type: string, value: string) => {
		sent.push(JSON.parse(value));
		return { id: 'x' };
	},
	waitForAck: async () => answers.shift() ?? { ok: true, at: 0 }
}));

const { RemoteEditor } = await import('./editor.svelte');

const list = (rev: number, titles: Record<string, string>): AdminTracks => ({
	rev,
	json: JSON.stringify(
		Object.entries(titles).map(([id, title]) => ({ id, path: `${id}.mp3`, title }))
	)
});
const STALE: Ack = { ok: false, error: 'admin.stale', at: 0 };

beforeEach(() => {
	vi.useFakeTimers();
	sent = [];
	answers = [];
});
afterEach(() => void vi.useRealTimers());

const open = async () => {
	const editor = new RemoteEditor('k'.repeat(32));
	const stop = await editor.start();
	arrive(list(1, { a: 'А', b: 'Б' }));
	return { editor, stop, titles: () => editor.entries.map((entry) => entry.title) };
};

describe('дві людини правлять одну дошку', () => {
	it('чужа правка посеред своєї не стирається: свіжий номер їде лише з чужими змінами', async () => {
		const { editor, titles } = await open();
		editor.setTitle('a', 'Моє');
		arrive(list(2, { a: 'А', b: 'Чуже' }));
		expect(titles()).toEqual(['Моє', 'Б']);

		await vi.advanceTimersByTimeAsync(500);
		expect(sent).toHaveLength(1);
		expect(sent[0].rev).toBe(2);
		expect(sent[0].tracks.map((track) => track.title)).toEqual(['Моє', 'Чуже']);
	});

	it('«застаріло» — чекає новішої версії й повторює лише своє', async () => {
		const { editor, titles } = await open();
		answers = [STALE];
		editor.setTitle('a', 'Моє');
		await vi.advanceTimersByTimeAsync(500);
		expect(sent[0].rev).toBe(1);

		await vi.advanceTimersByTimeAsync(5000);
		expect(sent, 'без новішої версії повторювати нічого').toHaveLength(1);

		arrive(list(2, { a: 'А', b: 'Чуже' }));
		await vi.advanceTimersByTimeAsync(500);
		expect(sent[1]).toMatchObject({ rev: 2 });
		expect(titles()).toEqual(['Моє', 'Чуже']);
		expect(editor.trouble).toBeNull();
	});

	it('без своєї правки знімок береться одразу', async () => {
		const { titles } = await open();
		arrive(list(2, { b: 'Б2', a: 'А2' }));
		expect(titles()).toEqual(['Б2', 'А2']);
	});

	it('свій порядок переживає чужу зміну, а новий файл стає у хвіст', async () => {
		const { editor, titles } = await open();
		editor.move('b', -1);
		arrive(list(2, { a: 'Чуже', b: 'Б', c: 'Нове' }));
		await vi.advanceTimersByTimeAsync(500);
		expect(titles()).toEqual(['Б', 'Чуже', 'Нове']);
	});

	it('правка перед самим виходом зі сторінки надсилається', async () => {
		const { editor, stop } = await open();
		editor.setTitle('a', 'Моє');
		stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(sent).toHaveLength(1);
	});
});
