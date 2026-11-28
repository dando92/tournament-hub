import { Link, useParams } from 'react-router-dom';

import { useManagedSchedule } from '@/features/control-room/model/useManageSchedule';
import ScheduleDraftForm from '@/features/control-room/ui/ScheduleDraftForm';
import { useTournamentPageContext } from '@/features/tournament/model/TournamentPageContext';
import { tournamentPagePath } from '@/features/tournament/model/treeSelection';

export default function ManageSchedulePage() {
    const { scheduleId: scheduleParam } = useParams<{ scheduleId: string }>();
    const scheduleId = scheduleParam ? Number(scheduleParam) : null;
    const { tournamentId, divisions, controls } = useTournamentPageContext();
    const enabled = controls && divisions.length > 0;
    const { data, failed } = useManagedSchedule(tournamentId, scheduleId, enabled);

    if (!controls) {
        return <p className="text-sm text-ui-text-mute">Control Room is available to tournament staff.</p>;
    }
    if (data) {
        return (
            <ScheduleDraftForm
                key={scheduleId ?? 'new'}
                tournamentId={tournamentId}
                divisions={divisions}
                schedule={data.schedule}
                unassigned={data.unassigned}
            />
        );
    }
    if (failed) {
        return (
            <p className="text-sm text-state-failed">
                This schedule cannot be managed. Stop it first if it is running. <Link className="underline" to={tournamentPagePath(tournamentId, 'control-room')}>Back to Control Room</Link>
            </p>
        );
    }

    return <p className="text-sm text-ui-text-mute">{enabled ? 'Loading schedule…' : 'Create a division before scheduling its matches.'}</p>;
}
