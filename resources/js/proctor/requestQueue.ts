import { http } from '@inertiajs/react';

export class RequestError extends Error {
    constructor(
        message: string,
        readonly status: number | null,
    ) {
        super(message);
    }
}

// The server saves the whole session after each request, so overlapping requests can drop each other's events...
let queue: Promise<unknown> = Promise.resolve();

export function post<T>(url: string, data: Record<string, unknown>): Promise<T> {
    const request = queue.then(() => send<T>(url, data));

    queue = request.catch(() => undefined);

    return request;
}

export function describeError(error: unknown): string {
    return error instanceof Error ? error.message : 'The request failed.';
}

async function send<T>(url: string, data: Record<string, unknown>): Promise<T> {
    try {
        const response = await http.getClient().request({
            method: 'post',
            url,
            data,
            headers: { Accept: 'application/json' },
        });

        return JSON.parse(response.data) as T;
    } catch (error) {
        throw toRequestError(error);
    }
}

function toRequestError(error: unknown): RequestError {
    const response = (error as { response?: { status: number; data: unknown } } | null)?.response;

    if (!response) {
        return new RequestError(describeError(error), null);
    }

    return new RequestError(
        firstMessage(response.data) ?? `The server responded with ${response.status}`,
        response.status,
    );
}

function firstMessage(data: unknown): string | null {
    try {
        const body = (typeof data === 'string' ? JSON.parse(data) : data) as {
            message?: string;
            errors?: Record<string, string[]>;
        };

        return Object.values(body.errors ?? {})[0]?.[0] ?? body.message ?? null;
    } catch {
        return null;
    }
}
