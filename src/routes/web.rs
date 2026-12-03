use laravel::http::middleware::PreventRequestForgery;
use laravel::prelude::*;

use crate::http::handlers::{browser_events, calibrations, frames, proctor, welcome};

pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);

    route.get("/proctor", proctor::show);
    route.delete("/proctor", proctor::destroy);

    route.post("/calibration", calibrations::store);
    route.post("/frames", frames::store);
    route.post("/browser-events", browser_events::store);

    route
        .fallback(async || laravel::abort(404))
        .without_middleware::<PreventRequestForgery>();
}
