use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::proctoring::{self, Detector};

pub async fn show(session: Session) -> Page {
    inertia::render(
        "Proctor",
        props! {
            browserEvents => proctoring::events(&session, Detector::Browser),
            serverEvents => proctoring::events(&session, Detector::Server),
            summary => proctoring::summary(&session),
        },
    )
}

/// Starts a fresh session, clearing the last one's events, frames and summary.
pub async fn store(session: Session) -> Redirect {
    proctoring::clear(&session);

    redirect!(show)
}
