import { useEffect, useState } from 'react';

import { attentionStates, toneClasses, type ProctorEvent } from './types';

const WINDOW_MS = 2 * 60 * 1000;

interface Channel {
    label: string;
    events: ProctorEvent[];
}

interface Segment {
    id: number;
    left: number;
    width: number;
    className: string;
    title: string;
}

/** Each detector's states over the last two minutes on a shared time axis, so disagreements line up. */
export default function StateRibbon({ channels }: { channels: Channel[] }) {
    const now = useNow();

    return (
        <figure className="flex flex-col gap-3">
            <figcaption className="text-sm text-graphite">States over the last two minutes</figcaption>

            <div className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2">
                {channels.map(({ label, events }) => (
                    <div key={label} className="contents">
                        <span className="text-sm font-semibold text-ink">{label}</span>
                        <div className="relative h-7 overflow-hidden rounded-sm bg-rule/60">
                            {segments(events, now).map((segment) => (
                                <div
                                    key={segment.id}
                                    title={segment.title}
                                    className={`absolute inset-y-0 border-l-2 border-paper ${segment.className}`}
                                    style={{ left: `${segment.left}%`, width: `${segment.width}%` }}
                                />
                            ))}
                        </div>
                    </div>
                ))}

                <span />
                <div className="flex justify-between text-xs text-graphite">
                    <span>2 minutes ago</span>
                    <span>Now</span>
                </div>
            </div>
        </figure>
    );
}

function segments(events: ProctorEvent[], now: number): Segment[] {
    const windowStart = now - WINDOW_MS;

    return events.flatMap((event, index) => {
        const start = Math.max(Date.parse(event.capturedAt), windowStart);
        const next = events[index + 1];
        const end = next ? Date.parse(next.capturedAt) : now;

        if (end <= windowStart) {
            return [];
        }

        const { label, tone } = attentionStates[event.state];

        return [
            {
                id: event.id,
                left: ((start - windowStart) / WINDOW_MS) * 100,
                width: ((end - start) / WINDOW_MS) * 100,
                className: toneClasses[tone].fill,
                title: label,
            },
        ];
    });
}

function useNow(): number {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const interval = window.setInterval(() => setNow(Date.now()), 1000);

        return () => window.clearInterval(interval);
    }, []);

    return now;
}
