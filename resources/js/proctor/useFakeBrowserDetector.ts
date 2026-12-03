import { startTransition, useEffect, useRef, useState } from 'react';

import { describeError, post } from './requestQueue';
import { appendEvent, attentionStates, type AttentionState, type ProctorEvent, type Reading } from './types';

const FIRST_CHANGE_MS = 1000;
const MIN_HOLD_MS = 4000;
const MAX_HOLD_MS = 10000;

/** Stand-in for the in-browser detector: switches to a random new state every 4–10 seconds. */
export function useFakeBrowserDetector(initialEvents: ProctorEvent[], captureThumbnail: () => string | null): Reading {
    const [state, setState] = useState<AttentionState | null>(null);
    const [events, setEvents] = useState(initialEvents);
    const [error, setError] = useState<string | null>(null);

    const capture = useRef(captureThumbnail);
    capture.current = captureThumbnail;

    useEffect(() => {
        let active = true;
        let current: AttentionState | null = null;
        let timeout = 0;

        const change = async () => {
            const image = capture.current();

            if (image) {
                current = randomStateOtherThan(current);
                setState(current);

                try {
                    const { event } = await post<{ event: ProctorEvent }>('/browser-events', { state: current, image });

                    startTransition(() => setEvents((existing) => appendEvent(existing, event)));
                    setError(null);
                } catch (failure) {
                    setError(describeError(failure));
                }
            }

            if (active) {
                timeout = window.setTimeout(
                    () => void change(),
                    MIN_HOLD_MS + Math.random() * (MAX_HOLD_MS - MIN_HOLD_MS),
                );
            }
        };

        timeout = window.setTimeout(() => void change(), FIRST_CHANGE_MS);

        return () => {
            active = false;
            window.clearTimeout(timeout);
        };
    }, []);

    return { state, events, error, details: [] };
}

function randomStateOtherThan(current: AttentionState | null): AttentionState {
    const choices = (Object.keys(attentionStates) as AttentionState[]).filter((state) => state !== current);

    return choices[Math.floor(Math.random() * choices.length)];
}
