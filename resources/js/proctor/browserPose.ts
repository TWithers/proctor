import type { Category, FaceLandmarkerResult, Matrix } from '@mediapipe/tasks-vision';

import type { AttentionState } from './types';

/** Turning the head further than this from the baseline is looking away. */
export const YAW_AWAY_DEGREES = 25;

/** Tilting the head up further than this from the baseline is looking away. */
export const PITCH_UP_DEGREES = 15;

/** Tilting the head this far down, eyes unchanged, is looking at the keyboard. */
export const HEAD_DOWN_DEGREES = 20;

/** Eyes looking down this much more than at calibration, head unchanged, is looking at the keyboard. */
export const EYES_DOWN_SCORE = 0.45;

/** A new state must hold this long before it is logged, so blinks and glances pass. */
export const HOLD_MS = 1000;

/** Calibration needs at least this many frames with exactly one face. */
export const MIN_CALIBRATION_SAMPLES = 10;

export interface BrowserPose {
    /** Degrees the head is turned to one side. */
    yaw: number;
    /** Degrees the head is tilted down; negative is up. */
    pitch: number;
    /** How strongly the eyes look down, from MediaPipe's blendshapes, between 0 and 1. */
    eyesDown: number;
}

export interface Measurement {
    faces: number;
    /** The face's pose when there is exactly one. */
    pose: BrowserPose | null;
}

export function measure(result: FaceLandmarkerResult): Measurement {
    const faces = result.faceLandmarks.length;
    const matrix = result.facialTransformationMatrixes[0];
    const blendshapes = result.faceBlendshapes[0]?.categories;

    if (faces !== 1 || !matrix || !blendshapes) {
        return { faces, pose: null };
    }

    return { faces, pose: poseFrom(matrix, blendshapes) };
}

/** Head angles come from where the face's forward axis points; MediaPipe packs the matrix column by column. */
export function poseFrom(matrix: Matrix, blendshapes: Category[]): BrowserPose {
    const [x, y, z] = matrix.data.slice(8, 11);
    const score = (name: string) => blendshapes.find((category) => category.categoryName === name)?.score ?? 0;

    return {
        yaw: degrees(Math.atan2(x, z)),
        pitch: degrees(Math.asin(Math.min(1, Math.max(-1, -y)))),
        eyesDown: (score('eyeLookDownLeft') + score('eyeLookDownRight')) / 2,
    };
}

export function assess(measurement: Measurement, baseline: BrowserPose): AttentionState {
    if (measurement.faces === 0) {
        return 'no_face';
    }

    if (!measurement.pose) {
        return 'multiple_faces';
    }

    return classify(measurement.pose, baseline);
}

export function classify(pose: BrowserPose, baseline: BrowserPose): AttentionState {
    const offset = relativeTo(pose, baseline);

    if (Math.abs(offset.yaw) > YAW_AWAY_DEGREES) {
        return 'looking_away';
    }

    if (offset.pitch < -PITCH_UP_DEGREES) {
        return 'looking_away';
    }

    if (downwardness(offset) >= 1) {
        return 'looking_at_keyboard';
    }

    return 'looking_at_screen';
}

export function relativeTo(pose: BrowserPose, baseline: BrowserPose): BrowserPose {
    return {
        yaw: pose.yaw - baseline.yaw,
        pitch: pose.pitch - baseline.pitch,
        eyesDown: pose.eyesDown - baseline.eyesDown,
    };
}

/** Head and eyes add up, so half the head tilt with half the eye movement also counts as looking down. */
function downwardness(offset: BrowserPose): number {
    return Math.max(0, offset.pitch) / HEAD_DOWN_DEGREES + Math.max(0, offset.eyesDown) / EYES_DOWN_SCORE;
}

export type Calibrated = { baseline: BrowserPose } | { failure: string };

/** The median pose over the countdown, as long as most frames saw exactly one face. */
export function baselineFrom(samples: Measurement[]): Calibrated {
    const poses = samples.flatMap((sample) => (sample.pose ? [sample.pose] : []));

    if (poses.length >= MIN_CALIBRATION_SAMPLES && poses.length * 2 >= samples.length) {
        return {
            baseline: {
                yaw: median(poses.map((pose) => pose.yaw)),
                pitch: median(poses.map((pose) => pose.pitch)),
                eyesDown: median(poses.map((pose) => pose.eyesDown)),
            },
        };
    }

    if (samples.length === 0) {
        return { failure: 'The in-browser detector didn’t get any frames from the camera.' };
    }

    const crowded = samples.filter((sample) => sample.faces > 1).length;
    const empty = samples.filter((sample) => sample.faces === 0).length;

    return {
        failure: `The in-browser detector needs to see exactly one face. It mostly saw ${crowded > empty ? 'more than one' : 'none'}.`,
    };
}

/** Commits a state once it has held for HOLD_MS, so a blink or a quick glance doesn't become an event. */
export class StateDebouncer {
    private committed: AttentionState | null = null;
    private candidate: AttentionState | null = null;
    private since = 0;

    /** Returns the state to log, if this reading settles a change. */
    push(state: AttentionState, now: number): AttentionState | null {
        if (state === this.committed) {
            this.candidate = null;
            return null;
        }

        if (state !== this.candidate) {
            this.candidate = state;
            this.since = now;
        }

        if (now - this.since < HOLD_MS) {
            return null;
        }

        this.committed = state;
        this.candidate = null;

        return state;
    }
}

function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);

    return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function degrees(radians: number): number {
    return (radians * 180) / Math.PI;
}
