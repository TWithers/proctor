import { http } from '@inertiajs/react';

// The server saves the whole session after each request, so overlapping requests can drop each other's events...
let queue: Promise<unknown> = Promise.resolve();

export function post<T>(url: string, data: Record<string, unknown>): Promise<T> {
    const request = queue.then(() => send<T>(url, data));

    queue = request.catch(() => undefined);

    return request;
}

async function send<T>(url: string, data: Record<string, unknown>): Promise<T> {
    const response = await http.getClient().request({
        method: 'post',
        url,
        data,
        headers: { Accept: 'application/json' },
    });

    return JSON.parse(response.data) as T;
}

export function describeError(error: unknown): string {
    return error instanceof Error ? error.message : 'The request failed.';
}
