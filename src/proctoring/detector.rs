use std::num::NonZeroU32;
use std::sync::Mutex;

use image::DynamicImage;
use laravel::container::{Inject, singleton};
use laravel::task;
use mediapipe::{Category, FaceLandmarker, FaceLandmarkerResult, Image, ModelSource, Size};

use super::pose::{HeadPose, Measurement};

/// The model file the browser loads too, so both columns run the same weights.
const MODEL: &[u8] = include_bytes!("../../resources/models/face_landmarker.task");

/// Two is enough to tell one person from more than one, as in the browser.
const MAX_FACES: NonZeroU32 = NonZeroU32::new(2).unwrap();

/// MediaPipe's face landmarker through its native library. A landmarker takes one image at a time, and image mode
/// keeps no tracking state, so frames from every session can share it.
pub struct FaceDetector {
    landmarker: Mutex<FaceLandmarker>,
}

#[singleton]
async fn face_detector() -> laravel::Result<FaceDetector> {
    // The first build fetches and opens libmediapipe, so it stays off the async runtime...
    let landmarker = task::spawn_blocking(|| {
        FaceLandmarker::builder(ModelSource::bytes(MODEL))
            .num_faces(MAX_FACES)
            .output_blendshapes(true)
            .output_transformation_matrixes(true)
            .build()
    })
    .await??;

    Ok(FaceDetector {
        landmarker: Mutex::new(landmarker),
    })
}

impl FaceDetector {
    pub async fn detect(detector: Inject<Self>, image: DynamicImage) -> laravel::Result<Measurement> {
        task::spawn_blocking(move || detector.detect_blocking(&image)).await?
    }

    fn detect_blocking(&self, image: &DynamicImage) -> laravel::Result<Measurement> {
        let rgb = image.to_rgb8();
        let size = Size {
            width: rgb.width(),
            height: rgb.height(),
        };
        let image = Image::from_rgb(size, rgb.as_raw())?;

        let result = self
            .landmarker
            .lock()
            .map_err(|_| laravel::Error::msg("the face landmarker lock is poisoned"))?
            .detect(&image)?;

        Ok(measure(&result))
    }
}

fn measure(result: &FaceLandmarkerResult) -> Measurement {
    let faces = result.landmarks.len();

    let pose = match (
        faces,
        result.transformation_matrixes.first(),
        result.blendshapes.first(),
    ) {
        (1, Some(matrix), Some(blendshapes)) => Some(HeadPose::from_transform(
            matrix.as_column_major(),
            [
                score(blendshapes, "eyeLookDownLeft"),
                score(blendshapes, "eyeLookDownRight"),
            ],
        )),
        _ => None,
    };

    Measurement { faces, pose }
}

fn score(blendshapes: &[Category], name: &str) -> f32 {
    blendshapes
        .iter()
        .find(|category| category.category_name.as_deref() == Some(name))
        .map_or(0.0, |category| category.score.get())
}
