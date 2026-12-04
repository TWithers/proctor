import { router } from '@inertiajs/react';

import DetectorColumn, { type Stat } from './DetectorColumn';
import SessionLayout, { browserDetector, serverDetector, solidButton } from './SessionLayout';
import StateRibbon from './StateRibbon';
import type { ProctorEvent, Reading, Summary } from './types';

interface Props {
    browserEvents: ProctorEvent[];
    serverEvents: ProctorEvent[];
    summary: Summary;
}

/** An ended session: the camera is off, and each detector's totals sit above the log it kept. */
export default function EndedSession({ browserEvents, serverEvents, summary }: Props) {
    const endedAt = Date.parse(summary.endedAt);

    return (
        <SessionLayout
            description={`Ended at ${new Date(endedAt).toLocaleTimeString()}. The camera is off, and these events stay here until you start a new session.`}
            action={
                <button type="button" onClick={() => router.post('/proctor')} className={solidButton}>
                    Start session
                </button>
            }
            stage={
                <div className="flex size-full items-center justify-center text-lg font-semibold text-paper/70">
                    Camera off
                </div>
            }
            ribbon={
                <StateRibbon
                    endedAt={endedAt}
                    channels={[
                        { label: 'Browser', events: browserEvents },
                        { label: 'Server', events: serverEvents },
                    ]}
                />
            }
        >
            <DetectorColumn
                {...browserDetector}
                reading={logOnly(browserEvents)}
                stats={summary.browser ? browserStats(summary.browser) : undefined}
                unavailable={summary.browser ? undefined : 'The in-browser detector didn’t run in this session.'}
            />
            <DetectorColumn {...serverDetector} reading={logOnly(serverEvents)} stats={serverStats(summary.server)} />
        </SessionLayout>
    );
}

// Processing time leads each column, so the two sit side by side; the totals line up beneath them...
function browserStats(browser: NonNullable<Summary['browser']>): Stat[] {
    return [
        { label: 'Average model time', ...average(browser.averageModelMs, 1, 'ms') },
        { label: 'Average rate', ...average(browser.averageFps, 1, 'fps') },
        { label: 'Frames analyzed', value: browser.frames.toLocaleString() },
        { label: 'Events logged', value: browser.events.toLocaleString() },
    ];
}

function serverStats(server: Summary['server']): Stat[] {
    return [
        { label: 'Average server time', ...average(server.averageServerMs, 1, 'ms') },
        { label: 'Average round trip', ...average(server.averageRoundTripMs, 0, 'ms') },
        { label: 'Frames analyzed', value: server.frames.toLocaleString() },
        { label: 'Events logged', value: server.events.toLocaleString() },
    ];
}

function average(value: number | null, digits: number, unit: string): Pick<Stat, 'value' | 'unit'> {
    return value === null ? { value: '—' } : { value: value.toFixed(digits), unit };
}

function logOnly(events: ProctorEvent[]): Reading {
    return { state: null, events, error: null, details: [] };
}
