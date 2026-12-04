import { startTransition, useEffect, useRef, useState } from 'react';

import { dataUrlBytes } from './frames';
import { describeError, post, RequestError } from './requestQueue';
import { appendEvent, type AttentionState, type ProctorEvent, type Reading, type ServerMeasurements } from './types';

const POLL_INTERVAL_MS = 2500;

interface Detection {
    state: AttentionState;
    event: ProctorEvent | null;
    faces: number;
    offset: { yaw: number; pitch: number } | null;
    elapsedMs: number;
}

interface Latest {
    detection: Detection;
    frameBytes: number;
    roundTripMs: number;
}

/** Once enabled, sends a camera frame every 2.5 seconds, skipping a tick while the previous frame is still out. */
export function useServerDetector(
    initialEvents: ProctorEvent[],
    captureFrame: () => string | null,
    enabled: boolean,
    onNeedsCalibration: () => void,
) {
    const [events, setEvents] = useState(initialEvents);
    const [latest, setLatest] = useState<Latest | null>(null);
    const [error, setError] = useState<string | null>(null);

    const capture = useRef(captureFrame);
    capture.current = captureFrame;

    const needsCalibration = useRef(onNeedsCalibration);
    needsCalibration.current = onNeedsCalibration;

    const totals = useRef({ frames: 0, serverMs: 0, roundTripMs: 0 });

    useEffect(() => {
        if (!enabled) {
            return;
        }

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
                const roundTripMs = performance.now() - startedAt;

                totals.current.frames += 1;
                totals.current.serverMs += detection.elapsedMs;
                totals.current.roundTripMs += roundTripMs;

                setLatest({ detection, frameBytes: dataUrlBytes(image), roundTripMs });
                setError(null);

                if (event) {
                    startTransition(() => setEvents((current) => appendEvent(current, event)));
                }
            } catch (failure) {
                if (failure instanceof RequestError && failure.status === 409) {
                    needsCalibration.current();
                    return;
                }

                setError(describeError(failure));
            } finally {
                inFlight = false;
            }
        };

        const interval = window.setInterval(() => void sendFrame(), POLL_INTERVAL_MS);

        return () => window.clearInterval(interval);
    }, [enabled]);

    const reading: Reading = {
        state: latest?.detection.state ?? null,
        events,
        error,
        details: latest ? details(latest) : [],
    };

    const stats = (): ServerMeasurements => {
        const { frames, serverMs, roundTripMs } = totals.current;

        return {
            frames,
            averageServerMs: frames > 0 ? serverMs / frames : null,
            averageRoundTripMs: frames > 0 ? roundTripMs / frames : null,
        };
    };

    return { reading, stats };
}

function details({ detection, frameBytes, roundTripMs }: Latest): Reading['details'] {
    const timing = [
        { label: 'Frame', value: `${Math.round(frameBytes / 1024)} KB` },
        { label: 'Round trip', value: `${Math.round(roundTripMs)} ms` },
        { label: 'Server', value: `${detection.elapsedMs.toFixed(1)} ms` },
        { label: 'Faces', value: String(detection.faces) },
    ];

    if (!detection.offset) {
        return timing;
    }

    return [
        ...timing,
        { label: 'Yaw', value: signed(detection.offset.yaw) },
        { label: 'Pitch', value: signed(detection.offset.pitch) },
    ];
}

function signed(value: number): string {
    return `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(2)}`;
}
