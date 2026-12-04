use app::proctoring::{AttentionState, ProctorEvent, frame};
use app::testing::{fixture_data_url, jpeg_data_url, proctor_events};
use image::GenericImageView;
use laravel::testing::prelude::*;

#[laravel::test]
async fn frames_wait_for_calibration(app: Application) {
    app.post("/frames")
        .json(json!({ "image": fixture_data_url("one-face.jpg") }))
        .await
        .assert_status(409);
}

#[laravel::test]
async fn the_calibrated_pose_reads_as_looking_at_the_screen(app: Application) {
    let calibrated = app
        .post("/calibration")
        .json(json!({ "image": fixture_data_url("one-face.jpg") }))
        .await;

    let first = app
        .post("/frames")
        .with_cookies_from(&calibrated)
        .json(json!({ "image": fixture_data_url("one-face.jpg") }))
        .await;

    first
        .assert_ok()
        .assert_json_path("state", "looking_at_screen")
        .assert_json_path("faces", 1)
        .assert_json_path_where("offset.yaw", |yaw: f32| yaw.abs() < 1e-3)
        .assert_json_path_where("offset.eyesDown", |eyes: f32| eyes.abs() < 1e-3)
        .assert_json_path("event.id", 1)
        .assert_json_path_where("event.image", |image: String| {
            frame::decode(&image).is_ok_and(|thumbnail| thumbnail.dimensions() == (320, 240))
        });

    app.post("/frames")
        .with_cookies_from(&first)
        .json(json!({ "image": fixture_data_url("one-face.jpg") }))
        .await
        .assert_ok()
        .assert_json_path("event", json!(null))
        .assert_session_where("proctor.server_events", |events: Vec<ProctorEvent>| events.len() == 1);
}

#[laravel::test]
async fn several_faces_read_as_more_than_one_person(app: Application) {
    app.post("/frames")
        .with_session(json!({ "proctor": { "server_baseline": { "yaw": 0.0, "pitch": 0.0, "eyesDown": 0.1 } } }))
        .json(json!({ "image": fixture_data_url("two-faces.jpg") }))
        .await
        .assert_ok()
        .assert_json_path("state", "multiple_faces")
        .assert_json_path("faces", 2)
        .assert_json_path("offset", json!(null))
        .assert_json_path("event.state", "multiple_faces");
}

#[laravel::test]
async fn an_empty_frame_reads_as_no_one_in_frame(app: Application) {
    app.post("/frames")
        .with_session(json!({ "proctor": { "server_baseline": { "yaw": 0.0, "pitch": 0.0, "eyesDown": 0.1 } } }))
        .json(json!({ "image": jpeg_data_url(640, 480) }))
        .await
        .assert_ok()
        .assert_json_path("state", "no_face")
        .assert_json_path("faces", 0)
        .assert_session_has("proctor.server_state", "no_face");
}

#[laravel::test]
async fn the_server_log_keeps_the_newest_fifty_events(app: Application) {
    app.post("/frames")
        .with_session(json!({
            "proctor": {
                "server_baseline": { "yaw": 0.0, "pitch": 0.0, "eyesDown": 0.1 },
                "server_state": "looking_away",
                "server_events": proctor_events(50, AttentionState::LookingAway),
            },
        }))
        .json(json!({ "image": jpeg_data_url(640, 480) }))
        .await
        .assert_ok()
        .assert_session_where("proctor.server_events", |events: Vec<ProctorEvent>| {
            events.len() == 50 && events[0].id == 2 && events[49].state == AttentionState::NoFace
        });
}

#[laravel::test]
async fn a_frame_must_be_a_jpeg_data_url(app: Application) {
    let not_images = [
        json!({}),
        json!({ "image": "data:image/png;base64,iVBORw0KGgo=" }),
        json!({ "image": "data:image/jpeg;base64,not base64!" }),
        json!({ "image": "data:image/jpeg;base64,aGVsbG8gd29ybGQ=" }),
    ];

    for body in not_images {
        app.post("/frames")
            .with_session(json!({ "proctor": { "server_baseline": { "yaw": 0.0, "pitch": 0.0, "eyesDown": 0.1 } } }))
            .json(body)
            .await
            .assert_status(422)
            .assert_invalid(&["image"]);
    }
}
