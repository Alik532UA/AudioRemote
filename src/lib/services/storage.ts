/**
 * Локальне сховище — і ЄДИНЕ місце, де пишеться його префікс.
 *
 * ## Навіщо префікс
 *
 * Застосунок живе на `alik532ua.github.io/AudioRemote/`, тобто ділить origin із
 * рештою проєктів автора. Спільний origin означає спільний `localStorage`: ключ
 * без префікса перетинається з чужим, а `localStorage.clear()` у сусіда стирає
 * наші дані (STORAGE-NAMESPACE-v10). Префікс лишається й після переїзду на
 * власний домен — переїхати можна й назад.
 *
 * Те саме слово в слово стосується `sessionStorage`: «сеансовий» він за
 * ЧАСОМ життя, а не за межею — простір імен у нього той самий, спільний на
 * весь origin, і `sessionStorage.clear()` у сусідньому проєкті витер би
 * відкриту тут дошку так само легко.
 *
 * ## Чому все через ці функції, а не `localStorage` напряму
 *
 * Крім префікса, тут два факти, про які легко забути в місці виклику:
 * звернення до сховища КИДАЄ у приватному режимі й при заблокованих даних
 * сайту, а на сервері (пререндер) `window` не існує взагалі. Обидва випадки
 * означають «значення немає», а не «застосунок зламався».
 */

export const PROJECT_PREFIX = 'audioremote_';
export function storagePrefixFor(environment: string): string {
	return environment === 'prod' ? PROJECT_PREFIX : `${PROJECT_PREFIX.slice(0, -1)}-${environment}_`;
}

const ENV = import.meta.env.VITE_ENV ?? (import.meta.env.DEV ? 'dev' : 'prod');
export const PREFIX = storagePrefixFor(ENV);

const store = (): Storage | null => {
	try {
		return typeof window === 'undefined' ? null : window.localStorage;
	} catch {
		// Доступ до сховища заблоковано політикою браузера.
		return null;
	}
};

/** Те саме для сховища вкладки. Причини впасти в нього ті самі. */
const sessionStore = (): Storage | null => {
	try {
		return typeof window === 'undefined' ? null : window.sessionStorage;
	} catch {
		return null;
	}
};

const toKey = (key: string): string => (key.startsWith(PREFIX) ? key : PREFIX + key);

export function readItem(key: string): string | null {
	try {
		return store()?.getItem(toKey(key)) ?? null;
	} catch {
		return null;
	}
}

export function writeItem(key: string, value: string): boolean {
	try {
		const target = store();
		if (!target) return false;
		target.setItem(toKey(key), value);
		return true;
	} catch {
		/* приватний режим або переповнена квота — не привід ламати екран */
		return false;
	}
}

export function removeItem(key: string): void {
	try {
		store()?.removeItem(toKey(key));
	} catch {
		/* те саме */
	}
}

export function readSessionItem(key: string): string | null {
	try {
		return sessionStore()?.getItem(toKey(key)) ?? null;
	} catch {
		return null;
	}
}

export function writeSessionItem(key: string, value: string): boolean {
	try {
		const target = sessionStore();
		if (!target) return false;
		target.setItem(toKey(key), value);
		return true;
	} catch {
		/* приватний режим або переповнена квота */
		return false;
	}
}

export function removeSessionItem(key: string): void {
	try {
		sessionStore()?.removeItem(toKey(key));
	} catch {
		/* ignore */
	}
}

/**
 * Прибрати з одного сховища все, що почалося з нашого префікса.
 *
 * `clear()` тут заборонений категорично: origin спільний із рештою проєктів
 * автора, тож `clear()` витирає їхні дані теж. Саме тому префікс і існує — і
 * саме тому перелік ключів збирається ЗАЗДАЛЕГІДЬ: під час `removeItem`
 * індекси зсуваються, і цикл по `key(i)` з видаленням усередині пропускає
 * половину.
 */
function sweep(storage: Storage | null): number {
	if (!storage) return 0;

	try {
		const mine: string[] = [];
		for (let index = 0; index < storage.length; index++) {
			const key = storage.key(index);
			if (key?.startsWith(PREFIX)) mine.push(key);
		}
		for (const key of mine) storage.removeItem(key);
		return mine.length;
	} catch {
		return 0;
	}
}

/** Прибрати ВСЕ, що записав цей застосунок надовго. Повертає, скільки було. */
export const clearOwn = (): number => sweep(store());

/**
 * Те саме у сховищі ВКЛАДКИ — і це не косметична пара до `clearOwn`.
 *
 * Тут лежить рівно один запис, `audioremote_active`, і це ВІДКРИТА ЗАРАЗ
 * дошка: її ключ, роль, обидва паролі. Аварійне скидання не закриває вкладку —
 * воно перезавантажує ту саму, — а `sessionStorage` вкладку переживає. Тобто
 * без цього прибирання скидання поверталося в ту саму дошку, з якої його й
 * натиснули.
 */
export const clearOwnSession = (): number => sweep(sessionStore());

/**
 * Прочитати JSON. Пошкоджене значення трактується як відсутнє й ПРИБИРАЄТЬСЯ.
 *
 * Прибирається навмисно: інакше один зіпсований запис ламав би той самий екран
 * при кожному відкритті, і людина не мала б способу з цього вийти.
 */
export function readJson<T>(
	key: string,
	fallback: T,
	isValid?: (value: unknown) => value is T
): T {
	const raw = readItem(key);
	if (raw === null) return fallback;
	try {
		const value: unknown = JSON.parse(raw);
		if (isValid && !isValid(value)) {
			removeItem(key);
			return fallback;
		}
		return value as T;
	} catch {
		removeItem(key);
		return fallback;
	}
}

export function writeJson(key: string, value: unknown): boolean {
	try {
		const serialized = JSON.stringify(value);
		return typeof serialized === 'string' && writeItem(key, serialized);
	} catch {
		return false;
	}
}

export function readSessionJson<T>(
	key: string,
	fallback: T,
	isValid?: (value: unknown) => value is T
): T {
	const raw = readSessionItem(key);
	if (raw === null) return fallback;
	try {
		const value: unknown = JSON.parse(raw);
		if (isValid && !isValid(value)) {
			removeSessionItem(key);
			return fallback;
		}
		return value as T;
	} catch {
		removeSessionItem(key);
		return fallback;
	}
}

export function writeSessionJson(key: string, value: unknown): boolean {
	try {
		const serialized = JSON.stringify(value);
		return typeof serialized === 'string' && writeSessionItem(key, serialized);
	} catch {
		return false;
	}
}
