import { useEffect, useRef, useState } from 'react';

import { describeError, post } from './requestQueue';
import type { BrowserCalibration } from './useBrowserDetector';

const COUNTDOWN_SECONDS = 3;

export type CalibrationStatus =
    | { phase: 'counting'; secondsLeft: number }
    | { phase: 'checking' }
    | { phase: 'failed'; message: string }
    | { phase: 'done' };

/** Counts down while the person looks at the screen: the browser samples the whole time, then the server gets one frame. */
export function useCalibration(enabled: boolean, captureFrame: () => string | null, browser: BrowserCalibration) {
    const [status, setStatus] = useState<CalibrationStatus>({ phase: 'counting', secondsLeft: COUNTDOWN_SECONDS });
    const [attempt, setAttempt] = useState(0);

    const capture = useRef(captureFrame);
    capture.current = captureFrame;

    const browserCalibration = useRef(browser);
    browserCalibration.current = browser;

    useEffect(() => {
        if (!enabled) {
            return;
        }

        let cancelled = false;
        let secondsLeft = COUNTDOWN_SECONDS;

        browserCalibration.current.begin();

        const calibrate = async () => {
            const browserFailure = browserCalibration.current.finish();

            if (browserFailure) {
                setStatus({ phase: 'failed', message: browserFailure });
                return;
            }

            const image = capture.current();

            if (!image) {
                setStatus({ phase: 'failed', message: 'The camera hasn’t shown a picture yet.' });
                return;
            }

            setStatus({ phase: 'checking' });

            try {
                await post('/calibration', { image });

                if (!cancelled) {
                    browserCalibration.current.confirm();
                    setStatus({ phase: 'done' });
                }
            } catch (error) {
                if (!cancelled) {
                    setStatus({ phase: 'failed', message: describeError(error) });
                }
            }
        };

        const interval = window.setInterval(() => {
            secondsLeft -= 1;

            if (secondsLeft > 0) {
                setStatus({ phase: 'counting', secondsLeft });
                return;
            }

            window.clearInterval(interval);
            void calibrate();
        }, 1000);

        return () => {
            cancelled = true;
            window.clearInterval(interval);
        };
    }, [enabled, attempt]);

    const restart = () => {
        setStatus({ phase: 'counting', secondsLeft: COUNTDOWN_SECONDS });
        setAttempt((count) => count + 1);
    };

    return { status, restart };
}
