import EndedSession from '../proctor/EndedSession';
import LiveSession from '../proctor/LiveSession';
import type { ProctorEvent, Summary } from '../proctor/types';

interface Props {
    browserEvents: ProctorEvent[];
    serverEvents: ProctorEvent[];
    summary: Summary | null;
}

export default function Proctor({ browserEvents, serverEvents, summary }: Props) {
    if (summary) {
        return <EndedSession browserEvents={browserEvents} serverEvents={serverEvents} summary={summary} />;
    }

    return <LiveSession browserEvents={browserEvents} serverEvents={serverEvents} />;
}
