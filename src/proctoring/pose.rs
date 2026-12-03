use serde::{Deserialize, Serialize};

use super::AttentionState;
use super::detector::{Face, Landmarks, Point};

/// Turning further than this, as a share of the distance between the eyes, is looking away (~27°).
pub const YAW_AWAY: f32 = 0.20;

/// The nose dropping this far towards the mouth line is looking down at the keyboard (~19°).
pub const PITCH_DOWN: f32 = 0.10;

/// The nose rising this far towards the eye line is looking up and away (~15°).
pub const PITCH_UP: f32 = 0.08;

/// Head pose from the five keypoints alone, in proportions of the face rather than degrees.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct HeadPose {
    /// How far the nose sits beside the eyes' midpoint, as a share of the distance between the eyes.
    pub yaw: f32,
    /// How far down the nose sits between the eye line and the mouth line, from 0 to 1.
    pub pitch: f32,
}

impl HeadPose {
    pub fn from_landmarks(landmarks: &Landmarks) -> Self {
        let eyes = midpoint(landmarks.right_eye, landmarks.left_eye);
        let mouth = midpoint(landmarks.right_mouth, landmarks.left_mouth);

        let eye_line =
            (landmarks.left_eye.y - landmarks.right_eye.y).atan2(landmarks.left_eye.x - landmarks.right_eye.x);
        let level = |point: Point| rotate(point, eyes, -eye_line);

        let nose = level(landmarks.nose);
        let mouth = level(mouth);
        let between_eyes = distance(landmarks.right_eye, landmarks.left_eye);

        Self {
            yaw: (nose.x - eyes.x) / between_eyes,
            pitch: (nose.y - eyes.y) / (mouth.y - eyes.y),
        }
    }

    fn relative_to(self, baseline: Self) -> Self {
        Self {
            yaw: self.yaw - baseline.yaw,
            pitch: self.pitch - baseline.pitch,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Assessment {
    pub state: AttentionState,
    /// The single face's pose relative to the baseline, when there is exactly one face.
    pub offset: Option<HeadPose>,
}

pub fn assess(faces: &[Face], baseline: HeadPose) -> Assessment {
    let [face] = faces else {
        let state = if faces.is_empty() {
            AttentionState::NoFace
        } else {
            AttentionState::MultipleFaces
        };

        return Assessment { state, offset: None };
    };

    let pose = HeadPose::from_landmarks(&face.landmarks);

    Assessment {
        state: classify(pose, baseline),
        offset: Some(pose.relative_to(baseline)),
    }
}

pub fn classify(pose: HeadPose, baseline: HeadPose) -> AttentionState {
    let offset = pose.relative_to(baseline);

    if offset.yaw.abs() > YAW_AWAY {
        return AttentionState::LookingAway;
    }

    if offset.pitch < -PITCH_UP {
        return AttentionState::LookingAway;
    }

    if offset.pitch > PITCH_DOWN {
        return AttentionState::LookingAtKeyboard;
    }

    AttentionState::LookingAtScreen
}

fn midpoint(a: Point, b: Point) -> Point {
    Point {
        x: (a.x + b.x) / 2.0,
        y: (a.y + b.y) / 2.0,
    }
}

fn distance(a: Point, b: Point) -> f32 {
    (a.x - b.x).hypot(a.y - b.y)
}

fn rotate(point: Point, center: Point, angle: f32) -> Point {
    let (sin, cos) = angle.sin_cos();
    let (x, y) = (point.x - center.x, point.y - center.y);

    Point {
        x: center.x + x * cos - y * sin,
        y: center.y + x * sin + y * cos,
    }
}
