import { emptyConfig, type BoardConfig, type PlayPolicy } from '#lib/audio/boardConfig.ts';
import type { AudioSource } from '#lib/audio/source.ts';
import type { BoardTrack } from '#lib/board/editor.ts';
import { toConfig } from './configMap';

/** Пауза між останньою зміною й записом у файл. */
const SAVE_DELAY_MS = 500;

/**
 * РІШЕННЯ ЛЮДИНИ НА ДИСКУ — окремо від мережі.
 *
 * Запис ВІДКЛАДЕНИЙ: пересування треку через пів списку — це десяток
 * перестановок, і писати файл після кожної означало б десяток записів на диск
 * людини. Відкладене не губиться: перед перечитуванням і перед виходом зі
 * сторінки воно записується одразу.
 */
export class SettingsFile {
	/** Чи вдалося записати востаннє. Тека буває видана лише на читання. */
	writable = $state(true);
	/** Файл є, але не прочитався — перед записом робиться копія. */
	broken = $state(false);

	/** Те, що лежить у файлі: звідси беруться рішення про відсутні треки. */
	private saved: BoardConfig = emptyConfig();
	private timer: ReturnType<typeof setTimeout> | null = null;
	private closed = false;

	constructor(
		private readonly source: AudioSource,
		private readonly current: () => { entries: BoardTrack[]; play: PlayPolicy }
	) {}

	schedule(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = this.closed ? null : setTimeout(() => void this.flush(), SAVE_DELAY_MS);
	}

	/** Записати те, що чекає своєї паузи. Немає чого — нічого. */
	async flush(): Promise<void> {
		if (!this.timer) return;
		clearTimeout(this.timer);
		this.timer = null;

		const { entries, play } = this.current();
		this.saved = toConfig(entries, play, this.saved);
		this.writable = await this.source.writeConfig(this.saved);
	}

	async read(): Promise<BoardConfig> {
		const { config, status } = await this.source.readConfig();
		this.saved = config;
		this.broken = status === 'broken';
		return config;
	}

	/** Сторінку покидають: дописати й більше не приймати. */
	close(): void {
		void this.flush();
		this.closed = true;
	}
}
