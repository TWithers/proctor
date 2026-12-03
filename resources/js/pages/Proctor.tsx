import { Head, router } from '@inertiajs/react';
import { useCallback, type ReactNode } from 'react';

import DetectorColumn from '../proctor/DetectorColumn';
import { captureJpeg, FRAME_WIDTH } from '../proctor/frames';
import StateRibbon from '../proctor/StateRibbon';
import type { ProctorEvent } from '../proctor/types';
import { useCalibration, type CalibrationStatus } from '../proctor/useCalibration';
import { useCamera, type CameraStatus } from '../proctor/useCamera';
import { useServerDetector } from '../proctor/useServerDetector';

interface Props {
    browserEvents: ProctorEvent[];
    serverEvents: ProctorEvent[];
}

const buttonClasses =
    'rounded-sm border-2 border-current px-4 py-2 font-semibold transition-colors hover:bg-ink hover:text-paper focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-good';

export default function Proctor({ browserEvents, serverEvents }: Props) {
    const camera = useCamera();
    const { video } = camera;

    const captureFrame = useCallback(() => (video.current ? captureJpeg(video.current, FRAME_WIDTH) : null), [video]);

    const calibration = useCalibration(camera.status === 'ready', captureFrame);
    const live = camera.status === 'ready' && calibration.status.phase === 'done';
    const server = useServerDetector(serverEvents, captureFrame, live, calibration.restart);

    return (
        <>
            <Head title="Proctor session" />

            <div className="min-h-screen bg-paper text-ink">
                <main className="mx-auto flex max-w-6xl flex-col gap-10 px-6 py-10 sm:px-10">
                    <header className="flex flex-wrap items-start justify-between gap-6">
                        <div className="flex max-w-2xl flex-col gap-2">
                            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Proctor session</h1>
                            <p className="text-graphite">
                                The server checks a frame from your camera every 2.5 seconds. The in-browser detector
                                arrives in phase 3.
                            </p>
                        </div>

                        <button type="button" onClick={() => router.delete('/proctor')} className={buttonClasses}>
                            End session
                        </button>
                    </header>

                    <div className="grid items-center gap-8 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                        <div className="relative aspect-4/3 w-full overflow-hidden rounded-sm bg-ink">
                            <video
                                ref={video}
                                muted
                                playsInline
                                aria-label="Your camera"
                                className="size-full -scale-x-100 object-cover"
                            />
                            <Overlay camera={camera.status} calibration={calibration.status}>
                                {(action) =>
                                    action === 'camera' ? (
                                        <button type="button" onClick={camera.retry} className={buttonClasses}>
                                            Try again
                                        </button>
                                    ) : (
                                        <button type="button" onClick={calibration.restart} className={buttonClasses}>
                                            Calibrate again
                                        </button>
                                    )
                                }
                            </Overlay>
                        </div>

                        <StateRibbon
                            channels={[
                                { label: 'Browser', events: browserEvents },
                                { label: 'Server', events: server.events },
                            ]}
                        />
                    </div>

                    <div className="grid gap-12 md:grid-cols-2">
                        <DetectorColumn
                            title="In the browser"
                            method="MediaPipe face landmarks"
                            reading={{ state: null, events: browserEvents, error: null, details: [] }}
                            unavailable="The in-browser detector arrives in phase 3."
                        />
                        <DetectorColumn
                            title="On the server"
                            method="YuNet face detection, head pose from five keypoints"
                            reading={server}
                        />
                    </div>
                </main>
            </div>
        </>
    );
}

interface OverlayProps {
    camera: CameraStatus;
    calibration: CalibrationStatus;
    children: (action: 'camera' | 'calibration') => ReactNode;
}

function Overlay({ camera, calibration, children }: OverlayProps) {
    const content = overlayContent(camera, calibration);

    if (!content) {
        return null;
    }

    return (
        <div
            role="status"
            className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-ink/70 p-6 text-center text-paper"
        >
            {content.big && <span className="text-7xl font-extrabold tabular-nums">{content.big}</span>}
            <p className="max-w-sm text-lg font-semibold">{content.message}</p>
            {content.action && children(content.action)}
        </div>
    );
}

function overlayContent(
    camera: CameraStatus,
    calibration: CalibrationStatus,
): { message: string; big?: string; action?: 'camera' | 'calibration' } | null {
    if (camera === 'starting') {
        return { message: 'Waiting for your camera. If your browser asks, choose Allow.' };
    }

    if (camera === 'blocked') {
        return {
            message: 'Camera access is blocked. Allow it from the camera icon in the address bar, then try again.',
            action: 'camera',
        };
    }

    if (camera === 'unavailable') {
        return {
            message: 'No camera is available. Connect one or close other apps using it, then try again.',
            action: 'camera',
        };
    }

    switch (calibration.phase) {
        case 'counting':
            return { big: String(calibration.secondsLeft), message: 'Look at the center of your screen' };
        case 'checking':
            return { message: 'Setting your baseline…' };
        case 'failed':
            return { message: calibration.message, action: 'calibration' };
        case 'done':
            return null;
    }
}
