import type { HeadPose } from './browserPose';
import type { Reading } from './types';

/** A pose relative to the baseline, read out the same way in both columns. */
export function poseDetails(offset: HeadPose): Reading['details'] {
    return [
        { label: 'Yaw', value: `${signed(offset.yaw, 0)}°` },
        { label: 'Pitch', value: `${signed(offset.pitch, 0)}°` },
        { label: 'Eyes down', value: signed(offset.eyesDown, 2) },
    ];
}

function signed(value: number, digits: number): string {
    const rounded = value.toFixed(digits);

    return `${Number(rounded) < 0 ? '−' : '+'}${rounded.replace('-', '')}`;
}
