use app::proctoring::AttentionState;
use app::proctoring::detector::{Bounds, Face, Landmarks, Point};
use app::proctoring::pose::{HeadPose, assess, classify};

/// Keypoints of a face looking straight at the camera: eyes 60px apart, nose halfway to the mouth.
fn frontal() -> Landmarks {
    landmarks([
        (200.0, 200.0),
        (260.0, 200.0),
        (230.0, 235.0),
        (210.0, 270.0),
        (250.0, 270.0),
    ])
}

fn landmarks(points: [(f32, f32); 5]) -> Landmarks {
    let [right_eye, left_eye, nose, right_mouth, left_mouth] = points.map(|(x, y)| Point { x, y });

    Landmarks {
        right_eye,
        left_eye,
        nose,
        right_mouth,
        left_mouth,
    }
}

fn face(landmarks: Landmarks) -> Face {
    Face {
        score: 0.95,
        bounds: Bounds {
            x: 170.0,
            y: 160.0,
            width: 120.0,
            height: 150.0,
        },
        landmarks,
    }
}

fn baseline() -> HeadPose {
    HeadPose::from_landmarks(&frontal())
}

#[test]
fn a_frontal_face_has_no_yaw_and_a_mid_height_nose() {
    let pose = baseline();

    assert!(pose.yaw.abs() < 1e-6);
    assert!((pose.pitch - 0.5).abs() < 1e-6);
}

#[test]
fn facing_the_camera_like_the_baseline_is_looking_at_the_screen() {
    assert_eq!(classify(baseline(), baseline()), AttentionState::LookingAtScreen);
}

#[test]
fn tilting_the_head_down_is_looking_at_the_keyboard() {
    // About 25 degrees down: the nose drops towards a foreshortened mouth line...
    let down = landmarks([
        (200.0, 200.0),
        (260.0, 200.0),
        (230.0, 242.4),
        (210.0, 267.0),
        (250.0, 267.0),
    ]);

    assert_eq!(
        classify(HeadPose::from_landmarks(&down), baseline()),
        AttentionState::LookingAtKeyboard
    );
}

#[test]
fn turning_the_head_is_looking_away() {
    // About 30 degrees to one side: the eyes draw together and the nose swings past their midpoint...
    let turned = landmarks([
        (204.0, 200.0),
        (256.0, 200.0),
        (242.0, 235.0),
        (212.0, 270.0),
        (248.0, 270.0),
    ]);

    assert_eq!(
        classify(HeadPose::from_landmarks(&turned), baseline()),
        AttentionState::LookingAway
    );
}

#[test]
fn tilting_the_head_up_is_looking_away() {
    let up = landmarks([
        (200.0, 200.0),
        (260.0, 200.0),
        (230.0, 228.0),
        (210.0, 270.0),
        (250.0, 270.0),
    ]);

    assert_eq!(
        classify(HeadPose::from_landmarks(&up), baseline()),
        AttentionState::LookingAway
    );
}

#[test]
fn rolling_the_head_alone_still_reads_as_the_screen() {
    let (sin, cos) = 20f32.to_radians().sin_cos();
    let center = (230.0, 200.0);
    let rotate = |point: Point| {
        let (x, y) = (point.x - center.0, point.y - center.1);

        (center.0 + x * cos - y * sin, center.1 + x * sin + y * cos)
    };

    let upright = frontal();
    let rolled = landmarks([
        rotate(upright.right_eye),
        rotate(upright.left_eye),
        rotate(upright.nose),
        rotate(upright.right_mouth),
        rotate(upright.left_mouth),
    ]);

    let pose = HeadPose::from_landmarks(&rolled);

    assert!(pose.yaw.abs() < 1e-4);
    assert!((pose.pitch - 0.5).abs() < 1e-4);
}

#[test]
fn the_face_count_decides_before_the_pose() {
    assert_eq!(assess(&[], baseline()).state, AttentionState::NoFace);
    assert_eq!(
        assess(&[face(frontal()), face(frontal())], baseline()).state,
        AttentionState::MultipleFaces
    );

    let single = assess(&[face(frontal())], baseline());

    assert_eq!(single.state, AttentionState::LookingAtScreen);
    assert!(
        single
            .offset
            .is_some_and(|offset| offset.yaw.abs() < 1e-6 && offset.pitch.abs() < 1e-6)
    );
}
