import { router } from '@inertiajs/react';
import { useCallback, useState, type ReactNode } from 'react';

import DetectorColumn from './DetectorColumn';
import { captureJpeg, FRAME_WIDTH } from './frames';
import { describeError, post } from './requestQueue';
import SessionLayout, { browserDetector, outlineButton, serverDetector } from './SessionLayout';
import StateRibbon from './StateRibbon';
import type { ProctorEvent } from './types';
import { useBrowserDetector, type BrowserDetectorStatus } from './useBrowserDetector';
import { useCalibration, type CalibrationStatus } from './useCalibration';
import { useCamera, type CameraStatus } from './useCamera';
import { useServerDetector } from './useServerDetector';

interface Props {
    browserEvents: ProctorEvent[];
    serverEvents: ProctorEvent[];
}

/** The camera, both detectors and their logs while a session runs. */
export default function LiveSession({ browserEvents, serverEvents }: Props) {
    const [ending, setEnding] = useState(false);
    const [endError, setEndError] = useState<string | null>(null);

    const camera = useCamera();
    const { video } = camera;
    const running = camera.status === 'ready' && !ending;

    const captureFrame = useCallback(() => (video.current ? captureJpeg(video.current, FRAME_WIDTH) : null), [video]);

    const browser = useBrowserDetector(browserEvents, video, running);
    const calibration = useCalibration(running && browser.status !== 'loading', captureFrame, browser.calibration);
    const live = running && calibration.status.phase === 'done';
    const server = useServerDetector(serverEvents, captureFrame, live, calibration.restart);

    // Stopping the detectors first means no frame or event lands after the summary...
    const endSession = () => {
        setEnding(true);
        setEndError(null);

        post('/proctor/summary', { browser: browser.stats(), server: server.stats() })
            .then(() => router.reload())
            .catch((failure: unknown) => {
                setEnding(false);
                setEndError(describeError(failure));
            });
    };

    return (
        <SessionLayout
            description="Your browser checks the camera about 15 times a second and logs a change once it has held for a second. The server checks one frame every 2.5 seconds."
            action={
                <div className="flex flex-col items-end gap-2">
                    <button type="button" onClick={endSession} disabled={ending} className={outlineButton}>
                        {ending ? 'Ending…' : 'End session'}
                    </button>
                    {endError && (
                        <p role="alert" className="text-sm font-semibold text-flag">
                            The session didn’t end: {endError}
                        </p>
                    )}
                </div>
            }
            stage={
                <>
                    <video
                        ref={video}
                        muted
                        playsInline
                        aria-label="Your camera"
                        className="size-full -scale-x-100 object-cover"
                    />
                    <Overlay camera={camera.status} browser={browser.status} calibration={calibration.status}>
                        {(action) =>
                            action === 'camera' ? (
                                <button type="button" onClick={camera.retry} className={outlineButton}>
                                    Try again
                                </button>
                            ) : (
                                <button type="button" onClick={calibration.restart} className={outlineButton}>
                                    Calibrate again
                                </button>
                            )
                        }
                    </Overlay>
                </>
            }
            ribbon={
                <StateRibbon
                    channels={[
                        { label: 'Browser', events: browser.reading.events },
                        { label: 'Server', events: server.reading.events },
                    ]}
                />
            }
        >
            <DetectorColumn
                {...browserDetector}
                reading={browser.reading}
                unavailable={
                    browser.status === 'unavailable'
                        ? `The in-browser detector couldn’t start, so only the server is checking. ${browser.unavailableReason ?? ''}`
                        : undefined
                }
            />
            <DetectorColumn {...serverDetector} reading={server.reading} />
        </SessionLayout>
    );
}

interface OverlayProps {
    camera: CameraStatus;
    browser: BrowserDetectorStatus;
    calibration: CalibrationStatus;
    children: (action: 'camera' | 'calibration') => ReactNode;
}

function Overlay({ camera, browser, calibration, children }: OverlayProps) {
    const content = overlayContent(camera, browser, calibration);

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
    browser: BrowserDetectorStatus,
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

    if (browser === 'loading') {
        return { message: 'Loading the in-browser detector…' };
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
