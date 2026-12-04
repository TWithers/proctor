use app::proctoring::{AttentionState, ServerStats, Summary};
use app::testing::proctor_events;
use laravel::testing::prelude::*;
use serde_json::Value;

fn measurements() -> Value {
    json!({
        "browser": { "frames": 2400, "averageFps": 14.2, "averageModelMs": 21.4 },
        "server": { "frames": 48, "averageServerMs": 65.2, "averageRoundTripMs": 79.0 },
    })
}

fn live_session() -> Value {
    json!({
        "proctor": {
            "server_baseline": { "yaw": 0.0, "pitch": 0.0, "eyesDown": 0.1 },
            "server_state": "looking_at_screen",
            "browser_events": proctor_events(4, AttentionState::LookingAtScreen),
            "server_events": proctor_events(3, AttentionState::LookingAtScreen),
        },
    })
}

#[laravel::test]
async fn ending_a_session_keeps_both_logs_and_stores_the_summary(app: Application) {
    app.post("/proctor/summary")
        .json(measurements())
        .with_session(live_session())
        .await
        .assert_ok()
        .assert_json_path("browser.frames", 2400)
        .assert_json_path("browser.averageFps", 14.2)
        .assert_json_path("browser.events", 4)
        .assert_json_path("server.averageRoundTripMs", 79.0)
        .assert_json_path("server.events", 3)
        .assert_session_where("proctor.summary", |summary: Summary| {
            summary.server
                == ServerStats {
                    frames: 48,
                    average_server_ms: Some(65.2),
                    average_round_trip_ms: Some(79.0),
                    events: 3,
                }
        })
        .assert_session_where("proctor.browser_events", |events: Vec<Value>| events.len() == 4)
        .assert_session_where("proctor.server_events", |events: Vec<Value>| events.len() == 3)
        .assert_session_missing("proctor.server_baseline")
        .assert_session_missing("proctor.server_state");
}

#[laravel::test]
async fn the_server_counts_events_past_the_ones_the_log_still_holds(app: Application) {
    let mut events = proctor_events(60, AttentionState::LookingAway);
    events.drain(..10);

    app.post("/proctor/summary")
        .json(measurements())
        .with_session(json!({ "proctor": { "server_events": events } }))
        .await
        .assert_ok()
        .assert_json_path("server.events", 60)
        .assert_json_path("browser.events", 0);
}

#[laravel::test]
async fn a_browser_detector_that_never_started_has_no_stats(app: Application) {
    app.post("/proctor/summary")
        .json(
            json!({ "browser": null, "server": { "frames": 0, "averageServerMs": null, "averageRoundTripMs": null } }),
        )
        .with_session(live_session())
        .await
        .assert_ok()
        .assert_json_path("browser", json!(null))
        .assert_json_path("server.frames", 0)
        .assert_json_path("server.averageServerMs", json!(null));
}

#[laravel::test]
async fn the_summary_needs_sensible_measurements(app: Application) {
    app.post("/proctor/summary")
        .json(json!({
            "browser": { "frames": 10, "averageFps": -3.0 },
            "server": { "averageServerMs": 65.2 },
        }))
        .await
        .assert_status(422)
        .assert_invalid(&["browser.averageFps", "server.frames"]);
}
