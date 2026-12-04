use std::time::Instant;

use laravel::prelude::*;
use laravel::validation::invalid;
use serde::Serialize;

use crate::proctoring::detector::FaceDetector;
use crate::proctoring::pose::{self, HeadPose};
use crate::proctoring::{self, AttentionState, Detector, ProctorEvent, frame};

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
    faces: usize,
    offset: Option<HeadPose>,
    elapsed_ms: f64,
}

pub async fn store(
    session: Session,
    detector: Inject<FaceDetector>,
    Valid(input): Valid<StoreFrame>,
) -> laravel::Result<Json<Detection>> {
    let started = Instant::now();

    let baseline = proctoring::server_baseline(&session).or_abort(409)?;

    let Ok(image) = frame::decode(&input.image) else {
        invalid!(image => "The image must be a readable JPEG.");
    };

    let measurement = FaceDetector::detect(detector, image.clone()).await?;
    let assessment = pose::assess(&measurement, baseline);

    let event = if proctoring::server_state_changed(&session, assessment.state) {
        Some(proctoring::record(
            &session,
            Detector::Server,
            assessment.state,
            frame::thumbnail(&image)?,
        ))
    } else {
        None
    };

    Ok(Json(Detection {
        state: assessment.state,
        event,
        faces: measurement.faces,
        offset: assessment.offset,
        elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
    }))
}
