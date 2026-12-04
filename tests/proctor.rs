use app::proctoring::AttentionState;
use app::testing::proctor_events;
use laravel::testing::prelude::*;
use serde_json::Value;

#[laravel::test]
async fn the_proctor_page_starts_with_empty_logs_and_no_summary(app: Application) {
    app.get("/proctor")
        .await
        .assert_ok()
        .assert_inertia()
        .component("Proctor")
        .has_count("browserEvents", 0)
        .has_count("serverEvents", 0)
        .equals("summary", json!(null));
}

#[laravel::test]
async fn the_proctor_page_shows_both_logs_from_the_session(app: Application) {
    app.get("/proctor")
        .with_session(json!({
            "proctor": {
                "browser_events": proctor_events(2, AttentionState::LookingAtScreen),
                "server_events": proctor_events(3, AttentionState::NoFace),
            },
        }))
        .await
        .assert_inertia()
        .component("Proctor")
        .has_count("browserEvents", 2)
        .has_count("serverEvents", 3)
        .equals("browserEvents.0.state", "looking_at_screen")
        .equals("serverEvents.2.id", 3);
}

#[laravel::test]
async fn an_ended_session_shows_its_summary_with_both_logs(app: Application) {
    app.get("/proctor")
        .with_session(json!({
            "proctor": {
                "browser_events": proctor_events(2, AttentionState::LookingAtScreen),
                "server_events": proctor_events(3, AttentionState::NoFace),
                "summary": summary(),
            },
        }))
        .await
        .assert_inertia()
        .component("Proctor")
        .has_count("browserEvents", 2)
        .has_count("serverEvents", 3)
        .equals("summary.browser.averageFps", 14.2)
        .equals("summary.server.events", 3);
}

#[laravel::test]
async fn starting_a_session_clears_the_last_one(app: Application) {
    app.post("/proctor")
        .with_session(json!({
            "proctor": {
                "server_baseline": { "yaw": 0.0, "pitch": 0.0, "eyesDown": 0.1 },
                "server_state": "no_face",
                "browser_events": proctor_events(2, AttentionState::LookingAtScreen),
                "server_events": proctor_events(3, AttentionState::NoFace),
                "summary": summary(),
            },
        }))
        .await
        .assert_redirect_to("/proctor")
        .assert_session_missing("proctor");
}

fn summary() -> Value {
    json!({
        "endedAt": "2026-12-04T15:00:00Z",
        "browser": { "frames": 2400, "averageFps": 14.2, "averageModelMs": 21.4, "events": 2 },
        "server": { "frames": 48, "averageServerMs": 65.2, "averageRoundTripMs": 79.0, "events": 3 },
    })
}
