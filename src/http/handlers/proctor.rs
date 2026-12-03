use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::http::handlers::welcome;
use crate::proctoring::{self, Detector};

pub async fn show(session: Session) -> Page {
    inertia::render(
        "Proctor",
        props! {
            browserEvents => proctoring::events(&session, Detector::Browser),
            serverEvents => proctoring::events(&session, Detector::Server),
        },
    )
}

pub async fn destroy(session: Session) -> Redirect {
    proctoring::clear(&session);

    redirect!(welcome::show).with(
        "status",
        "Session ended. The camera is off, and its events and frames are gone.",
    )
}
