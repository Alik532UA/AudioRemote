import type { HandleClientError } from '@sveltejs/kit/hooks';
import { logService } from '#lib/services/logService.svelte.ts';
import { errorToMessageKey } from '#lib/errors/index.ts';

export const handleError: HandleClientError = ({ error, event, kind }) => {
	const key = errorToMessageKey(error);
	const message = error instanceof Error ? error.message : String(error);
	logService.error('app', `Client error: ${message} (${key})`, {
		error,
		kind,
		url: event.url.href
	});
	return { message };
};
