use app::proctoring::{AttentionState, ProctorEvent, frame};
use app::testing::{jpeg_data_url, proctor_events};
use image::GenericImageView;
use laravel::testing::prelude::*;

#[laravel::test]
async fn the_first_frame_records_a_server_event(app: Application) {
    app.post("/frames")
        .json(json!({ "image": jpeg_data_url(640, 480) }))
        .await
        .assert_ok()
        .assert_json_path("state", "looking_at_screen")
        .assert_json_path("event.id", 1)
        .assert_json_path("event.state", "looking_at_screen")
        .assert_json_path_where("event.image", |image: String| {
            frame::decode(&image).is_ok_and(|thumbnail| thumbnail.dimensions() == (320, 240))
        })
        .assert_session_where("proctor.server_events", |events: Vec<ProctorEvent>| events.len() == 1);
}

#[laravel::test]
async fn a_repeated_state_records_nothing(app: Application) {
    let first = app
        .post("/frames")
        .json(json!({ "image": jpeg_data_url(640, 480) }))
        .await;

    app.post("/frames")
        .with_cookies_from(&first)
        .json(json!({ "image": jpeg_data_url(640, 480) }))
        .await
        .assert_ok()
        .assert_json_path("state", "looking_at_screen")
        .assert_json_path("event", json!(null))
        .assert_session_where("proctor.server_events", |events: Vec<ProctorEvent>| events.len() == 1);
}

#[laravel::test]
async fn a_changed_state_records_the_next_event(app: Application) {
    app.post("/frames")
        .with_session(json!({
            "proctor": {
                "server_frames": 3,
                "server_state": "looking_at_screen",
                "server_events": proctor_events(1, AttentionState::LookingAtScreen),
            },
        }))
        .json(json!({ "image": jpeg_data_url(640, 480) }))
        .await
        .assert_ok()
        .assert_json_path("event.id", 2)
        .assert_json_path("event.state", "looking_at_keyboard")
        .assert_session_has("proctor.server_state", "looking_at_keyboard")
        .assert_session_has("proctor.server_frames", 4);
}

#[laravel::test]
async fn the_server_log_keeps_the_newest_fifty_events(app: Application) {
    app.post("/frames")
        .with_session(json!({
            "proctor": {
                "server_state": "looking_away",
                "server_events": proctor_events(50, AttentionState::LookingAway),
            },
        }))
        .json(json!({ "image": jpeg_data_url(640, 480) }))
        .await
        .assert_ok()
        .assert_session_where("proctor.server_events", |events: Vec<ProctorEvent>| {
            events.len() == 50 && events[0].id == 2 && events[49].id == 51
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
            .json(body)
            .await
            .assert_status(422)
            .assert_invalid(&["image"]);
    }
}
