import { colorOf } from '#lib/config/trackColors.ts';
import { readItem, writeItem } from './storage';

/**
 * ЯК ГУЧНО ТАБЛО ГУКАЄ ЗВУКОРЕЖИСЕРА.
 *
 * Помічник у залі натиснув — і далі все залежить від того, куди дивиться
 * людина за пультом. А дивиться вона на пульт, у зал або в ноти, тобто не на
 * екран. Підсвічена кнопка й рядок у журналі відповідають на питання «що саме
 * попросили» і не відповідають на «попросили ВЗАГАЛІ».
 *
 * ЦЕ РІШЕННЯ ПРО МОНІТОР, а не про зал. Вибирає його звукорежисер для власної
 * зручності, і залежить воно від одного: наскільки далеко від очей стоїть
 * екран із застосунком.
 *
 * | Де стоїть застосунок | Чого досить |
 * |---|---|
 * | головний монітор, просто перед очима | `min` — світиться сама кнопка |
 * | другий монітор збоку | `head` — смуга застосунку міняє колір |
 * | третій-четвертий, куди дивляться зрідка | `page` — тло на весь екран |
 *
 * Тому типовим лишається найтихіший режим: застосунок, який блимає на весь
 * екран без попиту, вимикають на другій виставі. І тому ж під вибором немає
 * підпису — написати цю таблицю за людину означало б вигадати їй розташування
 * моніторів (`components/panel/ScreenControls.svelte`).
 *
 * ## Важливий віджет — окремо від режимів
 *
 * `shout()` не питає режиму: віджет позначили важливим саме для того, щоб його
 * не проґавили, і тихий режим тут означав би «важливо, але не дуже». Міняється
 * ТІЛЬКИ ТЛО, на протилежне до теми. Спершу перемикалася тема цілком — і це
 * було зайве: текст, рамки й кнопки на мить ставали чужими, око встигало
 * прочитати це як «застосунок перемкнувся», а не як знак.
 */
export type AttentionMode = 'min' | 'head' | 'page';
export const ATTENTION_MODES: readonly AttentionMode[] = ['min', 'head', 'page'];

/** Що саме світиться зараз. `flip`/`head-flip` — протилежна тема, решта — свій колір. */
export type AttentionLit = 'head' | 'page' | 'flip' | 'head-flip';

const MODE_KEY = 'attention.mode';
const COLOR_KEY = 'attention.color';

/** Скільки триває спалах. Три секунди — синхронно з показом останньої дії в шапці. */
const FLASH_MS = 3000;

const isMode = (value: unknown): value is AttentionMode =>
	typeof value === 'string' && (ATTENTION_MODES as readonly string[]).includes(value);

class AttentionState {
	mode = $state<AttentionMode>('head');
	/** Слуг заготовки або `null` — «без кольору» (протилежна тема). */
	color = $state<string | null>(null);
	/** Що світиться просто зараз. `null` — нічого. */
	lit = $state<AttentionLit | null>(null);
	/** Hex-код кольору активного спалаху, якщо спалах має власний колір. */
	activeHex = $state<string | null>(null);

	private timer: number | null = null;

	/** Колір спалаху в шістнадцятковому вигляді — для розмітки. */
	get hex(): string | null {
		return this.activeHex ?? (this.color ? colorOf(this.color) : null);
	}

	/**
	 * Прочитати вибір. Налаштування ЛОКАЛЬНЕ, а не в дошці: воно про те, як
	 * гукати людину біля ЦЬОГО екрана. Два табла в різних залах мають право на
	 * різну гучність, і перезаписувати один одного вони не повинні.
	 */
	init(): void {
		const mode = readItem(MODE_KEY);
		if (isMode(mode)) this.mode = mode;

		const color = readItem(COLOR_KEY);
		if (color === 'none') {
			this.color = null;
		} else if (color && colorOf(color)) {
			this.color = color;
		}
	}

	choose(mode: AttentionMode): void {
		this.mode = mode;
		writeItem(MODE_KEY, mode);
	}

	paint(color: string | null): void {
		if (color !== null && !colorOf(color)) return;
		this.color = color;
		writeItem(COLOR_KEY, color ?? 'none');
	}

	/**
	 * Прохання із зали.
	 *
	 * Пріоритет кольору спалаху:
	 * 1. Колір кнопки або віджета, якщо задано (`sourceColor`)
	 * 2. Колір із налаштувань екрана (`this.color`)
	 * 3. Дефолт: протилежна тема (`flip` або `head-flip`)
	 *
	 * Тихий режим `min` шапку й тло не чіпає взагалі: світиться сама кнопка.
	 */
	ask(sourceColor?: string | null): void {
		if (this.mode === 'min') return;

		const choice = sourceColor && colorOf(sourceColor) ? sourceColor : this.color;
		const hex = choice ? colorOf(choice) : null;

		if (this.mode === 'head') {
			if (hex) this.flash('head', hex);
			else this.flash('head-flip', null);
		} else if (this.mode === 'page') {
			if (hex) this.flash('page', hex);
			else this.flash('flip', null);
		}
	}

	/**
	 * Важливий віджет. Режиму не питає: він для того й позначений.
	 *
	 * Пріоритет:
	 * 1. Колір кнопки або віджета (`sourceColor`)
	 * 2. Дефолт: протилежна тема (`flip`)
	 */
	shout(sourceColor?: string | null): void {
		const hex = sourceColor && colorOf(sourceColor) ? colorOf(sourceColor) : null;
		if (hex) this.flash('page', hex);
		else this.flash('flip', null);
	}

	/**
	 * Засвітити на секунду. Повторний спалах ПРОДОВЖУЄ попередній, а не додає
	 * другий такт: два прохання поспіль мусять дати одне рівне світло, а не
	 * мигання, від якого в залі відводять очі.
	 */
	private flash(lit: AttentionLit, hex: string | null): void {
		if (typeof window === 'undefined') return;
		if (this.timer !== null) window.clearTimeout(this.timer);

		this.lit = lit;
		this.activeHex = hex;
		this.repaint(lit);

		this.timer = window.setTimeout(() => {
			this.timer = null;
			this.lit = null;
			this.activeHex = null;
			this.repaint(null);
		}, FLASH_MS);
	}

	/**
	 * Пофарбувати сторінку — ЗВІДСИ, а не з оболонки.
	 *
	 * Те саме рішення, що й у перемикача теми: стан, який видно на всьому вікні,
	 * сам і ставить атрибут. Оболонка, яка стежила б за ним ефектом, була б
	 * другим місцем, де вирішується, коли фарбу знімати, — а два таких місця
	 * розходяться саме на випадку «спалах поверх спалаху».
	 *
	 * Колір інлайном, а не змінною в таблиці: він приходить із заготовок
	 * (`trackColors`), і токена для нього немає за побудовою. Атрибут лишається
	 * на корені — для правил, яким треба знати про спалах, і для перевірок.
	 *
	 * ФАРБУЄТЬСЯ `body`, І ЦЕ ЗАМІРЯНО, а не виведено.
	 *
	 * Спершу фарбувався `body`, потім корінь — бо тло сторінки оголошене саме
	 * на `<html>` в `app.html`, щоб вікно мало колір ще до приїзду застосунку.
	 * Міркування правильне, наслідок ні: фарба на корені на екран не виходить
	 * зовсім. Заміряно в браузері — інлайновий стиль на `<html>` стоїть,
	 * атрибут стоїть, колір вікна не міняється; той самий колір на `body`
	 * зафарбовує всю сторінку.
	 *
	 * Тому тут `body`, а `:root[data-attention]` лишається ознакою, за якою
	 * таблиця стилів фарбує `body` у протилежне тло.
	 *
	 * Смугу застосунку фарбує оболонка: це ЇЇ елемент, і лізти в нього звідси
	 * означало б знати про розмітку сторінки, якої цей орган не бачить.
	 */
	private repaint(lit: AttentionLit | null): void {
		const root = document.documentElement;
		const page = document.body;

		if (lit === null) {
			root.removeAttribute('data-attention');
			page.style.removeProperty('background-color');
			return;
		}

		root.setAttribute('data-attention', lit);
		// `flip` фарбує таблиця стилів: там лежить і сам токен протилежного тла.
		// Свій колір туди не покласти — він приходить із заготовок, а не з токенів.
		if (lit === 'page' && this.activeHex) {
			page.style.backgroundColor = this.activeHex;
		} else {
			page.style.removeProperty('background-color');
		}
	}
}

export const attentionState = new AttentionState();
