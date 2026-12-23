import {
	byFolderThenTitle,
	isAudioFile,
	titleFromName,
	TrackMissingError,
	trackIdFromPath,
	type AudioSource,
	type SourceStatus,
	type SourceTrack
} from './source';
import { mark } from '#lib/services/breadcrumbs.ts';
import type { BoardConfig } from './boardConfig';
import { ConfigFile, type ConfigRead } from './configFile';

/**
 * ТЕКА НА ЦЬОМУ КОМП'ЮТЕРІ — через дескриптор, а не через шлях.
 *
 * ## Чому «шлях до файлу» неможливий у принципі
 *
 * Сторінка не може відкрити `D:\Музика\вихід.mp3`. Ні з дозволом, ні у
 * встановленій PWA, ні за схемою `file://` — це межа браузера, а не брак
 * налаштування. Єдине, що сторінка може отримати, — ДЕСКРИПТОР, який людина
 * видала їй сама через діалог.
 *
 * ## ЧОМУ ДЕСКРИПТОР НЕ ЗБЕРІГАЄТЬСЯ МІЖ ЗАВАНТАЖЕННЯМИ СТОРІНКИ
 *
 * Документований спосіб це зробити один: покласти дескриптор в IndexedDB. Саме
 * так тут і було. **І саме це вбивало браузер.**
 *
 * Заміряно 2026-09-19 на трьох рушіях — Chromium від Playwright, справжній
 * Chrome і Edge, усі на цій машині. Послідовність однакова й відтворюється
 * щоразу:
 *
 * | Крок | Результат |
 * |---|---|
 * | `navigator.storage.getDirectory()` | ок |
 * | `getDirectoryHandle()` | ок |
 * | `indexedDB.open()` | ок |
 * | `put(дескриптор)` | ок |
 * | **`get(дескриптор)`** | **рендерер гине** |
 *
 * Це чистий API браузера: у пробі (`.private/probe-idb3.mjs`) немає жодного
 * рядка нашого коду. Запис проходить, читання вбиває вкладку — тобто база
 * ОТРУЮЄТЬСЯ, і кожне наступне відкриття дошки падає знову. Автор описав це
 * точно: гине лише та кімната, де тека була підключена, і досить просто
 * оновити сторінку.
 *
 * Перехопити це неможливо: смерть рендерера — не виняток, `try/catch` її не
 * бачить. Єдиний спосіб не впасти — не робити цієї операції.
 *
 * **Ціна названа прямо:** теку доведеться обирати щоразу після перезавантаження
 * сторінки. Один діалог на сеанс проти вкладки, яка не відкривається взагалі, —
 * обмін не рівний, але й вибору тут немає.
 *
 * **Коли це можна буде повернути.** Коли та сама проба перестане валити
 * браузер. Вона лежить у `.private/` саме для того, щоб це можна було
 * перевірити одним запуском, а не здогадуватися.
 *
 * Стара база лишається недоторканою: IndexedDB поділяється origin-ом, а
 * видалення невідомої бази не є безпечною міграцією. Застосунок її більше не
 * відкриває, тож непрочитані дескриптори не можуть валити сторінку.
 *
 * ## Чому тека, а не окремі файли
 *
 * Один дозвіл замість сотні. Людина обирає теку раз за сеанс, і всі треки в
 * ній — включно з доданими вчора — доступні без жодного додаткового кроку.
 */

/** Глибина обходу підтек. Захист від теки, у яку хтось поклав увесь диск. */
const MAX_DEPTH = 6;

/** Стеля кількості треків. Більше — і бібліотека не влізе в один запис RTDB. */
export const MAX_TRACKS = 2000;

export class LocalFolderSource implements AudioSource {
	/**
	 * Підтримка перевіряється по `showDirectoryPicker`, а не по назві браузера.
	 * Список браузерів застаріває сам; наявність функції — ні.
	 */
	readonly supported =
		typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

	/** Живе лише в памʼяті сторінки. Перезавантаження — і теку обирають заново. */
	private handle: FileSystemDirectoryHandle | null = null;

	get label(): string | null {
		return this.handle?.name ?? null;
	}

	async status(): Promise<SourceStatus> {
		if (!this.supported) return 'unsupported';
		return this.handle ? 'ready' : 'none';
	}

	async pick(): Promise<boolean> {
		if (!window.showDirectoryPicker) return false;
		mark('pick:open');
		try {
			/*
			 * `id` дає браузеру змогу відкрити діалог там, де його закрили минулого
			 * разу, — це єдине, що лишилося від «памʼяті» після відмови від
			 * збереження дескриптора. `startIn: 'music'` — для першого відкриття.
			 *
			 * `readwrite`, а не `read`: у теці лежить `audioremote.json` із
			 * порядком, кольорами й гарячими клавішами. Дескриптор зберігати не
			 * можна, тож файл у самій теці — єдине місце, де ці рішення
			 * переживають перезавантаження сторінки.
			 *
			 * Відмова дати запис не ламає нічого: тека читається далі, просто
			 * підписи живуть до кінця сеансу, і сторінка каже про це один раз.
			 */
			this.handle = await window.showDirectoryPicker({
				id: 'audioremote-library',
				mode: 'readwrite',
				startIn: 'music'
			});
			mark(`pick:ok ${this.handle.name}`);
			return true;
		} catch (error) {
			// Людина закрила діалог — це відповідь «ні», а не помилка.
			if (error instanceof DOMException && error.name === 'AbortError') {
				mark('pick:cancelled');
				return false;
			}
			mark(`pick:error ${String(error).slice(0, 60)}`);
			throw error;
		}
	}

	async scan(): Promise<SourceTrack[]> {
		if (!this.handle) throw new Error('теку не обрано');
		mark('scan:start');

		const found: { title: string; path: string }[] = [];

		const walk = async (directory: FileSystemDirectoryHandle, prefix: string, depth: number) => {
			if (depth > MAX_DEPTH || found.length >= MAX_TRACKS) return;

			for await (const [name, entry] of directory.entries()) {
				if (found.length >= MAX_TRACKS) return;
				// Службові теки на кшталт `.git` чи `__MACOSX` музики не містять.
				if (name.startsWith('.') || name.startsWith('__')) continue;

				const path = prefix ? `${prefix}/${name}` : name;
				if (entry.kind === 'directory') {
					await walk(entry as FileSystemDirectoryHandle, path, depth + 1);
				} else if (isAudioFile(name)) {
					found.push({ title: titleFromName(name), path });
				}
			}
		};

		await walk(this.handle, '', 0);
		mark(`scan:found ${found.length}`);

		const tracks = await Promise.all(
			found.map(async (entry) => ({ ...entry, id: await trackIdFromPath(entry.path) }))
		);

		// Порядок — за підпапкою, потім за назвою: список читає людина, і межа між
		// наборами в папці мусить лишатися межею. Див. `byFolderThenTitle`.
		return tracks.sort(byFolderThenTitle);
	}

	private readonly configFile = new ConfigFile({
		read: async (name) => {
			if (!this.handle) return null;
			try {
				return await (await (await this.handle.getFileHandle(name)).getFile()).text();
			} catch (error) {
				if (error instanceof DOMException && error.name === 'NotFoundError') return null;
				throw error;
			}
		},
		write: async (name, text) => {
			if (!this.handle) throw new Error('теку не обрано');
			const handle = await this.handle.getFileHandle(name, { create: true });
			const writable = await handle.createWritable();
			await writable.write(text);
			await writable.close();
		}
	});

	async readConfig(): Promise<ConfigRead> {
		return this.configFile.read();
	}

	async writeConfig(config: BoardConfig): Promise<boolean> {
		return this.configFile.write(config);
	}

	async open(path: string): Promise<File> {
		if (!this.handle) throw new TrackMissingError(path);

		const parts = path.split('/');
		const fileName = parts.pop();
		if (!fileName) throw new TrackMissingError(path);

		try {
			let directory = this.handle;
			for (const part of parts) directory = await directory.getDirectoryHandle(part);
			return await (await directory.getFileHandle(fileName)).getFile();
		} catch (error) {
			/*
			 * Файл прибрали або перейменували між перечитуванням і натисканням.
			 * Це звичайна річ, а не поломка: людина працює з тією самою текою в
			 * провіднику. Пульт мусить побачити саме «файл зник», а не «щось пішло
			 * не так», — бо дія тут очевидна: перечитати теку.
			 */
			if (error instanceof DOMException && error.name === 'NotFoundError') {
				throw new TrackMissingError(path);
			}
			throw error;
		}
	}
}
