import { dev } from '$app/env';
import { readItem, writeItem } from './storage';

const KEY = 'debug_mode';

function readSaved(): boolean | null {
	if (typeof window === 'undefined') return null;
	try {
		const val = readItem(KEY);
		return val === '1' ? true : val === '0' ? false : null;
	} catch {
		return null;
	}
}

class DebugMode {
	saved = $state<boolean | null>(readSaved());
	enabled = $derived(this.saved ?? dev);

	get pressesToToggle(): number {
		return dev || this.enabled ? 5 : 55;
	}

	set(value: boolean): void {
		this.saved = value;
		writeItem(KEY, value ? '1' : '0');
	}

	toggle(): boolean {
		const next = !this.enabled;
		this.set(next);
		return next;
	}
}

export const debugMode = new DebugMode();
