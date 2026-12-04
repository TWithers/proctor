use laravel::prelude::*;
use laravel::validation::invalid;
use serde::Serialize;

use crate::proctoring::{self, AttentionState, Detector, ProctorEvent, frame};

#[laravel::input]
#[validate(anyone)]
pub struct StoreBrowserEvent {
    state: AttentionState,
    #[validate(required, starts_with("data:image/jpeg;base64,"), max_length(1_400_000))]
    image: String,
}

#[derive(Serialize)]
pub struct Recorded {
    event: ProctorEvent,
}

pub async fn store(session: Session, Valid(input): Valid<StoreBrowserEvent>) -> laravel::Result<Json<Recorded>> {
    if frame::decode(&input.image).is_err() {
        invalid!(image => "The image must be a readable JPEG.");
    }

    let event = proctoring::record(&session, Detector::Browser, input.state, input.image);

    Ok(Json(Recorded { event }))
}
