use laravel::prelude::*;

use crate::proctoring::{self, BrowserStats, Detector, ServerStats, Summary};

/// Ends the session with what the page measured; the server adds the event counts from its own logs.
#[laravel::input]
#[validate(anyone)]
pub struct StoreSummary {
    browser: Option<BrowserMeasurements>,
    server: ServerMeasurements,
}

#[laravel::input]
#[serde(rename_all = "camelCase")]
pub struct BrowserMeasurements {
    #[validate(required)]
    frames: u64,
    #[validate(between(0.0, 1000.0))]
    average_fps: Option<f64>,
    #[validate(between(0.0, 60000.0))]
    average_model_ms: Option<f64>,
}

#[laravel::input]
#[serde(rename_all = "camelCase")]
pub struct ServerMeasurements {
    #[validate(required)]
    frames: u64,
    #[validate(between(0.0, 60000.0))]
    average_server_ms: Option<f64>,
    #[validate(between(0.0, 60000.0))]
    average_round_trip_ms: Option<f64>,
}

pub async fn store(session: Session, Valid(input): Valid<StoreSummary>) -> Json<Summary> {
    let summary = Summary {
        ended_at: laravel::now().timestamp(),
        browser: input.browser.map(|browser| BrowserStats {
            frames: browser.frames,
            average_fps: browser.average_fps,
            average_model_ms: browser.average_model_ms,
            events: proctoring::events_logged(&session, Detector::Browser),
        }),
        server: ServerStats {
            frames: input.server.frames,
            average_server_ms: input.server.average_server_ms,
            average_round_trip_ms: input.server.average_round_trip_ms,
            events: proctoring::events_logged(&session, Detector::Server),
        },
    };

    proctoring::end(&session, &summary);

    Json(summary)
}
