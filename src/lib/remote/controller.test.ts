// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayerState } from '#lib/net/boardTypes.ts';

const sent: unknown[] = [];
vi.mock('#lib/net/commands.ts', () => ({
	sendCommand: async (_path: string, _type: string, value: unknown) => {
		sent.push(value);
		return { id: 'x' };
	},
	waitForAck: async () => null,
	serverNow: () => Date.now()
}));

const { RemoteController } = await import('./controller.svelte');

const make = () => {
	const remote = new RemoteController({
		key: 'k'.repeat(32),
		id: 'ZAL2',
		name: 'Зал 2',
		role: 'remote'
	});
	const announce = (volume: number) =>
		Reflect.get(remote, 'sawState').call(remote, { volume } as PlayerState);
	announce(0.5);
	return { remote, announce };
};

beforeEach(() => {
	vi.useFakeTimers();
	sent.length = 0;
});
afterEach(() => void vi.useRealTimers());

describe('гучність із пульта', () => {
	it('пʼять швидких натискань — це пʼять кроків', async () => {
		const { remote } = make();
		for (let press = 0; press < 5; press += 1) remote.adjustVolume(5);
		expect(remote.volumePercent).toBe(75);
		await vi.advanceTimersByTimeAsync(150);
		expect(sent).toEqual([75]);
	});

	it('старе оголошення не відкидає назад, а підтверджене відпускає', () => {
		const { remote, announce } = make();
		remote.adjustVolume(5);
		announce(0.5);
		expect(remote.volumePercent).toBe(55);
		announce(0.55);
		announce(0.3);
		expect(remote.volumePercent).toBe(30);
	});

	it('без підтвердження за дві секунди показується правда', async () => {
		const { remote } = make();
		remote.adjustVolume(5);
		await vi.advanceTimersByTimeAsync(2000);
		expect(remote.volumePercent).toBe(50);
	});
});
