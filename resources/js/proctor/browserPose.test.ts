import type { Category, FaceLandmarkerResult, Matrix } from '@mediapipe/tasks-vision';
import { describe, expect, test } from 'vite-plus/test';

import {
    assess,
    baselineFrom,
    classify,
    HOLD_MS,
    measure,
    poseFrom,
    StateDebouncer,
    type BrowserPose,
    type Measurement,
} from './browserPose';

const baseline: BrowserPose = { yaw: 0, pitch: 0, eyesDown: 0.1 };

/** A face 50cm from the camera, turned and tilted down by the given degrees, packed column by column. */
function matrixFacing(yaw: number, pitchDown: number): Matrix {
    const [sy, cy] = [Math.sin(radians(yaw)), Math.cos(radians(yaw))];
    const [sp, cp] = [Math.sin(radians(pitchDown)), Math.cos(radians(pitchDown))];

    // Turning (about y) after tilting (about x): each line is one column of the rotation...
    const columns = [
        [cy, 0, -sy, 0],
        [sy * sp, cp, cy * sp, 0],
        [sy * cp, -sp, cy * cp, 0],
        [0, 0, -50, 1],
    ];

    return { rows: 4, columns: 4, data: columns.flat() };
}

function eyes(down: number): Category[] {
    return ['eyeLookDownLeft', 'eyeLookDownRight', 'eyeBlinkLeft'].map((categoryName, index) => ({
        categoryName,
        displayName: '',
        index,
        score: categoryName.startsWith('eyeLookDown') ? down : 0.9,
    }));
}

function pose(yaw: number, pitch: number, eyesDown = baseline.eyesDown): BrowserPose {
    return { yaw, pitch, eyesDown };
}

function single(yaw = 0, pitch = 0): Measurement {
    return { faces: 1, pose: pose(yaw, pitch) };
}

describe('reading the pose', () => {
    test('a face square to the camera has no turn or tilt', () => {
        const facing = poseFrom(matrixFacing(0, 0), eyes(0.2));

        expect(facing.yaw).toBeCloseTo(0);
        expect(facing.pitch).toBeCloseTo(0);
        expect(facing.eyesDown).toBeCloseTo(0.2);
    });

    test('turning and tilting come out in degrees, with down as positive', () => {
        const turnedAndDown = poseFrom(matrixFacing(30, 15), eyes(0));

        expect(turnedAndDown.yaw).toBeCloseTo(30);
        expect(turnedAndDown.pitch).toBeCloseTo(15);
        expect(poseFrom(matrixFacing(0, -10), eyes(0)).pitch).toBeCloseTo(-10);
    });

    test('the face count comes first, and a pose needs exactly one face', () => {
        const result = (faces: number): FaceLandmarkerResult => ({
            faceLandmarks: Array.from({ length: faces }, () => []),
            faceBlendshapes: Array.from({ length: faces }, () => ({
                categories: eyes(0.1),
                headIndex: 0,
                headName: '',
            })),
            facialTransformationMatrixes: Array.from({ length: faces }, () => matrixFacing(0, 0)),
        });

        expect(measure(result(0))).toEqual({ faces: 0, pose: null });
        expect(measure(result(2))).toEqual({ faces: 2, pose: null });
        expect(measure(result(1)).pose?.eyesDown).toBeCloseTo(0.1);

        expect(assess(measure(result(0)), baseline)).toBe('no_face');
        expect(assess(measure(result(2)), baseline)).toBe('multiple_faces');
        expect(assess(measure(result(1)), baseline)).toBe('looking_at_screen');
    });
});

describe('classifying against the baseline', () => {
    test('small movements stay on the screen', () => {
        expect(classify(pose(10, 8), baseline)).toBe('looking_at_screen');
        expect(classify(pose(-15, -10), baseline)).toBe('looking_at_screen');
    });

    test('turning past the threshold either way is looking away', () => {
        expect(classify(pose(30, 0), baseline)).toBe('looking_away');
        expect(classify(pose(-30, 0), baseline)).toBe('looking_away');
    });

    test('tilting the head up is looking away', () => {
        expect(classify(pose(0, -20), baseline)).toBe('looking_away');
    });

    test('the head well down is the keyboard', () => {
        expect(classify(pose(0, 22), baseline)).toBe('looking_at_keyboard');
    });

    test('the eyes alone, looking well down, are the keyboard', () => {
        expect(classify(pose(0, 0, 0.6), baseline)).toBe('looking_at_keyboard');
    });

    test('a little head tilt and a little eye movement add up to the keyboard', () => {
        expect(classify(pose(0, 12, 0.35), baseline)).toBe('looking_at_keyboard');
        expect(classify(pose(0, 12, 0.1), baseline)).toBe('looking_at_screen');
    });

    test('everything is measured from the baseline, not from straight ahead', () => {
        const tiltedCamera: BrowserPose = { yaw: 20, pitch: 15, eyesDown: 0.3 };

        expect(classify(pose(20, 15, 0.3), tiltedCamera)).toBe('looking_at_screen');
        expect(classify(pose(20, -5, 0.3), tiltedCamera)).toBe('looking_away');
    });
});

describe('calibrating', () => {
    test('the baseline is the median pose, so one odd frame doesn’t skew it', () => {
        const samples = [...Array.from({ length: 11 }, () => single(4, 6)), single(60, -40)];

        expect(baselineFrom(samples)).toEqual({ baseline: pose(4, 6) });
    });

    test('it needs most frames to show exactly one face', () => {
        const crowded = [...Array.from({ length: 10 }, () => single()), ...repeat({ faces: 2, pose: null }, 12)];
        const empty = [...Array.from({ length: 10 }, () => single()), ...repeat({ faces: 0, pose: null }, 12)];

        expect(baselineFrom(crowded)).toEqual({
            failure: 'The in-browser detector needs to see exactly one face. It mostly saw more than one.',
        });
        expect(baselineFrom(empty)).toEqual({
            failure: 'The in-browser detector needs to see exactly one face. It mostly saw none.',
        });
    });

    test('it needs enough frames to go on', () => {
        expect(baselineFrom(repeat(single(), 4))).toHaveProperty('failure');
        expect(baselineFrom([])).toEqual({ failure: 'The in-browser detector didn’t get any frames from the camera.' });
    });
});

describe('holding a state before logging it', () => {
    test('a state is logged once it has held for the hold time', () => {
        const debouncer = new StateDebouncer();

        expect(debouncer.push('looking_at_screen', 0)).toBeNull();
        expect(debouncer.push('looking_at_screen', HOLD_MS - 1)).toBeNull();
        expect(debouncer.push('looking_at_screen', HOLD_MS)).toBe('looking_at_screen');
        expect(debouncer.push('looking_at_screen', HOLD_MS * 3)).toBeNull();
    });

    test('a blink-length change is never logged', () => {
        const debouncer = new StateDebouncer();
        debouncer.push('looking_at_screen', 0);
        debouncer.push('looking_at_screen', HOLD_MS);

        expect(debouncer.push('looking_at_keyboard', 2000)).toBeNull();
        expect(debouncer.push('looking_at_screen', 2200)).toBeNull();
        expect(debouncer.push('looking_at_keyboard', 2400)).toBeNull();
        expect(debouncer.push('looking_at_keyboard', 2400 + HOLD_MS - 1)).toBeNull();
        expect(debouncer.push('looking_at_keyboard', 2400 + HOLD_MS)).toBe('looking_at_keyboard');
    });
});

function repeat(measurement: Measurement, count: number): Measurement[] {
    return Array.from({ length: count }, () => measurement);
}

function radians(degrees: number): number {
    return (degrees * Math.PI) / 180;
}
