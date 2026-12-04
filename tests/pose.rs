use app::proctoring::AttentionState;
use app::proctoring::pose::{HeadPose, Measurement, assess, classify};

const BASELINE: HeadPose = pose(0.0, 0.0, 0.1);

const fn pose(yaw: f32, pitch: f32, eyes_down: f32) -> HeadPose {
    HeadPose { yaw, pitch, eyes_down }
}

/// A face 50cm from the camera, turned and tilted down by the given degrees, packed column by column.
#[rustfmt::skip]
fn transform_facing(yaw: f32, pitch_down: f32) -> [f32; 16] {
    let (sy, cy) = yaw.to_radians().sin_cos();
    let (sp, cp) = pitch_down.to_radians().sin_cos();

    // Turning (about y) after tilting (about x): each line is one column of the rotation...
    [
        cy,      0.0, -sy,     0.0,
        sy * sp, cp,  cy * sp, 0.0,
        sy * cp, -sp, cy * cp, 0.0,
        0.0,     0.0, -50.0,   1.0,
    ]
}

fn close(a: f32, b: f32) -> bool {
    (a - b).abs() < 1e-3
}

#[test]
fn a_face_square_to_the_camera_has_no_turn_or_tilt() {
    let facing = HeadPose::from_transform(&transform_facing(0.0, 0.0), [0.2, 0.3]);

    assert!(close(facing.yaw, 0.0));
    assert!(close(facing.pitch, 0.0));
    assert!(close(facing.eyes_down, 0.25));
}

#[test]
fn turning_and_tilting_come_out_in_degrees_with_down_as_positive() {
    let turned_and_down = HeadPose::from_transform(&transform_facing(30.0, 15.0), [0.0, 0.0]);

    assert!(close(turned_and_down.yaw, 30.0));
    assert!(close(turned_and_down.pitch, 15.0));
    assert!(close(
        HeadPose::from_transform(&transform_facing(0.0, -10.0), [0.0, 0.0]).pitch,
        -10.0
    ));
}

#[test]
fn small_movements_stay_on_the_screen() {
    assert_eq!(
        classify(pose(10.0, 8.0, 0.1), BASELINE),
        AttentionState::LookingAtScreen
    );
    assert_eq!(
        classify(pose(-15.0, -10.0, 0.1), BASELINE),
        AttentionState::LookingAtScreen
    );
}

#[test]
fn turning_past_the_threshold_either_way_is_looking_away() {
    assert_eq!(classify(pose(30.0, 0.0, 0.1), BASELINE), AttentionState::LookingAway);
    assert_eq!(classify(pose(-30.0, 0.0, 0.1), BASELINE), AttentionState::LookingAway);
}

#[test]
fn tilting_the_head_up_is_looking_away() {
    assert_eq!(classify(pose(0.0, -20.0, 0.1), BASELINE), AttentionState::LookingAway);
}

#[test]
fn the_head_well_down_is_the_keyboard() {
    assert_eq!(
        classify(pose(0.0, 22.0, 0.1), BASELINE),
        AttentionState::LookingAtKeyboard
    );
}

#[test]
fn the_eyes_alone_looking_well_down_are_the_keyboard() {
    assert_eq!(
        classify(pose(0.0, 0.0, 0.6), BASELINE),
        AttentionState::LookingAtKeyboard
    );
}

#[test]
fn a_little_head_tilt_and_a_little_eye_movement_add_up_to_the_keyboard() {
    assert_eq!(
        classify(pose(0.0, 12.0, 0.35), BASELINE),
        AttentionState::LookingAtKeyboard
    );
    assert_eq!(
        classify(pose(0.0, 12.0, 0.1), BASELINE),
        AttentionState::LookingAtScreen
    );
}

#[test]
fn everything_is_measured_from_the_baseline_not_from_straight_ahead() {
    let tilted_camera = pose(20.0, 15.0, 0.3);

    assert_eq!(
        classify(pose(20.0, 15.0, 0.3), tilted_camera),
        AttentionState::LookingAtScreen
    );
    assert_eq!(
        classify(pose(20.0, -5.0, 0.3), tilted_camera),
        AttentionState::LookingAway
    );
}

#[test]
fn the_face_count_decides_before_the_pose() {
    let none = Measurement { faces: 0, pose: None };
    let crowded = Measurement { faces: 2, pose: None };
    let single = Measurement {
        faces: 1,
        pose: Some(pose(5.0, 3.0, 0.2)),
    };

    assert_eq!(assess(&none, BASELINE).state, AttentionState::NoFace);
    assert_eq!(assess(&crowded, BASELINE).state, AttentionState::MultipleFaces);
    assert_eq!(assess(&crowded, BASELINE).offset, None);

    let looking = assess(&single, BASELINE);

    assert_eq!(looking.state, AttentionState::LookingAtScreen);
    assert!(
        looking
            .offset
            .is_some_and(|offset| close(offset.yaw, 5.0) && close(offset.eyes_down, 0.1))
    );
}
