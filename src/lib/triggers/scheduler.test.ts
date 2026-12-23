import { afterEach, describe, expect, it, vi } from 'vitest';
import { SchedulerWatcher } from './scheduler.svelte';
import type { TrackTrigger } from './trigger';

const scheduleTrigger = (days: number[], times: string[]): TrackTrigger => ({
	on: true,
	mode: 'schedule',
	url: '',
	everySec: 30,
	headers: {},
	path: '',
	test: 'truthy',
	value: '',
	onChange: true,
	blocks: [{ id: 'b1', days, times }]
});

describe('SchedulerWatcher', () => {
	it('спрацьовує на :00 секунді якщо час збігається', () => {
		const watcher = new SchedulerWatcher();
		const fired: string[] = [];
		watcher.onFire((id) => fired.push(id));

		watcher.sync([{ id: 't1', trigger: scheduleTrigger([0], ['09:00']) }]);

		// Понеділок 2026-09-21, 09:00:00
		const now = new Date(2026, 8, 21, 9, 0, 0);
		watcher.tick(now);

		expect(fired).toEqual(['t1']);
	});

	it('не спрацьовує двічі в ту саму хвилину', () => {
		const watcher = new SchedulerWatcher();
		const fired: string[] = [];
		watcher.onFire((id) => fired.push(id));

		watcher.sync([{ id: 't1', trigger: scheduleTrigger([0], ['09:00']) }]);

		const now1 = new Date(2026, 8, 21, 9, 0, 0);
		watcher.tick(now1);

		const now2 = new Date(2026, 8, 21, 9, 0, 0);
		watcher.tick(now2);

		expect(fired).toEqual(['t1']);
	});

	it('grace period: після сну <= 2 хв запускає трек', () => {
		const watcher = new SchedulerWatcher();
		const fired: string[] = [];
		const missed: string[] = [];
		watcher.onFire((id) => fired.push(id));
		watcher.onMissed((id, time) => missed.push(`${id}:${time}`));

		watcher.sync([{ id: 't1', trigger: scheduleTrigger([0], ['09:00']) }]);

		// Останній такт був о 08:58:00
		const before = new Date(2026, 8, 21, 8, 58, 0);
		watcher.tick(before);

		// Прокинувся о 09:01:30 (через 90 секунд після події <= 120s)
		const after = new Date(2026, 8, 21, 9, 1, 30);
		watcher.tick(after);

		expect(fired).toEqual(['t1']);
		expect(missed).toEqual([]);
	});

	it('grace period: після сну > 2 хв вважає подію пропущеною', () => {
		const watcher = new SchedulerWatcher();
		const fired: string[] = [];
		const missed: string[] = [];
		watcher.onFire((id) => fired.push(id));
		watcher.onMissed((id, time) => missed.push(`${id}:${time}`));

		watcher.sync([{ id: 't1', trigger: scheduleTrigger([0], ['09:00']) }]);

		// Останній такт був о 08:50:00
		const before = new Date(2026, 8, 21, 8, 50, 0);
		watcher.tick(before);

		// Прокинувся о 09:05:00 (через 5 хв після події > 120s)
		const after = new Date(2026, 8, 21, 9, 5, 0);
		watcher.tick(after);

		expect(fired).toEqual([]);
		expect(missed).toEqual(['t1:09:00']);
	});

	it('спрацьовує коли такт потрапляє на будь-яку секунду хвилини (дрейф таймера)', () => {
		const watcher = new SchedulerWatcher();
		const fired: string[] = [];
		watcher.onFire((id) => fired.push(id));

		watcher.sync([{ id: 't1', trigger: scheduleTrigger([0], ['09:00']) }]);

		// Такт о 09:00:25 (секунда не :00)
		const now = new Date(2026, 8, 21, 9, 0, 25);
		watcher.tick(now);

		expect(fired).toEqual(['t1']);
	});

	it('очищує історію для треку при зміні його блоків у sync', () => {
		const watcher = new SchedulerWatcher();
		const fired: string[] = [];
		watcher.onFire((id) => fired.push(id));

		watcher.sync([{ id: 't1', trigger: scheduleTrigger([0], ['09:00']) }]);

		const now1 = new Date(2026, 8, 21, 9, 0, 0);
		watcher.tick(now1);
		expect(fired).toEqual(['t1']);

		// Оновлюємо розклад для t1
		watcher.sync([{ id: 't1', trigger: scheduleTrigger([0], ['09:00', '10:00']) }]);

		// Тепер о 09:00:10 після оновлення розкладу дозволено повторне спрацювання
		const now2 = new Date(2026, 8, 21, 9, 0, 10);
		watcher.tick(now2);
		expect(fired).toEqual(['t1', 't1']);
	});

	describe('перезавантаження сторінки', () => {
		afterEach(() => vi.unstubAllGlobals());

		it('у ту саму хвилину не запускає трек удруге, а завтра запускає', () => {
			const kept = new Map<string, string>();
			vi.stubGlobal('window', {
				sessionStorage: {
					getItem: (key: string) => kept.get(key) ?? null,
					setItem: (key: string, value: string) => void kept.set(key, value),
					removeItem: (key: string) => void kept.delete(key)
				}
			});
			const entry = [{ id: 't1', trigger: scheduleTrigger([0, 1], ['09:00']) }];
			const fired: string[] = [];
			const open = () => {
				const watcher = new SchedulerWatcher();
				watcher.onFire((id) => fired.push(id));
				watcher.sync(entry);
				return watcher;
			};

			const first = open();
			first.tick(new Date(2026, 8, 21, 9, 0, 5));
			first.stop();
			const second = open();
			second.tick(new Date(2026, 8, 21, 9, 0, 30));
			expect(fired).toEqual(['t1']);

			second.tick(new Date(2026, 8, 22, 9, 0, 0));
			second.stop();
			expect(fired).toEqual(['t1', 't1']);
		});
	});
});
