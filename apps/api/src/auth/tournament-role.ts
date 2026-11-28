import { DataSource } from 'typeorm';

export type AuthenticatedUser = { id: string; isAdmin?: boolean };

// Whether an account runs a tournament, as its own participant or through the
// player it is linked to.
const RUNS_TOURNAMENT = `
    SELECT      1
    FROM        "participant" pa
    LEFT JOIN   "account" linked ON linked."playerId" = pa."playerId"
    WHERE       pa."tournamentId" = $1
        AND     (pa."accountId" = $2 OR linked."id" = $2)
        AND     pa."roles" && ARRAY['owner', 'staff']
    LIMIT       1
`;

export async function canEditTournament(dataSource: DataSource, user: AuthenticatedUser | undefined, tournamentId: number): Promise<boolean> {
    if (!user) {
        return false;
    }
    if (user.isAdmin) {
        return true;
    }
    const rows: unknown[] = await dataSource.query(RUNS_TOURNAMENT, [tournamentId, user.id]);

    return rows.length > 0;
}
