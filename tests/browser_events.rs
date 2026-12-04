use app::proctoring::{AttentionState, ProctorEvent};
use app::testing::{jpeg_data_url, proctor_events};
use laravel::testing::prelude::*;

#[laravel::test]
async fn the_browser_records_a_state_change(app: Application) {
    let thumbnail = jpeg_data_url(320, 240);

    app.post("/browser-events")
        .json(json!({ "state": "looking_at_keyboard", "image": thumbnail }))
        .await
        .assert_ok()
        .assert_json_path("event.id", 1)
        .assert_json_path("event.state", "looking_at_keyboard")
        .assert_json_path("event.image", &thumbnail)
        .assert_session_where("proctor.browser_events", |events: Vec<ProctorEvent>| events.len() == 1);
}

#[laravel::test]
async fn the_browser_log_keeps_the_newest_fifty_events(app: Application) {
    app.post("/browser-events")
        .with_session(json!({
            "proctor": { "browser_events": proctor_events(50, AttentionState::LookingAtScreen) },
        }))
        .json(json!({ "state": "looking_away", "image": jpeg_data_url(320, 240) }))
        .await
        .assert_ok()
        .assert_session_where("proctor.browser_events", |events: Vec<ProctorEvent>| {
            events.len() == 50 && events[0].id == 2 && events[49].state == AttentionState::LookingAway
        });
}

#[laravel::test]
async fn a_browser_event_needs_a_known_state(app: Application) {
    app.post("/browser-events")
        .json(json!({ "state": "asleep", "image": jpeg_data_url(320, 240) }))
        .await
        .assert_status(422)
        .assert_invalid(&["state"]);
}

#[laravel::test]
async fn a_browser_event_needs_a_jpeg_thumbnail(app: Application) {
    app.post("/browser-events")
        .json(json!({ "state": "looking_away", "image": "data:image/jpeg;base64,aGVsbG8gd29ybGQ=" }))
        .await
        .assert_status(422)
        .assert_invalid(&["image"]);
}
