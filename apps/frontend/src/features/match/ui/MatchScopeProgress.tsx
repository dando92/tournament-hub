import { getScopeProgress } from '@/features/match/model/matchStatus';
import type { Match } from '@/features/match/model/types';
import { StatusBadge } from '@/shared/components/ui/StatusIcon';

export default function MatchScopeProgress({ matches }: { matches: Match[] }) {
    if (matches.length === 0) {
        return null;
    }
    const { status, completed, total } = getScopeProgress(matches);

    return <StatusBadge status={status} label={`${completed}/${total} completed`} />;
}
