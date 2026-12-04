import { useId, ViewTransition } from 'react';

import { attentionStates, toneClasses, type ProctorEvent, type Reading } from './types';

export interface Stat {
    label: string;
    value: string;
    unit?: string;
}

interface Props {
    title: string;
    method: string;
    reading: Reading;
    unavailable?: string;
    /** An ended session's totals, shown in place of the live reading. */
    stats?: Stat[];
}

export default function DetectorColumn({ title, method, reading, unavailable, stats }: Props) {
    const headingId = useId();

    return (
        <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-5">
            <header className="flex flex-col gap-1">
                <h2 id={headingId} className="text-xl font-extrabold tracking-tight text-ink">
                    {title}
                </h2>
                <p className="text-sm text-graphite">{method}</p>
            </header>

            {unavailable ? (
                <p className="border-y border-rule py-4 text-graphite">{unavailable}</p>
            ) : (
                <ColumnBody reading={reading} title={title} stats={stats} />
            )}
        </section>
    );
}

function ColumnBody({ reading, title, stats }: { reading: Reading; title: string; stats?: Stat[] }) {
    const newestFirst = [...reading.events].reverse();

    return (
        <>
            {stats ? <SessionStats stats={stats} /> : <LiveReading reading={reading} />}

            {newestFirst.length === 0 ? (
                <p className="text-sm text-graphite">
                    {stats
                        ? 'This detector didn’t log any changes.'
                        : 'No changes yet. Each time this detector sees a different state, it’s added here with the frame that triggered it.'}
                </p>
            ) : (
                <ol
                    className="flex max-h-112 flex-col gap-3 overflow-y-auto overscroll-contain pr-2"
                    aria-label={`${title} changes, newest first`}
                >
                    {newestFirst.map((event) => (
                        // Only new rows animate: a moved row would escape the list's scroll clipping mid-transition...
                        <ViewTransition key={event.id} enter="event-enter" update="none" exit="none">
                            <EventRow event={event} />
                        </ViewTransition>
                    ))}
                </ol>
            )}
        </>
    );
}

function SessionStats({ stats }: { stats: Stat[] }) {
    return (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-rule py-4">
            {stats.map(({ label, value, unit }) => (
                <div key={label} className="flex flex-col gap-0.5">
                    <dt className="text-sm text-graphite">{label}</dt>
                    <dd className="text-2xl font-extrabold tracking-tight text-ink tabular-nums">
                        {value}
                        {unit && <span className="ml-1 text-base font-semibold text-graphite">{unit}</span>}
                    </dd>
                </div>
            ))}
        </dl>
    );
}

function LiveReading({ reading }: { reading: Reading }) {
    return (
        <div className="flex flex-col gap-3 border-y border-rule py-4">
            <CurrentState reading={reading} />

            {reading.details.length > 0 && (
                <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm tabular-nums">
                    {reading.details.map(({ label, value }) => (
                        <div key={label} className="flex gap-1.5">
                            <dt className="text-graphite">{label}</dt>
                            <dd className="font-semibold text-ink">{value}</dd>
                        </div>
                    ))}
                </dl>
            )}

            {reading.error && (
                <p role="alert" className="text-sm font-semibold text-flag">
                    {reading.error}. Retrying with the next frame.
                </p>
            )}
        </div>
    );
}

function CurrentState({ reading }: { reading: Reading }) {
    if (!reading.state) {
        return <p className="text-lg font-semibold text-graphite">Waiting for the first reading</p>;
    }

    const { label, tone } = attentionStates[reading.state];

    return (
        <p className={`flex items-center gap-2.5 text-lg font-semibold ${toneClasses[tone].text}`} aria-live="polite">
            <span aria-hidden className={`size-3 rounded-full ${toneClasses[tone].fill}`} />
            {label}
        </p>
    );
}

function EventRow({ event }: { event: ProctorEvent }) {
    const { label, tone } = attentionStates[event.state];

    return (
        <li className="flex items-center gap-4">
            <img
                src={event.image}
                alt={`Frame when the state changed to ${label.toLowerCase()}`}
                width={96}
                height={72}
                className={`h-18 w-24 shrink-0 rounded-sm border-l-4 object-cover ${toneClasses[tone].border}`}
            />
            <div className="flex flex-col">
                <span className="font-semibold text-ink">{label}</span>
                <time dateTime={event.capturedAt} className="text-sm text-graphite tabular-nums">
                    {new Date(event.capturedAt).toLocaleTimeString()}
                </time>
            </div>
        </li>
    );
}
