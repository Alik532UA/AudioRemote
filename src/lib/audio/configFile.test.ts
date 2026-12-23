import { describe, expect, it } from 'vitest';
import { CONFIG_FILE } from './boardConfig';
import { ConfigFile } from './configFile';

const mine = { schema: 1, tracks: [{ path: 'Гонг.mp3', color: 'azure' }] };

/** Диск у памʼяті; `locked` — файл є, але його тримає інша програма. */
function disk(content?: string) {
	const files = new Map<string, string>();
	if (content !== undefined) files.set(CONFIG_FILE, content);
	const state = { files, locked: false };
	const file = new ConfigFile({
		read: async (name) => {
			if (state.locked) throw new Error('EBUSY');
			return files.get(name) ?? null;
		},
		write: async (name, text) => void files.set(name, text)
	});
	return { ...state, file, lock: (on: boolean) => (state.locked = on) };
}

const copies = (files: Map<string, string>) =>
	[...files].filter(([name]) => name.includes('.broken-')).map(([, text]) => text);

describe('файл налаштувань на диску', () => {
	it('файлу немає — порожні налаштування, запис без копій', async () => {
		const { file, files } = disk();
		expect(await file.read()).toMatchObject({ status: 'missing', config: { tracks: [] } });
		expect(await file.write(mine)).toBe(true);
		expect([...files.keys()]).toEqual([CONFIG_FILE]);
	});

	it('чинний файл читається й перезаписується', async () => {
		const { file, files } = disk(JSON.stringify(mine));
		expect(await file.read()).toEqual({ status: 'ok', config: mine });
		await file.write({ ...mine, tracks: [] });
		expect(copies(files)).toEqual([]);
	});

	it('зіпсований файл перед першим записом лягає поруч копією — рівно однією', async () => {
		const { file, files } = disk('{"tracks": [{"path": "Гонг.mp3", ');
		expect((await file.read()).status).toBe('broken');
		await Promise.all([file.write(mine), file.write(mine)]);
		expect(copies(files)).toEqual(['{"tracks": [{"path": "Гонг.mp3", ']);
		expect(JSON.parse(files.get(CONFIG_FILE) ?? '')).toEqual(mine);
	});

	it('зайнятий файл не затирається зовсім, а звільнений — спершу копіюється', async () => {
		const text = JSON.stringify(mine);
		const { file, files, lock } = disk(text);
		lock(true);
		expect((await file.read()).status).toBe('broken');
		expect(await file.write({ schema: 1, tracks: [] })).toBe(false);
		expect(files.get(CONFIG_FILE)).toBe(text);

		lock(false);
		expect(await file.write({ schema: 1, tracks: [] })).toBe(true);
		expect(copies(files)).toEqual([text]);
	});
});
