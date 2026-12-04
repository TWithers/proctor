import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import { startTransition, useEffect, useRef, useState, type RefObject } from 'react';

import {
    assess,
    baselineFrom,
    measure,
    relativeTo,
    StateDebouncer,
    type BrowserPose,
    type Measurement,
} from './browserPose';
import { captureJpeg, THUMBNAIL_WIDTH } from './frames';
import { describeError, post } from './requestQueue';
import { appendEvent, type AttentionState, type BrowserMeasurements, type ProctorEvent, type Reading } from './types';

const FRAME_INTERVAL_MS = 1000 / 15;
const READOUT_INTERVAL_MS = 250;

export type BrowserDetectorStatus = 'loading' | 'ready' | 'unavailable';

export interface BrowserCalibration {
    /** Starts collecting frames for a new baseline, and stops logging until one is confirmed. */
    begin: () => void;
    /** Works out a baseline from the frames since begin(), or says why it couldn't. */
    finish: () => string | null;
    /** Starts logging against the baseline from finish(), once the server is calibrated too. */
    confirm: () => void;
}

interface Readout {
    measurement: Measurement;
    state: AttentionState | null;
    offset: BrowserPose | null;
    inferenceMs: number;
    framesPerSecond: number;
}

interface Recorded {
    event: ProctorEvent;
}

/** Runs MediaPipe on the camera about 15 times a second and, once calibrated, logs each state that holds for a second. */
export function useBrowserDetector(
    initialEvents: ProctorEvent[],
    video: RefObject<HTMLVideoElement | null>,
    cameraReady: boolean,
) {
    const [events, setEvents] = useState(initialEvents);
    const [status, setStatus] = useState<BrowserDetectorStatus>('loading');
    const [unavailableReason, setUnavailableReason] = useState<string | null>(null);
    const [readout, setReadout] = useState<Readout | null>(null);
    const [error, setError] = useState<string | null>(null);

    const landmarker = useRef<FaceLandmarker | null>(null);
    const baseline = useRef<BrowserPose | null>(null);
    const pendingBaseline = useRef<BrowserPose | null>(null);
    const samples = useRef<Measurement[] | null>(null);
    const debouncer = useRef(new StateDebouncer());
    const totals = useRef({ frames: 0, modelMs: 0, firstFrameAt: 0, lastFrameAt: 0 });

    const [calibration] = useState<BrowserCalibration>(() => ({
        begin: () => {
            samples.current = [];
            baseline.current = null;
            pendingBaseline.current = null;
            debouncer.current = new StateDebouncer();
        },
        finish: () => {
            const collected = samples.current ?? [];
            samples.current = null;

            if (!landmarker.current) {
                return null;
            }

            const outcome = baselineFrom(collected);

            if ('failure' in outcome) {
                return outcome.failure;
            }

            pendingBaseline.current = outcome.baseline;

            return null;
        },
        confirm: () => {
            baseline.current = pendingBaseline.current;
            pendingBaseline.current = null;
        },
    }));

    useEffect(() => {
        let cancelled = false;

        import('./faceLandmarker')
            .then(({ loadFaceLandmarker }) => loadFaceLandmarker())
            .then((loaded) => {
                if (cancelled) {
                    loaded.close();
                    return;
                }

                landmarker.current = loaded;
                setStatus('ready');
            })
            .catch((failure: unknown) => {
                if (cancelled) {
                    return;
                }

                setUnavailableReason(describeError(failure));
                setStatus('unavailable');
            });

        return () => {
            cancelled = true;
            landmarker.current?.close();
            landmarker.current = null;
        };
    }, []);

    useEffect(() => {
        if (status !== 'ready' || !cameraReady) {
            return;
        }

        let animationFrame = 0;
        let lastFrameAt = 0;
        let latest: Readout | null = null;
        const recentFrames: { at: number; inferenceMs: number }[] = [];

        const record = (state: AttentionState) => {
            const image = video.current ? captureJpeg(video.current, THUMBNAIL_WIDTH) : null;

            if (!image) {
                return;
            }

            post<Recorded>('/browser-events', { state, image })
                .then(({ event }) => {
                    setError(null);
                    startTransition(() => setEvents((current) => appendEvent(current, event)));
                })
                .catch((failure: unknown) => setError(describeError(failure)));
        };

        const detect = (now: number) => {
            animationFrame = requestAnimationFrame(detect);

            const element = video.current;

            if (!landmarker.current || !element || element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
                return;
            }

            if (now - lastFrameAt < FRAME_INTERVAL_MS) {
                return;
            }

            lastFrameAt = now;

            const startedAt = performance.now();
            let measurement: Measurement;

            try {
                measurement = measure(landmarker.current.detectForVideo(element, now));
            } catch (failure) {
                setError(describeError(failure));
                return;
            }

            const inferenceMs = performance.now() - startedAt;

            totals.current.frames += 1;
            totals.current.modelMs += inferenceMs;
            totals.current.firstFrameAt ||= now;
            totals.current.lastFrameAt = now;

            recentFrames.push({ at: now, inferenceMs });

            while (recentFrames.length > 0 && now - recentFrames[0].at > 1000) {
                recentFrames.shift();
            }

            samples.current?.push(measurement);

            const calibrated = baseline.current;
            const state = calibrated ? assess(measurement, calibrated) : null;
            const settled = state ? debouncer.current.push(state, now) : null;

            if (settled) {
                record(settled);
            }

            latest = {
                measurement,
                state,
                offset: calibrated && measurement.pose ? relativeTo(measurement.pose, calibrated) : null,
                inferenceMs: recentFrames.reduce((total, frame) => total + frame.inferenceMs, 0) / recentFrames.length,
                framesPerSecond: recentFrames.length,
            };
        };

        animationFrame = requestAnimationFrame(detect);
        const readoutInterval = window.setInterval(() => setReadout(latest), READOUT_INTERVAL_MS);

        return () => {
            cancelAnimationFrame(animationFrame);
            window.clearInterval(readoutInterval);
        };
    }, [status, cameraReady, video]);

    const reading: Reading = {
        state: readout?.state ?? null,
        events,
        error,
        details: readout ? details(readout) : [],
    };

    const stats = (): BrowserMeasurements | null => {
        if (status !== 'ready') {
            return null;
        }

        const { frames, modelMs, firstFrameAt, lastFrameAt } = totals.current;
        const seconds = (lastFrameAt - firstFrameAt) / 1000;

        return {
            frames,
            averageFps: frames > 1 && seconds > 0 ? (frames - 1) / seconds : null,
            averageModelMs: frames > 0 ? modelMs / frames : null,
        };
    };

    return { status, unavailableReason, reading, calibration, stats };
}

function details({ measurement, offset, inferenceMs, framesPerSecond }: Readout): Reading['details'] {
    const timing = [
        { label: 'Rate', value: `${framesPerSecond} fps` },
        { label: 'Model', value: `${inferenceMs.toFixed(1)} ms` },
        { label: 'Faces', value: String(measurement.faces) },
    ];

    if (!offset) {
        return timing;
    }

    return [
        ...timing,
        { label: 'Yaw', value: `${signed(offset.yaw, 0)}°` },
        { label: 'Pitch', value: `${signed(offset.pitch, 0)}°` },
        { label: 'Eyes down', value: signed(offset.eyesDown, 2) },
    ];
}

function signed(value: number, digits: number): string {
    const rounded = value.toFixed(digits);

    return `${Number(rounded) < 0 ? '−' : '+'}${rounded.replace('-', '')}`;
}
