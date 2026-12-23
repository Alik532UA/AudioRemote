import { mark } from '#lib/services/breadcrumbs.ts';
import {
	CONFIG_FILE,
	emptyConfig,
	parseConfigText,
	serializeConfig,
	type BoardConfig
} from './boardConfig';

/**
 * ФАЙЛ НАЛАШТУВАНЬ НА ДИСКУ: прочитати, записати й НЕ ЗАТЕРТИ ТЕ, ЧОГО НЕ ПРОЧИТАЛИ.
 *
 * «Файлу немає» й «файл не прочитався» — різні речі. Доти обидві давали порожні
 * налаштування, і перша ж правка записувала їх поверх зайнятого чи зіпсованого
 * файлу: кольори, клавіші й розклад зникали без сліду. Грати це не заважає в
 * жодному з випадків — різниця лише в тому, що дозволено записати.
 *
 * Диск — двома функціями, бо дістаються до нього по-різному: у браузері через
 * дескриптор, у застосунку за шляхом. Правило «не затерти» мусить бути одне.
 */
export interface ConfigDisk {
	/** `null` — файлу немає. Кидає — файл є, але прочитати його не вийшло. */
	read(name: string): Promise<string | null>;
	write(name: string, text: string): Promise<void>;
}

export interface ConfigRead {
	config: BoardConfig;
	status: 'ok' | 'missing' | 'broken';
}

export class ConfigFile {
	private broken = false;
	/** Записи йдуть один за одним: два одночасні обігнали б один одного. */
	private queue: Promise<unknown> = Promise.resolve();

	constructor(private readonly disk: ConfigDisk) {}

	async read(): Promise<ConfigRead> {
		const text = await this.disk.read(CONFIG_FILE).catch((error: unknown) => {
			mark(`config:unreadable ${String(error).slice(0, 60)}`);
			return undefined;
		});
		if (text === null) {
			this.broken = false;
			mark('config:none');
			return { config: emptyConfig(), status: 'missing' };
		}

		const config = text === undefined ? null : parseConfigText(text);
		this.broken = config === null;
		mark(config ? `config:read ${config.tracks.length}` : 'config:broken');
		return config ? { config, status: 'ok' } : { config: emptyConfig(), status: 'broken' };
	}

	/**
	 * `false` — записати не вдалося. Найчастіша причина — тека видана лише на
	 * читання; застосунок далі працює, просто рішення живуть до кінця сеансу.
	 */
	write(config: BoardConfig): Promise<boolean> {
		const written = this.queue.then(async () => {
			try {
				if (this.broken) await this.keepBroken();
				await this.disk.write(CONFIG_FILE, serializeConfig(config));
				mark(`config:write ${config.tracks.length}`);
				return true;
			} catch (error) {
				mark(`config:write-failed ${String(error).slice(0, 60)}`);
				return false;
			}
		});
		this.queue = written;
		return written;
	}

	/** Копія поруч. Не прочитався й тепер — виняток, тобто запису не буде зовсім. */
	private async keepBroken(): Promise<void> {
		const text = await this.disk.read(CONFIG_FILE);
		if (text?.trim()) {
			const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
			await this.disk.write(CONFIG_FILE.replace('.json', `.broken-${stamp}.json`), text);
		}
		this.broken = false;
	}
}
