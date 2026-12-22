import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PROJECT_PREFIX, PREFIX, storagePrefixFor } from '#lib/services/storage.ts';

describe('STORAGE-NAMESPACE-v10 registry and first frame', () => {
	it('registers this project in both environments without overlapping prefixes', () => {
		const context = readFileSync('PROJECT-CONTEXT.md', 'utf8');
		const section =
			context.split('## Реєстр префіксів на спільному origin')[1]?.split('\n## ')[0] ?? '';
		const prefixes = [
			...section.matchAll(/^\|\s*[^|]+\|\s*`([^`]+)`\s*\|\s*`([^`]+)`\s*\|/gm)
		].flatMap((match) => [match[1], match[2]]);

		expect(prefixes).toContain(PROJECT_PREFIX);
		expect(prefixes).toContain(storagePrefixFor('dev'));
		const overlaps = prefixes.flatMap((a, i) =>
			prefixes
				.filter((b, j) => i !== j && (a.startsWith(b) || b.startsWith(a)))
				.map((b) => `${a} → ${b}`)
		);
		expect(overlaps).toEqual([]);
		expect(PREFIX).toBe(
			storagePrefixFor(import.meta.env.VITE_ENV ?? (import.meta.env.DEV ? 'dev' : 'prod'))
		);
	});

	it('reads the stable first-frame key from metadata for prod and local dev', () => {
		const app = readFileSync('src/app.html', 'utf8');

		expect(app).toContain('name="theme-first-frame"');
		expect(app).toContain('content="audioremote_theme"');
		expect(app).toContain('data-dev-key="audioremote-dev_theme"');
		expect(app).toContain('meta[name="theme-first-frame"]');
		expect(app).not.toContain("localStorage.getItem('audioremote_theme')");
	});
});
