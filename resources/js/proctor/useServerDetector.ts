import { startTransition, useEffect, useRef, useState } from 'react';

import { dataUrlBytes } from './placeholderFrame';
import { describeError, post } from './requestQueue';
import { appendEvent, type AttentionState, type ProctorEvent, type Reading } from './types';

const POLL_INTERVAL_MS = 2500;

interface Detection {
    state: AttentionState;
    event: ProctorEvent | null;
    elapsedMs: number;
}

interface Timing {
    frameBytes: number;
    roundTripMs: number;
    serverMs: number;
}

/** Sends a frame to the server every 2.5 seconds, skipping a tick while the previous frame is still out. */
export function useServerDetector(initialEvents: ProctorEvent[], captureFrame: () => string | null): Reading {
    const [state, setState] = useState<AttentionState | null>(null);
    const [events, setEvents] = useState(initialEvents);
    const [timing, setTiming] = useState<Timing | null>(null);
    const [error, setError] = useState<string | null>(null);

    const capture = useRef(captureFrame);
    capture.current = captureFrame;

    useEffect(() => {
        let inFlight = false;

        const sendFrame = async () => {
            if (inFlight) {
                return;
            }

            const image = capture.current();

            if (!image) {
                return;
            }

            inFlight = true;
            const startedAt = performance.now();

            try {
                const detection = await post<Detection>('/frames', { image });
                const { event } = detection;

                setState(detection.state);
                setTiming({
                    frameBytes: dataUrlBytes(image),
                    roundTripMs: performance.now() - startedAt,
                    serverMs: detection.elapsedMs,
                });
                setError(null);

                if (event) {
                    startTransition(() => setEvents((current) => appendEvent(current, event)));
                }
            } catch (failure) {
                setError(describeError(failure));
            } finally {
                inFlight = false;
            }
        };

        const interval = window.setInterval(() => void sendFrame(), POLL_INTERVAL_MS);

        return () => window.clearInterval(interval);
    }, []);

    return {
        state,
        events,
        error,
        details: timing
            ? [
                  { label: 'Frame', value: `${Math.round(timing.frameBytes / 1024)} KB` },
                  { label: 'Round trip', value: `${Math.round(timing.roundTripMs)} ms` },
                  { label: 'Server', value: `${timing.serverMs.toFixed(1)} ms` },
              ]
            : [],
    };
}
