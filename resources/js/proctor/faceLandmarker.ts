import { FaceLandmarker } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';

import modelAssetPath from '../../models/face_landmarker.task?url';

/** Loads MediaPipe's face landmarker from this app's own assets, on the GPU when the browser allows it. */
export async function loadFaceLandmarker(): Promise<FaceLandmarker> {
    try {
        return await create('GPU');
    } catch {
        return await create('CPU');
    }
}

function create(delegate: 'GPU' | 'CPU'): Promise<FaceLandmarker> {
    return FaceLandmarker.createFromOptions(
        { wasmLoaderPath, wasmBinaryPath },
        {
            baseOptions: { modelAssetPath, delegate },
            runningMode: 'VIDEO',
            numFaces: 2,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
        },
    );
}
