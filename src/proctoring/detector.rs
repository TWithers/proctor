use std::sync::Mutex;

use image::DynamicImage;
use image::imageops::FilterType;
use laravel::container::{Inject, singleton};
use laravel::task;
use ort::environment::Environment;
use ort::session::{Session, SessionOutputs};
use ort::value::Tensor;

const MODEL: &[u8] = include_bytes!("../../resources/models/face_detection_yunet_2023mar.onnx");

const INPUT_SIZE: usize = 640;
const STRIDES: [usize; 3] = [8, 16, 32];
const SCORE_THRESHOLD: f32 = 0.8;
const NMS_THRESHOLD: f32 = 0.3;

// ONNX Runtime allows one environment per process, but tests build an application each...
static ENVIRONMENT: Mutex<Option<Environment>> = Mutex::new(None);

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub x: f32,
    pub y: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bounds {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

/// The five keypoints YuNet finds, named from the person's point of view.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Landmarks {
    pub right_eye: Point,
    pub left_eye: Point,
    pub nose: Point,
    pub right_mouth: Point,
    pub left_mouth: Point,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Face {
    pub score: f32,
    pub bounds: Bounds,
    pub landmarks: Landmarks,
}

/// YuNet face detection through ONNX Runtime, whose sessions need exclusive access to run.
pub struct FaceDetector {
    session: Mutex<Session>,
}

#[singleton]
async fn face_detector() -> laravel::Result<FaceDetector> {
    let session = Session::builder(&environment()?)?.commit_from_memory(MODEL)?;

    Ok(FaceDetector {
        session: Mutex::new(session),
    })
}

fn environment() -> laravel::Result<Environment> {
    let mut shared = ENVIRONMENT
        .lock()
        .map_err(|_| laravel::Error::msg("the ONNX Runtime environment lock is poisoned"))?;

    if let Some(environment) = shared.as_ref() {
        return Ok(environment.clone());
    }

    let environment = ort::init().with_name("proctor").build()?;
    *shared = Some(environment.clone());

    Ok(environment)
}

impl FaceDetector {
    pub async fn detect(detector: Inject<Self>, image: DynamicImage) -> laravel::Result<Vec<Face>> {
        task::spawn_blocking(move || detector.detect_blocking(&image)).await?
    }

    fn detect_blocking(&self, image: &DynamicImage) -> laravel::Result<Vec<Face>> {
        let (input, scale) = letterbox(image);
        let tensor = Tensor::from_array(([1, 3, INPUT_SIZE, INPUT_SIZE], input))?;

        let mut session = self
            .session
            .lock()
            .map_err(|_| laravel::Error::msg("the face detector's session is poisoned"))?;

        let outputs = session.run(ort::inputs!["input" => tensor])?;
        let candidates = decode(&outputs, scale)?;

        Ok(suppress_overlaps(candidates))
    }
}

/// Fits the image inside the model's square input, padding bottom and right, as BGR planes of 0–255 floats.
fn letterbox(image: &DynamicImage) -> (Vec<f32>, f32) {
    let size = INPUT_SIZE as u32;
    let resized = image.resize(size, size, FilterType::Triangle).to_rgb8();
    let scale = resized.width() as f32 / image.width() as f32;

    let plane = INPUT_SIZE * INPUT_SIZE;
    let mut input = vec![0.0; 3 * plane];

    for (x, y, pixel) in resized.enumerate_pixels() {
        let [red, green, blue] = pixel.0;
        let offset = y as usize * INPUT_SIZE + x as usize;

        input[offset] = f32::from(blue);
        input[plane + offset] = f32::from(green);
        input[2 * plane + offset] = f32::from(red);
    }

    (input, scale)
}

fn decode(outputs: &SessionOutputs<'_>, scale: f32) -> laravel::Result<Vec<Face>> {
    let mut faces = Vec::new();

    for stride in STRIDES {
        let (_, classes) = outputs[format!("cls_{stride}").as_str()].try_extract_tensor::<f32>()?;
        let (_, objectness) = outputs[format!("obj_{stride}").as_str()].try_extract_tensor::<f32>()?;
        let (_, boxes) = outputs[format!("bbox_{stride}").as_str()].try_extract_tensor::<f32>()?;
        let (_, keypoints) = outputs[format!("kps_{stride}").as_str()].try_extract_tensor::<f32>()?;

        let columns = INPUT_SIZE / stride;
        let stride = stride as f32;

        for cell in 0..classes.len() {
            let score = (classes[cell].clamp(0.0, 1.0) * objectness[cell].clamp(0.0, 1.0)).sqrt();

            if score < SCORE_THRESHOLD {
                continue;
            }

            let column = (cell % columns) as f32;
            let row = (cell / columns) as f32;
            let [dx, dy, dw, dh] = [0, 1, 2, 3].map(|offset| boxes[cell * 4 + offset]);

            let width = dw.exp() * stride;
            let height = dh.exp() * stride;
            let center_x = (column + dx) * stride;
            let center_y = (row + dy) * stride;

            let keypoint = |index: usize| Point {
                x: (keypoints[cell * 10 + index * 2] + column) * stride / scale,
                y: (keypoints[cell * 10 + index * 2 + 1] + row) * stride / scale,
            };

            faces.push(Face {
                score,
                bounds: Bounds {
                    x: (center_x - width / 2.0) / scale,
                    y: (center_y - height / 2.0) / scale,
                    width: width / scale,
                    height: height / scale,
                },
                landmarks: Landmarks {
                    right_eye: keypoint(0),
                    left_eye: keypoint(1),
                    nose: keypoint(2),
                    right_mouth: keypoint(3),
                    left_mouth: keypoint(4),
                },
            });
        }
    }

    Ok(faces)
}

fn suppress_overlaps(mut candidates: Vec<Face>) -> Vec<Face> {
    candidates.sort_by(|a, b| b.score.total_cmp(&a.score));

    let mut kept: Vec<Face> = Vec::new();

    for candidate in candidates {
        if kept
            .iter()
            .all(|face| overlap(&face.bounds, &candidate.bounds) <= NMS_THRESHOLD)
        {
            kept.push(candidate);
        }
    }

    kept
}

fn overlap(a: &Bounds, b: &Bounds) -> f32 {
    let width = (a.x + a.width).min(b.x + b.width) - a.x.max(b.x);
    let height = (a.y + a.height).min(b.y + b.height) - a.y.max(b.y);

    if width <= 0.0 || height <= 0.0 {
        return 0.0;
    }

    let intersection = width * height;

    intersection / (a.width * a.height + b.width * b.height - intersection)
}
