//! The server's classifier. It mirrors `resources/js/proctor/browserPose.ts` threshold for threshold, so the two
//! columns differ only in where the model runs and how often: keep them in step.

use serde::{Deserialize, Serialize};

use super::AttentionState;

/// Turning the head further than this from the baseline is looking away.
pub const YAW_AWAY_DEGREES: f32 = 25.0;

/// Tilting the head up further than this from the baseline is looking away.
pub const PITCH_UP_DEGREES: f32 = 15.0;

/// Tilting the head this far down, eyes unchanged, is looking at the keyboard.
pub const HEAD_DOWN_DEGREES: f32 = 20.0;

/// Eyes looking down this much more than at calibration, head unchanged, is looking at the keyboard.
pub const EYES_DOWN_SCORE: f32 = 0.45;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeadPose {
    /// Degrees the head is turned to one side.
    pub yaw: f32,
    /// Degrees the head is tilted down; negative is up.
    pub pitch: f32,
    /// How strongly the eyes look down, from MediaPipe's blendshapes, between 0 and 1.
    pub eyes_down: f32,
}

impl HeadPose {
    /// Head angles come from where the face's forward axis points in MediaPipe's column-major transform.
    pub fn from_transform(column_major: &[f32; 16], eye_look_down: [f32; 2]) -> Self {
        let [x, y, z] = [column_major[8], column_major[9], column_major[10]];

        Self {
            yaw: x.atan2(z).to_degrees(),
            pitch: (-y).clamp(-1.0, 1.0).asin().to_degrees(),
            eyes_down: (eye_look_down[0] + eye_look_down[1]) / 2.0,
        }
    }

    pub fn relative_to(self, baseline: Self) -> Self {
        Self {
            yaw: self.yaw - baseline.yaw,
            pitch: self.pitch - baseline.pitch,
            eyes_down: self.eyes_down - baseline.eyes_down,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Measurement {
    pub faces: usize,
    /// The face's pose when there is exactly one.
    pub pose: Option<HeadPose>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Assessment {
    pub state: AttentionState,
    /// The single face's pose relative to the baseline, when there is exactly one face.
    pub offset: Option<HeadPose>,
}

pub fn assess(measurement: &Measurement, baseline: HeadPose) -> Assessment {
    let Some(pose) = measurement.pose else {
        let state = if measurement.faces == 0 {
            AttentionState::NoFace
        } else {
            AttentionState::MultipleFaces
        };

        return Assessment { state, offset: None };
    };

    Assessment {
        state: classify(pose, baseline),
        offset: Some(pose.relative_to(baseline)),
    }
}

pub fn classify(pose: HeadPose, baseline: HeadPose) -> AttentionState {
    let offset = pose.relative_to(baseline);

    if offset.yaw.abs() > YAW_AWAY_DEGREES {
        return AttentionState::LookingAway;
    }

    if offset.pitch < -PITCH_UP_DEGREES {
        return AttentionState::LookingAway;
    }

    if downwardness(offset) >= 1.0 {
        return AttentionState::LookingAtKeyboard;
    }

    AttentionState::LookingAtScreen
}

/// Head and eyes add up, so half the head tilt with half the eye movement also counts as looking down.
fn downwardness(offset: HeadPose) -> f32 {
    offset.pitch.max(0.0) / HEAD_DOWN_DEGREES + offset.eyes_down.max(0.0) / EYES_DOWN_SCORE
}
