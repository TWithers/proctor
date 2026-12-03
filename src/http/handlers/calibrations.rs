use laravel::prelude::*;
use laravel::validation::invalid;
use serde::Serialize;

use crate::proctoring::detector::FaceDetector;
use crate::proctoring::pose::HeadPose;
use crate::proctoring::{self, frame};

#[laravel::input]
#[validate(anyone)]
pub struct StoreCalibration {
    #[validate(required, starts_with("data:image/jpeg;base64,"), max_length(1_400_000))]
    image: String,
}

#[derive(Serialize)]
pub struct Calibrated {
    baseline: HeadPose,
}

pub async fn store(
    session: Session,
    detector: Inject<FaceDetector>,
    Valid(input): Valid<StoreCalibration>,
) -> laravel::Result<Json<Calibrated>> {
    let Ok(image) = frame::decode(&input.image) else {
        invalid!(image => "The image must be a readable JPEG.");
    };

    let faces = FaceDetector::detect(detector, image).await?;

    let [face] = faces.as_slice() else {
        invalid!(image => format!("We need to see exactly one face to calibrate. We saw {}.", faces.len()));
    };

    let baseline = HeadPose::from_landmarks(&face.landmarks);

    proctoring::calibrate_server(&session, baseline);

    Ok(Json(Calibrated { baseline }))
}
