import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AdvancementRuleDto, MatchResultEntryDto, PhaseGroupEntrantDto, PhaseGroupState, PoolStandingsDto, TiebreakDto } from '@tournament-hub/contracts';

import { placementStatus, resolvePlacements } from '@tournament/competition/placement/placement.resolver';
import { PhaseGroupAddress } from '@tournament/structure/phase-group/phase-group.aggregate';

type PhaseGroupEntrantRow = PhaseGroupEntrantDto;

const ENTRANTS_OF_PHASE_GROUP = `
    SELECT  member."seedNum"        AS "seedNum",
            member."slot"           AS "slot",
            member."status"         AS "status",
            json_build_object(
                'id', member."entrantId",
                'name', member."name",
                'type', member."type",
                'status', member."entrantStatus",
                'participants', COALESCE(participants."json", '[]'::json)
            )                       AS "entrant"
    FROM (
        SELECT  seat."seedNum"      AS "seedNum",
                seat."slot"         AS "slot",
                seat."status"       AS "status",
                e."id"              AS "entrantId",
                e."name"            AS "name",
                e."type"            AS "type",
                e."status"          AS "entrantStatus",
                e."seedNum"         AS "divisionSeedNum"
        FROM    "phase_group_entrant" seat
        JOIN    "entrant" e ON e."id" = seat."entrantId"
        WHERE   seat."phaseGroupId" = $1

        UNION ALL

        SELECT  DISTINCT
                NULL::int           AS "seedNum",
                NULL::int           AS "slot",
                'active'            AS "status",
                e."id"              AS "entrantId",
                e."name"            AS "name",
                e."type"            AS "type",
                e."status"          AS "entrantStatus",
                e."seedNum"         AS "divisionSeedNum"
        FROM    "match" m
        JOIN    "match_entrants_entrant" me ON me."matchId" = m."id"
        JOIN    "entrant" e ON e."id" = me."entrantId"
        WHERE   m."phaseGroupId" = $1
            AND NOT EXISTS (
                SELECT  1
                FROM    "phase_group_entrant" seat
                WHERE   seat."entrantId" = e."id" AND seat."phaseGroupId" = $1
            )
    ) member
    LEFT JOIN LATERAL (
        SELECT  json_agg(
                    json_build_object(
                        'id', pa."id",
                        'roles', to_json(pa."roles"),
                        'status', pa."status",
                        'player', json_build_object('id', pl."id", 'playerName', pl."playerName")
                    ) ORDER BY pa."id"
                ) AS "json"
        FROM    "entrant_participants_participant" ep
        JOIN    "participant" pa ON pa."id" = ep."participantId"
        JOIN    "player" pl ON pl."id" = pa."playerId"
        WHERE   ep."entrantId" = member."entrantId"
    ) participants ON TRUE
    ORDER BY member."seedNum" ASC NULLS LAST, member."divisionSeedNum" ASC NULLS LAST, LOWER(member."name"), member."entrantId"
`;

type PhaseGroupAddressRow = PhaseGroupAddress;

const ADDRESS_OF_PHASE_GROUP = `
    SELECT  ca."tournamentId" AS "tournamentId",
            ca."divisionId"   AS "divisionId",
            ca."phaseId"      AS "phaseId",
            ca."phaseGroupId" AS "phaseGroupId"
    FROM    "competition_address" ca
    WHERE   ca."phaseGroupId" = $1
    LIMIT   1
`;

const ADDRESS_OF_MATCH_POOL = `
    SELECT  ca."tournamentId" AS "tournamentId",
            ca."divisionId"   AS "divisionId",
            ca."phaseId"      AS "phaseId",
            ca."phaseGroupId" AS "phaseGroupId"
    FROM    "competition_address" ca
    WHERE   ca."matchId" = $1
`;

const PHASE_GROUP_EXISTS = `
    SELECT  1
    FROM    "phase_group" pg
    WHERE   pg."id" = $1
`;

const DEFAULT_PHASE_GROUP_OF_PHASE = `
    SELECT   pg."id" AS "id"
    FROM     "phase_group" pg
    WHERE    pg."phaseId" = $1
    ORDER BY pg."id" ASC
    LIMIT    1
`;

type PoolMemberRow = { entrantId: number; name: string; seedNum: number | null; playerId: number | null; playerName: string | null; songsPlayed: number };
type PoolMatchRow = { matchId: number; committed: boolean; playerPoints: MatchResultEntryDto[] | null; entrantIds: number[] };
type PoolStandingsRow = {
    id: number;
    name: string;
    state: PhaseGroupState;
    result: MatchResultEntryDto[] | null;
    members: PoolMemberRow[];
    matches: PoolMatchRow[];
    tiebreaks: TiebreakDto[];
    rules: AdvancementRuleDto[];
};

const STANDINGS_OF_POOL = `
    SELECT  pg."id"     AS "id",
            pg."name"   AS "name",
            pg."state"  AS "state",
            pg."result" AS "result",
            COALESCE(members."json", '[]'::json)   AS "members",
            COALESCE(matches."json", '[]'::json)   AS "matches",
            COALESCE(tiebreaks."json", '[]'::json) AS "tiebreaks",
            COALESCE(rules."json", '[]'::json)     AS "rules"
    FROM    "phase_group" pg
    LEFT JOIN LATERAL (
        SELECT  json_agg(json_build_object(
                    'entrantId', e."id",
                    'name', e."name",
                    'seedNum', e."seedNum",
                    'playerId', player."id",
                    'playerName', player."playerName",
                    'songsPlayed', (
                        SELECT  COUNT(*)::int
                        FROM    "standing" st
                        JOIN    "round" r ON r."id" = st."roundId" AND r."counted" AND r."songId" IS NOT NULL
                        JOIN    "match" m ON m."id" = r."matchId" AND m."phaseGroupId" = pg."id"
                        WHERE   st."playerId" = player."id"
                    )
                ) ORDER BY e."seedNum" NULLS LAST, e."id") AS "json"
        FROM    "entrant" e
        LEFT JOIN LATERAL (
            SELECT   pl."id", pl."playerName"
            FROM     "entrant_participants_participant" ep
            JOIN     "participant" pa ON pa."id" = ep."participantId"
            JOIN     "player" pl ON pl."id" = pa."playerId"
            WHERE    ep."entrantId" = e."id"
            ORDER BY pa."id"
            LIMIT    1
        ) player ON TRUE
        WHERE   e."id" IN (
                    SELECT me."entrantId" FROM "match_entrants_entrant" me JOIN "match" m ON m."id" = me."matchId" WHERE m."phaseGroupId" = pg."id"
                    UNION
                    SELECT seat."entrantId" FROM "phase_group_entrant" seat WHERE seat."phaseGroupId" = pg."id"
                )
    ) members ON TRUE
    LEFT JOIN LATERAL (
        SELECT  json_agg(json_build_object(
                    'matchId', m."id",
                    'committed', m."matchResultId" IS NOT NULL,
                    'playerPoints', mr."playerPoints",
                    'entrantIds', (SELECT COALESCE(json_agg(me."entrantId"), '[]'::json) FROM "match_entrants_entrant" me WHERE me."matchId" = m."id")
                ) ORDER BY m."id") AS "json"
        FROM        "match" m
        LEFT JOIN   "match_result" mr ON mr."id" = m."matchResultId"
        WHERE       m."phaseGroupId" = pg."id"
    ) matches ON TRUE
    LEFT JOIN LATERAL (
        SELECT  json_agg(json_build_object(
                    'id', t."id",
                    'sequence', t."sequence",
                    'invalidated', t."invalidated",
                    'kind', t."kind",
                    'algorithm', t."algorithm",
                    'song', NULL,
                    'standings', (
                        SELECT  COALESCE(json_agg(json_build_object(
                                    'id', ts."id",
                                    'player', json_build_object('id', tp."id", 'playerName', tp."playerName"),
                                    'score', NULL,
                                    'value', ts."value"
                                ) ORDER BY ts."id"), '[]'::json)
                        FROM    "tiebreak_standing" ts
                        JOIN    "player" tp ON tp."id" = ts."playerId"
                        WHERE   ts."tiebreakId" = t."id"
                    )
                ) ORDER BY t."sequence", t."id") AS "json"
        FROM    "tiebreak" t
        WHERE   t."phaseGroupId" = pg."id"
    ) tiebreaks ON TRUE
    LEFT JOIN LATERAL (
        SELECT  json_agg(json_build_object(
                    'id', ar."id",
                    'sourceKind', ar."sourceKind",
                    'sourceId', ar."sourceId",
                    'sourceName', pg."name",
                    'sourcePlacement', ar."sourcePlacement",
                    'targetKind', ar."targetKind",
                    'targetId', ar."targetId",
                    'targetName', COALESCE(tm."name", tpg."name"),
                    'targetSlot', ar."targetSlot"
                ) ORDER BY ar."sourcePlacement", ar."id") AS "json"
        FROM      "advancement_rule" ar
        LEFT JOIN "match" tm ON ar."targetKind" = 'match' AND tm."id" = ar."targetId"
        LEFT JOIN "phase_group" tpg ON ar."targetKind" = 'phase_group' AND tpg."id" = ar."targetId"
        WHERE     ar."sourceKind" = 'phase_group' AND ar."sourceId" = pg."id"
    ) rules ON TRUE
    WHERE   pg."id" = $1
`;

// Mirrors PhaseGroupAggregate.resultState over the projected rows; both must
// agree. Before every match is committed the order is provisional and no tie
// is asked about.
function poolStandings(row: PoolStandingsRow): PoolStandingsDto {
    const tiebreaks = row.tiebreaks.map((tiebreak) => ({
        ...tiebreak,
        standings: tiebreak.standings.map((standing) => ({ ...standing, value: standing.value === null ? null : Number(standing.value) })),
    }));
    const decided = row.matches.length > 0 && row.matches.every((match) => match.committed);
    const playerOfEntrant = new Map(row.members.map((member) => [member.entrantId, member.playerId]));
    const totals = new Map(row.members.filter((member) => member.playerId !== null).map((member) => [member.playerId, 0]));
    for (const match of row.matches) {
        const points = new Map((match.playerPoints ?? []).map((entry) => [entry.playerId, entry.points]));
        for (const entrantId of match.entrantIds) {
            const playerId = playerOfEntrant.get(entrantId);
            if (playerId) {
                totals.set(playerId, (totals.get(playerId) ?? 0) + (points.get(playerId) ?? 0));
            }
        }
    }

    const seeds = new Map(row.members.map((member) => [member.playerId, member.seedNum]));
    const attempts = tiebreaks.map((tiebreak) => ({
        id: tiebreak.id,
        sequence: tiebreak.sequence,
        invalidated: tiebreak.invalidated,
        complete: tiebreak.standings.length >= 2 && (tiebreak.kind === 'automatic' || tiebreak.standings.some((standing) => (standing.value ?? 0) > 0)),
        entries: tiebreak.standings.map((standing) => ({ playerId: standing.player.id, value: standing.value, isFailed: null })),
    }));
    const live = resolvePlacements([...totals].map(([playerId, points]) => ({ playerId, points, seed: seeds.get(playerId) ?? null })), attempts, decided ? row.rules : []);
    const entries = row.result ?? live.entries;
    const placementOf = new Map(entries.map((entry, index) => [entry.playerId, { placement: entry.placement, index }]));
    const status = row.result ? 'completed' : decided ? placementStatus(live) : 'incomplete';

    return {
        phaseGroupId: row.id,
        name: row.name,
        state: row.state,
        status,
        rows: row.members
            .map((member) => ({
                placement: placementOf.get(member.playerId)?.placement ?? null,
                entrantId: member.entrantId,
                name: member.name,
                player: member.playerId === null ? null : { id: member.playerId, playerName: member.playerName ?? member.name },
                seedNum: member.seedNum,
                songsPlayed: member.songsPlayed,
                points: entries.find((entry) => entry.playerId === member.playerId)?.points ?? 0,
            }))
            .sort((left, right) => (placementOf.get(left.player?.id)?.index ?? Infinity) - (placementOf.get(right.player?.id)?.index ?? Infinity)),
        ambiguousTies: status === 'tiebreak_required' ? live.ambiguousTies : [],
        tiebreaks,
        advancementRules: row.rules,
    };
}

@Injectable()
export class PhaseGroupQueries {
    constructor(
        @InjectDataSource()
        private readonly dataSource: DataSource,
    ) {}

    async entrants(phaseGroupId: number): Promise<PhaseGroupEntrantDto[]> {
        const rows: PhaseGroupEntrantRow[] = await this.dataSource.query(ENTRANTS_OF_PHASE_GROUP, [phaseGroupId]);

        return rows;
    }

    async standings(phaseGroupId: number): Promise<PoolStandingsDto | null> {
        const [row]: PoolStandingsRow[] = await this.dataSource.query(STANDINGS_OF_POOL, [phaseGroupId]);

        return row ? poolStandings(row) : null;
    }

    async address(phaseGroupId: number): Promise<PhaseGroupAddress | null> {
        const rows: PhaseGroupAddressRow[] = await this.dataSource.query(ADDRESS_OF_PHASE_GROUP, [phaseGroupId]);

        return rows[0] ?? null;
    }

    async addressOfMatchPool(matchId: number): Promise<PhaseGroupAddress | null> {
        const rows: PhaseGroupAddressRow[] = await this.dataSource.query(ADDRESS_OF_MATCH_POOL, [matchId]);

        return rows[0] ?? null;
    }

    async exists(phaseGroupId: number): Promise<boolean> {
        const rows: unknown[] = await this.dataSource.query(PHASE_GROUP_EXISTS, [phaseGroupId]);

        return rows.length > 0;
    }

    async defaultForPhase(phaseId: number): Promise<number | null> {
        const rows: Array<{ id: number }> = await this.dataSource.query(DEFAULT_PHASE_GROUP_OF_PHASE, [phaseId]);

        return rows[0]?.id ?? null;
    }
}
