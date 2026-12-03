use laravel::prelude::*;
use serde_json::json;

pub fn routes(route: &mut Router) {
    route.get("/version", async || Json(json!({ "laravel": laravel::VERSION })));
    route.get("/ping", async || Json(json!({ "message": "pong" })));

    route.fallback(async || laravel::abort(404));
}
