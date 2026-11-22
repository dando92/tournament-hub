import { MigrationInterface, QueryRunner } from 'typeorm';

// A completed pool advanced by the order it had before this change: the sum of
// its matches' committed points, then entrant id. The backfill reproduces that
// order exactly, so the frozen result names the entrants that were advanced.
const BACKFILL_COMPLETED_POOLS = `
    WITH totals AS (
        SELECT      m."phaseGroupId"                                  AS "phaseGroupId",
                    me."entrantId"                                    AS "entrantId",
                    player."playerId"                                 AS "playerId",
                    SUM(COALESCE((entry.value->>'points')::numeric, 0)) AS "points"
        FROM        "match" m
        JOIN        "phase_group" pg ON pg."id" = m."phaseGroupId" AND pg."state" = 'completed'
        JOIN        "match_entrants_entrant" me ON me."matchId" = m."id"
        LEFT JOIN LATERAL (
            SELECT   pa."playerId"
            FROM     "entrant_participants_participant" ep
            JOIN     "participant" pa ON pa."id" = ep."participantId"
            WHERE    ep."entrantId" = me."entrantId"
            ORDER BY pa."id"
            LIMIT    1
        ) player ON TRUE
        LEFT JOIN   "match_result" mr ON mr."id" = m."matchResultId"
        LEFT JOIN LATERAL (
            SELECT  element AS value
            FROM    jsonb_array_elements(mr."playerPoints") element
            WHERE   (element->>'playerId')::int = player."playerId"
            LIMIT   1
        ) entry ON TRUE
        GROUP BY    m."phaseGroupId", me."entrantId", player."playerId"
    ),
    ranked AS (
        SELECT  t.*, row_number() OVER (PARTITION BY t."phaseGroupId" ORDER BY t."points" DESC, t."entrantId") AS "placement"
        FROM    totals t
    )
    UPDATE  "phase_group" pg
    SET     "result" = frozen."result"
    FROM (
        SELECT   r."phaseGroupId",
                 jsonb_agg(jsonb_build_object('playerId', r."playerId", 'points', r."points", 'placement', r."placement") ORDER BY r."placement") AS "result"
        FROM     ranked r
        WHERE    r."playerId" IS NOT NULL
        GROUP BY r."phaseGroupId"
    ) frozen
    WHERE   frozen."phaseGroupId" = pg."id"
`;

export class FrozenPoolResult1795392000002 implements MigrationInterface {
    name = 'FrozenPoolResult1795392000002';

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "phase_group" ADD "result" jsonb`);
        await queryRunner.query(BACKFILL_COMPLETED_POOLS);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "phase_group" DROP COLUMN "result"`);
    }
}
