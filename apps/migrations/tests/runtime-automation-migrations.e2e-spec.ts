import { DataSource } from 'typeorm';
import { createMigrationDataSource } from '../src/migration-data-source';

const host = process.env.DATABASE_HOST ?? '127.0.0.1';
const port = Number(process.env.DATABASE_PORT ?? 5432);
const username = process.env.DATABASE_USER ?? 'tournament_hub';
const password = process.env.DATABASE_PASSWORD ?? 'tournament_hub';
const ssl = process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false;
const database = 'tournament_hub_runtime_automation_test';

async function recreate(drop: boolean): Promise<void> {
  const admin = new DataSource({ type: 'postgres', host, port, username, password, database: 'postgres', ssl });
  await admin.initialize();
  try {
    await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()', [database]);
    await admin.query(`DROP DATABASE IF EXISTS "${database}"`);
    if (!drop) await admin.query(`CREATE DATABASE "${database}"`);
  } finally {
    await admin.destroy();
  }
}

// Seeds rows the way the release before these migrations stored them: two
// entrants tied on points in a completed pool, and a hand-scored match tiebreak.
async function seedPreviousRelease(dataSource: DataSource): Promise<void> {
  await dataSource.query(`INSERT INTO "tournament" ("id", "name") VALUES (1, 'Before')`);
  await dataSource.query(`INSERT INTO "division" ("id", "name", "tournamentId") VALUES (1, 'Division', 1)`);
  await dataSource.query(`INSERT INTO "phase" ("id", "name", "divisionId") VALUES (1, 'Pools', 1)`);
  await dataSource.query(`INSERT INTO "phase_group" ("id", "name", "state", "phaseId") VALUES (1, 'Pool A', 'completed', 1), (2, 'Pool B', 'active', 1)`);
  for (const id of [1, 2, 3]) {
    await dataSource.query(`INSERT INTO "player" ("id", "playerName") VALUES ($1, $2)`, [id, `Player ${id}`]);
    await dataSource.query(`INSERT INTO "participant" ("id", "tournamentId", "playerId") VALUES ($1, 1, $1)`, [id]);
    await dataSource.query(`INSERT INTO "entrant" ("id", "name", "divisionId") VALUES ($1, $2, 1)`, [10 + id, `Player ${id}`]);
    await dataSource.query(`INSERT INTO "entrant_participants_participant" ("entrantId", "participantId") VALUES ($1, $2)`, [10 + id, id]);
  }
  await dataSource.query(`INSERT INTO "match_result" ("id", "playerPoints") VALUES
    (1, '[{"playerId":3,"points":3,"placement":1},{"playerId":1,"points":1,"placement":2},{"playerId":2,"points":0,"placement":3}]'),
    (2, '[{"playerId":2,"points":4,"placement":1},{"playerId":1,"points":2,"placement":2},{"playerId":3,"points":0,"placement":3}]')`);
  await dataSource.query(`INSERT INTO "match" ("id", "name", "scoringSystem", "state", "phaseGroupId", "matchResultId") VALUES
    (1, 'A1', 'PlacementPointsWithFailZero', 'completed', 1, 1),
    (2, 'A2', 'PlacementPointsWithFailZero', 'completed', 1, 2),
    (3, 'B1', 'PlacementPointsWithFailZero', 'open', 2, NULL)`);
  await dataSource.query(`INSERT INTO "match_entrants_entrant" ("matchId", "entrantId") VALUES (1, 11), (1, 12), (1, 13), (2, 11), (2, 12), (2, 13)`);
  await dataSource.query(`INSERT INTO "match_tiebreak" ("id", "sequence", "matchId") VALUES (1, 1, 3)`);
  await dataSource.query(`INSERT INTO "match_tiebreak_standing" ("tiebreakId", "playerId", "manualPoints") VALUES (1, 1, 2), (1, 2, 0)`);
}

describe('runtime automation migrations', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    await recreate(false);
    dataSource = createMigrationDataSource(database);
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'all' });
    for (let undone = 0; undone < 3; undone += 1) {
      await dataSource.undoLastMigration({ transaction: 'all' });
    }
    await seedPreviousRelease(dataSource);
    await dataSource.runMigrations({ transaction: 'all' });
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    await recreate(true);
  });

  it('freezes a completed pool in the order it advanced by: points, then entrant id', async () => {
    const pools = await dataSource.query<Array<{ id: number; result: unknown }>>(`SELECT "id", "result" FROM "phase_group" ORDER BY "id"`);

    expect(pools).toEqual([
      {
        id: 1,
        result: [
          { playerId: 2, points: 4, placement: 1 },
          { playerId: 1, points: 3, placement: 2 },
          { playerId: 3, points: 3, placement: 3 },
        ],
      },
      { id: 2, result: null },
    ]);
  });

  it('keeps every tiebreak, typed by what it already held, and every round counted', async () => {
    const [tiebreak] = await dataSource.query(`SELECT "kind", "algorithm", "matchId", "phaseGroupId" FROM "tiebreak"`);
    const values = await dataSource.query(`SELECT "playerId", "value"::float AS "value" FROM "tiebreak_standing" ORDER BY "playerId"`);

    expect(tiebreak).toEqual({ kind: 'manual', algorithm: null, matchId: 3, phaseGroupId: null });
    expect(values).toEqual([{ playerId: 1, value: 2 }, { playerId: 2, value: 0 }]);
    await expect(dataSource.query(`INSERT INTO "round" ("matchId") VALUES (1) RETURNING "counted"`)).resolves.toEqual([{ counted: true }]);
  });

  it('refuses a tiebreak with two owners or none', async () => {
    await expect(dataSource.query(`INSERT INTO "tiebreak" ("sequence", "kind", "matchId", "phaseGroupId") VALUES (9, 'manual', 1, 1)`)).rejects.toThrow(/CHK_tiebreak_owner/);
    await expect(dataSource.query(`INSERT INTO "tiebreak" ("sequence", "kind") VALUES (9, 'manual')`)).rejects.toThrow(/CHK_tiebreak_owner/);
  });
});
