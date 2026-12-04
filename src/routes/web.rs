use laravel::http::middleware::PreventRequestForgery;
use laravel::prelude::*;

use crate::http::handlers::{browser_events, calibrations, frames, proctor, summaries, welcome};

pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);

    route.get("/proctor", proctor::show);
    route.post("/proctor", proctor::store);
    route.post("/proctor/summary", summaries::store);

    route.post("/calibration", calibrations::store);
    route.post("/frames", frames::store);
    route.post("/browser-events", browser_events::store);

    route
        .fallback(async || laravel::abort(404))
        .without_middleware::<PreventRequestForgery>();
}
