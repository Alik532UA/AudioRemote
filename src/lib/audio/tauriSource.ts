import { t } from '#lib/i18n/i18n.svelte.ts';
import { mark } from '#lib/services/breadcrumbs.ts';
import { readItem, writeItem } from '#lib/services/storage.ts';
import type { BoardConfig } from './boardConfig';
import { ConfigFile, type ConfigRead } from './configFile';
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

/**
 * ПАПКА В ЗАСТОСУНКУ НА КОМП'ЮТЕРІ — ЗА ШЛЯХОМ, А НЕ ЗА ДЕСКРИПТОРОМ.
 *
 * ## Навіщо друге джерело, якщо перше вже є
 *
 * `localSource.ts` живе на File System Access API, і в нього дві межі, яких не
 * обійти з боку сторінки: шлях їй недоступний у принципі, а дескриптор не
 * переживає перезавантаження — читання його з IndexedDB вбиває браузер
 * (заміряно, див. `localSource.ts`). Через це папку доводилося обирати щоразу.
 *
 * Тут обох меж немає за побудовою. Нативний застосунок тримає ЗВИЧАЙНИЙ ШЛЯХ:
 * рядок, який можна записати в налаштування й прочитати завтра. Нічого не
 * ламається, бо ламатися нема чому — дескрипторів у цьому світі не існує.
 *
 * ## Чому окремий клас, а не гілка в наявному
 *
 * Спільного коду тут майже немає: інший спосіб обійти папку, інший спосіб
 * прочитати файл, інша природа помилок. Спільним лишається те, що й мусить, —
 * `AudioSource`, за яким плеєр не бачить різниці, і розбір `audioremote.json`,
 * винесений у `boardConfig.parseConfig`.
 *
 * ## Модулі Tauri вантажаться ЛИШЕ ТУТ і ЛИШЕ В ЗАСТОСУНКУ
 *
 * Сторінку віддає той самий сайт, що й телефонам, — той самий бандл. Статичний
 * імпорт `@tauri-apps/*` означав би, що кожен телефон качає код, який у
 * браузері не робить нічого. Тому імпорти динамічні: у браузері цей шматок не
 * завантажується жодного разу.
 */

/** Ключ у сховищі. Шлях, а не дескриптор, — тому звичайний рядок. */
const FOLDER_KEY = 'tauriFolder';

/** Глибина обходу підпапок — та сама, що у джерелі на дескрипторі. */
const MAX_DEPTH = 6;
const MAX_TRACKS = 2000;

/**
 * Чи ми всередині застосунку на комп'ютері.
 *
 * Перевіряється НАЯВНІСТЬ МОСТА, а не рядок `navigator.userAgent`: агент у
 * WebView2 такий самий, як у Edge, і за ним відрізнити неможливо.
 */
export const runningInTauri = (): boolean =>
	typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Розділювач шляху на цій системі. Windows приймає й `/`, тож досить одного. */
const join = (...parts: string[]): string => parts.filter(Boolean).join('/');

/** MIME за розширенням: `<audio>` мусить знати, що йому дали. */
const mimeOf = (name: string): string => {
	const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
	if (ext === 'mp3') return 'audio/mpeg';
	if (ext === 'm4a' || ext === 'aac') return 'audio/mp4';
	if (ext === 'ogg' || ext === 'oga' || ext === 'opus') return 'audio/ogg';
	if (ext === 'wav') return 'audio/wav';
	if (ext === 'flac') return 'audio/flac';
	return 'audio/webm';
};

/** Який шлях запам'ятано. Порожньо — папки ще не обирали. */
export const rememberedFolder = (): string => readItem(FOLDER_KEY) ?? '';

/**
 * ЗАПАМ'ЯТАТИ ПАПКУ ЗА ШЛЯХОМ — те саме, що робить діалог, але без діалогу.
 *
 * Потрібне для налаштувань: шлях зручніше вставити з провідника, ніж шукати
 * клацанням, а на чужому комп'ютері його ще й диктують. Діалог лишається —
 * просто він тепер не єдиний шлях.
 *
 * Перевіряються ОБИДВІ речі, і друга неочевидна: мало впевнитися, що папка
 * існує, — застосунку ще треба дати право її читати. Без цього шлях
 * зберігався б, а список лишався порожнім, і виглядало б це як «не бачить
 * моїх файлів».
 */
export async function rememberFolder(path: string): Promise<boolean> {
	const trimmed = path.trim();
	if (!runningInTauri() || trimmed.length === 0) return false;

	try {
		const { invoke } = await import('@tauri-apps/api/core');
		await invoke('allow_folder', { path: trimmed });

		const { exists } = await import('@tauri-apps/plugin-fs');
		if (!(await exists(trimmed))) return false;

		writeItem(FOLDER_KEY, trimmed);
		mark(`folder:set ${trimmed.slice(0, 60)}`);
		return true;
	} catch (error) {
		mark(`folder:set-failed ${String(error).slice(0, 60)}`);
		return false;
	}
}

export class TauriFolderSource implements AudioSource {
	readonly supported = runningInTauri();

	/** Шлях до папки. Читається зі сховища одразу — у цьому вся суть. */
	private root: string | null = readItem(FOLDER_KEY);

	get label(): string | null {
		if (!this.root) return null;
		const parts = this.root.split(/[\\/]/).filter(Boolean);
		return parts[parts.length - 1] ?? this.root;
	}

	/**
	 * Стан БЕЗ ЖОДНОГО ЗАПИТАННЯ.
	 *
	 * Саме заради цього рядка все й робилося: якщо шлях записаний і папка на
	 * місці — застосунок готовий грати ще до того, як людина щось натисне.
	 * Папки може не бути: флешку витягли, мережевий диск не підключився. Тоді
	 * це `none` — тобто «оберіть папку», а не помилка.
	 */
	async status(): Promise<SourceStatus> {
		if (!this.supported) return 'unsupported';
		if (!this.root) return 'none';

		const { exists } = await import('@tauri-apps/plugin-fs');
		try {
			return (await exists(this.root)) ? 'ready' : 'none';
		} catch {
			return 'none';
		}
	}

	async pick(): Promise<boolean> {
		if (!this.supported) return false;
		mark('pick:open');

		const { open } = await import('@tauri-apps/plugin-dialog');
		// Заголовок системного вікна теж перекладається: це те саме, що бачить людина.
		const picked = await open({
			directory: true,
			multiple: false,
			title: t('player.pickFolder')
		});
		// Людина закрила діалог — це відповідь «ні», а не помилка.
		if (typeof picked !== 'string') {
			mark('pick:cancelled');
			return false;
		}

		/*
		 * Діалог дає ШЛЯХ, але не дає ПРАВА його читати: область дії плагіна
		 * файлів описана наперед у `capabilities/`, а назвати папку наперед
		 * неможливо — у кожній школі вона своя. Нативна команда розширює область
		 * рівно на цю папку, і рівно вона робить наступний `readDir` можливим.
		 */
		const { invoke } = await import('@tauri-apps/api/core');
		await invoke('allow_folder', { path: picked });

		this.root = picked;
		writeItem(FOLDER_KEY, picked);
		mark(`pick:ok ${this.label}`);
		return true;
	}

	async scan(): Promise<SourceTrack[]> {
		if (!this.root) throw new Error('папку не обрано');
		mark('scan:start');

		const { readDir } = await import('@tauri-apps/plugin-fs');
		const found: { title: string; path: string }[] = [];

		const walk = async (directory: string, prefix: string, depth: number) => {
			if (depth > MAX_DEPTH || found.length >= MAX_TRACKS) return;

			for (const entry of await readDir(directory)) {
				if (found.length >= MAX_TRACKS) return;
				// Службові папки на кшталт `.git` чи `__MACOSX` музики не містять.
				if (entry.name.startsWith('.') || entry.name.startsWith('__')) continue;

				const path = prefix ? `${prefix}/${entry.name}` : entry.name;
				if (entry.isDirectory) {
					await walk(join(directory, entry.name), path, depth + 1);
				} else if (isAudioFile(entry.name)) {
					found.push({ title: titleFromName(entry.name), path });
				}
			}
		};

		await walk(this.root, '', 0);
		mark(`scan:found ${found.length}`);

		const tracks = await Promise.all(
			found.map(async (entry) => ({ ...entry, id: await trackIdFromPath(entry.path) }))
		);

		// Порядок — за підпапкою, потім за назвою: список читає людина, і межа між
		// наборами в папці мусить лишатися межею. Див. `byFolderThenTitle`.
		return tracks.sort(byFolderThenTitle);
	}

	async open(path: string): Promise<File> {
		if (!this.root) throw new TrackMissingError(path);

		const { readFile } = await import('@tauri-apps/plugin-fs');
		const name = path.split('/').pop() ?? path;

		try {
			const bytes = await readFile(join(this.root, path));
			return new File([bytes], name, { type: mimeOf(name) });
		} catch {
			/*
			 * Файл прибрали або перейменували між перечитуванням і натисканням.
			 * Це звичайна річ, а не поломка: людина працює з тією самою папкою в
			 * провіднику. Пульт мусить побачити саме «файл зник» — бо дія тут
			 * очевидна: перечитати папку.
			 */
			throw new TrackMissingError(path);
		}
	}

	/*
	 * Запис прямий, без «тимчасовий файл → перейменувати»: перейменування — ще
	 * один дозвіл на диск у `capabilities`, тобто новий випуск оболонки, а сторінка
	 * в старій оболонці перестала б зберігати взагалі. Обірваний запис прочитається
	 * як зіпсований файл, і `ConfigFile` його не затре.
	 */
	private readonly configFile = new ConfigFile({
		read: async (name) => {
			if (!this.root) return null;
			const { exists, readTextFile } = await import('@tauri-apps/plugin-fs');
			const path = join(this.root, name);
			return (await exists(path)) ? await readTextFile(path) : null;
		},
		write: async (name, text) => {
			if (!this.root) throw new Error('папку не обрано');
			const { writeTextFile } = await import('@tauri-apps/plugin-fs');
			await writeTextFile(join(this.root, name), text);
		}
	});

	async readConfig(): Promise<ConfigRead> {
		return this.configFile.read();
	}

	async writeConfig(config: BoardConfig): Promise<boolean> {
		return this.configFile.write(config);
	}
}
