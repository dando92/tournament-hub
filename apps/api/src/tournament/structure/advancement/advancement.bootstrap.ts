import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import { PhaseGroupStore } from '@tournament/structure/phase-group/phase-group.store';
import { AdvancementRunner } from './advancement.runner';

// Any fixed number only this reconciliation uses.
const RECONCILIATION_LOCK = 1795392000;
const TRY_LOCK = 'SELECT pg_try_advisory_xact_lock($1) AS "acquired"';

// Long enough for a commit another replica has in progress to finish advancing.
const SETTLE_MS = 2000;

// Every match is committed and nothing was frozen: the pool is tied, or was
// left half way. `started` says a target was played or frozen since, where
// placing entrants again would undo what happened there.
const UNRESOLVED_POOLS = `
    SELECT  pg."id" AS "id",
            EXISTS (
                SELECT  1
                FROM    "advancement_rule" r
                WHERE   r."sourceKind" = 'phase_group' AND r."sourceId" = pg."id"
                AND (
                    r."targetKind" = 'match' AND EXISTS (
                        SELECT    1
                        FROM      "match" target
                        LEFT JOIN "round" rd ON rd."matchId" = target."id"
                        LEFT JOIN "standing" s ON s."roundId" = rd."id"
                        WHERE     target."id" = r."targetId" AND (target."matchResultId" IS NOT NULL OR s."id" IS NOT NULL)
                    )
                    OR r."targetKind" = 'phase_group' AND EXISTS (
                        SELECT  1
                        FROM    "phase_group" target
                        WHERE   target."id" = r."targetId" AND target."result" IS NOT NULL
                    )
                )
            ) AS "started"
    FROM    "phase_group" pg
    JOIN    "phase" p ON p."id" = pg."phaseId"
    JOIN    "division" d ON d."id" = p."divisionId"
    JOIN    "tournament" t ON t."id" = d."tournamentId"
    WHERE   pg."result" IS NULL AND pg."state" <> 'completed' AND t."status" = 'open'
    AND     EXISTS (SELECT 1 FROM "match" m WHERE m."phaseGroupId" = pg."id")
    AND     NOT EXISTS (SELECT 1 FROM "match" m WHERE m."phaseGroupId" = pg."id" AND m."matchResultId" IS NULL)
    ORDER BY pg."id"
`;

type UnresolvedPoolRow = { id: number; started: boolean };

// Finishes the pools a crash left between a commit and the end of its advancement.
@Injectable()
export class AdvancementBootstrap implements OnApplicationBootstrap {
    private readonly logger = new Logger(AdvancementBootstrap.name);

    constructor(
        private readonly dataSource: DataSource,
        private readonly phaseGroups: PhaseGroupStore,
        private readonly runner: AdvancementRunner,
    ) {}

    async onApplicationBootstrap(): Promise<void> {
        try {
            await this.dataSource.transaction((manager) => this.reconcile(manager));
        } catch (error) {
            this.logger.error(`Pool reconciliation failed: ${messageOf(error)}`);
        }
    }

    // The lock keeps replicas starting together off the same pools, and goes with the transaction.
    private async reconcile(manager: EntityManager): Promise<void> {
        const [{ acquired }]: Array<{ acquired: boolean }> = await manager.query(TRY_LOCK, [RECONCILIATION_LOCK]);
        if (!acquired || (await this.unfinished(manager)).length === 0) {
            return;
        }

        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
        for (const { id, started } of await this.unfinished(manager)) {
            if (started) {
                this.logger.warn(`Pool ${id} was left half advanced, but what it feeds has already started: reopen and commit one of its matches`);
                continue;
            }
            await this.finish(id);
        }
    }

    private async unfinished(manager: EntityManager): Promise<UnresolvedPoolRow[]> {
        const rows: UnresolvedPoolRow[] = await manager.query(UNRESOLVED_POOLS);
        const found: UnresolvedPoolRow[] = [];
        for (const row of rows) {
            const pool = await this.phaseGroups.load(row.id);
            const heldByTie = pool?.state === 'tiebreak_required' && pool.resultState.status === 'tiebreak_required';
            if (pool && !heldByTie) {
                found.push(row);
            }
        }

        return found;
    }

    private async finish(id: number): Promise<void> {
        try {
            await this.runner.resolvePool(id);
            this.logger.log(`Finished resolving pool ${id}`);
        } catch (error) {
            this.logger.error(`Pool ${id} could not be resolved: ${messageOf(error)}`);
        }
    }
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
