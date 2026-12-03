use app::proctoring::AttentionState;
use app::testing::proctor_events;
use laravel::testing::prelude::*;

#[laravel::test]
async fn the_proctor_page_starts_with_empty_logs(app: Application) {
    app.get("/proctor")
        .await
        .assert_ok()
        .assert_inertia()
        .component("Proctor")
        .has_count("browserEvents", 0)
        .has_count("serverEvents", 0);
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
async fn ending_the_session_clears_everything(app: Application) {
    app.delete("/proctor")
        .with_session(json!({
            "proctor": {
                "server_frames": 7,
                "server_state": "no_face",
                "browser_events": proctor_events(2, AttentionState::LookingAtScreen),
                "server_events": proctor_events(3, AttentionState::NoFace),
            },
        }))
        .await
        .assert_redirect_to("/proctor")
        .assert_session_missing("proctor");
}
