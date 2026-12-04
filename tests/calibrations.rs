use app::proctoring::pose::HeadPose;
use app::testing::{fixture_data_url, jpeg_data_url};
use laravel::testing::prelude::*;

#[laravel::test]
async fn calibrating_with_one_face_stores_the_servers_baseline(app: Application) {
    app.post("/calibration")
        .with_session(json!({ "proctor": { "server_state": "no_face" } }))
        .json(json!({ "image": fixture_data_url("one-face.jpg") }))
        .await
        .assert_ok()
        .assert_json_path_where("baseline.yaw", |yaw: f32| yaw.abs() < 30.0)
        .assert_json_path_where("baseline.eyesDown", |eyes: f32| (0.0..=1.0).contains(&eyes))
        .assert_session_where("proctor.server_baseline", |baseline: HeadPose| {
            baseline.pitch.abs() < 30.0
        })
        .assert_session_missing("proctor.server_state");
}

#[laravel::test]
async fn calibration_needs_exactly_one_face(app: Application) {
    app.post("/calibration")
        .json(json!({ "image": fixture_data_url("two-faces.jpg") }))
        .await
        .assert_status(422)
        .assert_invalid_messages(&[("image", "We saw 2")])
        .assert_session_missing("proctor.server_baseline");

    app.post("/calibration")
        .json(json!({ "image": jpeg_data_url(640, 480) }))
        .await
        .assert_status(422)
        .assert_invalid_messages(&[("image", "We saw 0")]);
}

#[laravel::test]
async fn calibration_needs_a_jpeg(app: Application) {
    app.post("/calibration")
        .json(json!({ "image": "data:image/jpeg;base64,aGVsbG8gd29ybGQ=" }))
        .await
        .assert_status(422)
        .assert_invalid(&["image"]);
}
