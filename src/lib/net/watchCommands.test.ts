// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Годинник приймача відстає від сервера на десять хвилин. */
const OFFSET = 10 * 60_000;

let offline = false;
let added: (snapshot: { key: string; val: () => unknown }) => void = () => {};
const acks: Record<string, unknown> = {};
const removed: string[] = [];

vi.mock('#lib/services/breadcrumbs.ts', () => ({ mark: vi.fn() }));
vi.mock('./firebase', () => ({
	connect: async () => {
		if (offline) throw new Error('offline');
		return { db: {}, uid: 'u' };
	}
}));
vi.mock('firebase/database', () => ({
	ref: (_db: unknown, path: string) => path,
	// Значення приходить ПІЗНІШЕ за підписку — як у справжньої бази.
	onValue: (_path: string, listener: (snapshot: { val: () => unknown }) => void) => {
		setTimeout(() => listener({ val: () => OFFSET }), 5);
		return () => {};
	},
	onChildAdded: (_path: string, listener: typeof added) => {
		added = listener;
		return () => {};
	},
	set: async (path: string, value: unknown) => void (acks[path] = value),
	remove: async (path: string) => void removed.push(path),
	serverTimestamp: () => 'now'
}));

const command = (id: string, at: number) =>
	added({ key: id, val: () => ({ by: 'u', type: 'stop', at }) });
const settled = () => vi.waitFor(() => expect(removed.length).toBeGreaterThan(0));

beforeEach(() => {
	vi.resetModules();
	offline = false;
	removed.length = 0;
	for (const path of Object.keys(acks)) delete acks[path];
});

describe('приймач команд', () => {
	it('годинник, що збився, не робить свіжу команду простроченою', async () => {
		const { watchCommands } = await import('./commands');
		const handle = vi.fn(async () => null);
		await watchCommands('boards/k', handle);
		command('свіжа', Date.now() + OFFSET);
		await settled();
		expect(handle).toHaveBeenCalledTimes(1);
		expect(acks['boards/k/ack/свіжа']).toMatchObject({ ok: true });
	});

	it('справді прострочена прибирається без квитанції', async () => {
		const { watchCommands } = await import('./commands');
		const handle = vi.fn(async () => null);
		await watchCommands('boards/k', handle);
		command('давня', Date.now() + OFFSET - 61_000);
		await settled();
		expect(handle).not.toHaveBeenCalled();
		expect(acks).toEqual({});
	});

	it('невдала перша спроба не вимикає відстеження часу назавжди', async () => {
		const { serverNow, watchCommands } = await import('./commands');
		offline = true;
		await expect(watchCommands('boards/k', async () => null)).rejects.toThrow('offline');
		offline = false;
		await watchCommands('boards/k', async () => null);
		expect(serverNow() - Date.now()).toBeGreaterThan(OFFSET - 1000);
	});

	it('виняток в обробнику стає відмовою, а не мовчанням', async () => {
		const { watchCommands } = await import('./commands');
		await watchCommands('boards/k', () => {
			throw new Error('зламалося');
		});
		command('а', Date.now() + OFFSET);
		await settled();
		expect(acks['boards/k/ack/а']).toMatchObject({ ok: false, error: 'error.unknown' });
		expect(removed).toEqual(['boards/k/cmd/а']);
	});
});
