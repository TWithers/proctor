use std::time::Instant;

use laravel::prelude::*;
use laravel::validation::invalid;
use serde::Serialize;

use crate::proctoring::{self, AttentionState, Detector, ProctorEvent, detector, frame};

#[laravel::input]
#[validate(anyone)]
pub struct StoreFrame {
    #[validate(required, starts_with("data:image/jpeg;base64,"), max_length(1_400_000))]
    image: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Detection {
    state: AttentionState,
    event: Option<ProctorEvent>,
    elapsed_ms: f64,
}

pub async fn store(session: Session, Valid(input): Valid<StoreFrame>) -> laravel::Result<Json<Detection>> {
    let started = Instant::now();

    let Ok(image) = frame::decode(&input.image) else {
        invalid!(image => "The image must be a readable JPEG.");
    };

    let state = detector::detect(&image, proctoring::next_frame_number(&session));

    let event = if proctoring::server_state_changed(&session, state) {
        Some(proctoring::record(
            &session,
            Detector::Server,
            state,
            frame::thumbnail(&image)?,
        ))
    } else {
        None
    };

    Ok(Json(Detection {
        state,
        event,
        elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
    }))
}
