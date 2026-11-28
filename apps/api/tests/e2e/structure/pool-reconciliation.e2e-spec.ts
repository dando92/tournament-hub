import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { LIVE_EVENT_PUBLISHER } from '@tournament-hub/live-messaging';
import { DataSource } from 'typeorm';

import { AppModule } from '../../../src/app.module';
import { MatchStore } from '../../../src/tournament/competition/match/match.store';
import { AdvancementBootstrap } from '../../../src/tournament/structure/advancement/advancement.bootstrap';
import { AdvancementRunner } from '../../../src/tournament/structure/advancement/advancement.runner';
import { PhaseGroupStore } from '../../../src/tournament/structure/phase-group/phase-group.store';
import { asAdmin } from '../../support/authenticated-request';
import { dropTestDatabase, getTestDatabaseName, resetMigratedTestDatabase } from '../../support/postgres-test-database';

const database = getTestDatabaseName('pool_reconciliation');

process.env.DATABASE_NAME = database;

type Route = { pool: number; match: number; targetMatch: number; targetPool: number };
type Crash = { store: 'match' | 'pool'; call: number };

// The writes of one commit, in order: the match, its two target seats, the target pool, the pool itself.
const CRASHES: Array<[string, Crash]> = [
    ['before any target was written', { store: 'match', call: 2 }],
    ['between two seats of the same target match', { store: 'match', call: 3 }],
    ['before the target pool was written', { store: 'pool', call: 1 }],
    ['before the pool itself was frozen', { store: 'pool', call: 2 }],
];

describe('Pool reconciliation (e2e)', () => {
    let app: INestApplication;
    let dataSource: DataSource;
    let tournamentId: number;
    let divisionId: number;
    let entrants: Array<{ id: number; playerId: number }>;

    const http = () => asAdmin(app);
    const create = async (path: string, body: object): Promise<number> => (await http().post(path).send(body).expect(201)).body.id;
    const resolvePool = (pool: number) => app.get(AdvancementRunner, { strict: false }).resolvePool(pool);

    beforeAll(async () => {
        const migrations = await resetMigratedTestDatabase(database);
        await migrations.destroy();
        const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
            .overrideProvider(LIVE_EVENT_PUBLISHER)
            .useValue({ publish: () => Promise.resolve() })
            .compile();
        app = moduleFixture.createNestApplication();
        await app.init();
        dataSource = app.get(DataSource);

        [{ id: tournamentId }] = await dataSource.query(`INSERT INTO "tournament" ("name") VALUES ('Reconciled') RETURNING "id"`);
        divisionId = await create('/divisions', { name: 'Open', tournamentId });
        for (const name of ['Ada', 'Bea', 'Cy']) {
            const [player] = await dataSource.query(`INSERT INTO "player" ("playerName") VALUES ($1) RETURNING "id"`, [name]);
            await dataSource.query(`INSERT INTO "participant" ("tournamentId", "playerId", "roles") VALUES ($1, $2, $3)`, [tournamentId, player.id, ['competitor']]);
        }
        const participants: Array<{ id: number }> = await dataSource.query(`SELECT "id" FROM "participant" ORDER BY "id"`);
        await http().post(`/divisions/${divisionId}/participants`).send({ participantIds: participants.map(({ id }) => id) }).expect(201);
        const roster = (await http().get(`/divisions/${divisionId}/entrants`).expect(200)).body;
        entrants = roster.map((entrant: { id: number; participants: Array<{ player: { id: number } }> }) => ({ id: entrant.id, playerId: entrant.participants[0].player.id }));
        await http().patch(`/divisions/${divisionId}/entrants/seeding`).send({ entrantIds: entrants.map(({ id }) => id) }).expect(204);
    });

    afterEach(() => jest.restoreAllMocks());

    afterAll(async () => {
        await app.close();
        await dropTestDatabase(database);
    });

    async function scoreByHand(match: number, points: number[]): Promise<void> {
        await http().post(`/matches/${match}/rounds`).send({}).expect(204);
        const roundId = (await http().get(`/matches/${match}`).expect(200)).body.rounds[0].id;
        for (const [index, value] of points.entries()) {
            await http().put(`/rounds/${roundId}/points/${entrants[index].playerId}`).send({ points: value }).expect(204);
        }
    }

    async function route(points = [3, 2, 1]): Promise<Route> {
        const phase = await create('/phases', { name: 'Pools', divisionId });
        const pool = await create(`/phases/${phase}/phase-groups`, { name: 'Source' });
        const targetPool = await create(`/phases/${phase}/phase-groups`, { name: 'Target' });
        const entrantIds = entrants.map(({ id }) => id);
        const match = await create('/matches', { name: 'Source', phaseGroupId: pool, scoringSystem: 'PlacementPointsWithFailZero', entrantIds });
        await scoreByHand(match, points);
        const targetMatch = await create('/matches', { name: 'Target', phaseGroupId: targetPool, scoringSystem: 'PlacementPointsWithFailZero' });
        const rules = [
            { sourcePlacement: 1, targetKind: 'match', targetId: targetMatch, targetSlot: 1 },
            { sourcePlacement: 2, targetKind: 'match', targetId: targetMatch, targetSlot: 2 },
            { sourcePlacement: 3, targetKind: 'phase_group', targetId: targetPool, targetSlot: 1 },
        ];
        await http().put(`/advancement-rules/sources/phase_group/${pool}`).send({ rules }).expect(204);

        return { pool, match, targetMatch, targetPool };
    }

    async function commit({ match }: Route, crash?: Crash): Promise<void> {
        if (!crash) {
            await http().put(`/matches/${match}/result`).send({}).expect(200);
            return;
        }

        const store = app.get<MatchStore | PhaseGroupStore>(crash.store === 'match' ? MatchStore : PhaseGroupStore, { strict: false });
        const save = store.save.bind(store) as (target: unknown) => Promise<never>;
        let calls = 0;
        jest.spyOn(store as MatchStore, 'save').mockImplementation(async (target) => {
            calls += 1;
            if (calls >= crash.call) {
                throw new Error('crashed');
            }

            return save(target);
        });
        await http().put(`/matches/${match}/result`).send({}).expect(500);
        jest.restoreAllMocks();
    }

    async function state({ pool, targetMatch, targetPool }: Route) {
        const [source] = await dataSource.query(`SELECT "state", "result" FROM "phase_group" WHERE "id" = $1`, [pool]);
        const seats = await dataSource.query(
            `SELECT "entrantId", "slot", "seedNum", "status" FROM "phase_group_entrant" WHERE "phaseGroupId" = $1 ORDER BY "slot", "id"`,
            [targetPool],
        );
        const seated = (await http().get(`/matches/${targetMatch}`).expect(200)).body.entrants.map((entrant: { id: number }) => entrant.id);

        return { source, seats, seated };
    }

    it.each(CRASHES)('finishes an advancement that stopped %s exactly as an unbroken one', async (_, crash) => {
        const unbroken = await route();
        await commit(unbroken);
        const expected = await state(unbroken);
        const broken = await route();

        await commit(broken, crash);
        expect((await state(broken)).source.result).toBeNull();
        await resolvePool(broken.pool);

        expect(expected.source.state).toBe('completed');
        expect(expected.seated).toHaveLength(2);
        expect(expected.seats.length).toBeGreaterThan(0);
        expect(await state(broken)).toEqual(expected);
    });

    it('writes the same thing again when every target had already been written', async () => {
        const path = await route();
        await commit(path);
        const expected = await state(path);

        await dataSource.query(`UPDATE "phase_group" SET "result" = NULL, "state" = 'active' WHERE "id" = $1`, [path.pool]);
        await resolvePool(path.pool);

        expect(await state(path)).toEqual(expected);
    });

    const start = () => app.get(AdvancementBootstrap, { strict: false }).onApplicationBootstrap();

    it('finishes a half advanced pool at startup, once, with two replicas starting together', async () => {
        const unbroken = await route();
        await commit(unbroken);
        const broken = await route();
        await commit(broken, { store: 'pool', call: 2 });

        await Promise.all([start(), start()]);
        await start();

        expect(await state(broken)).toEqual(await state(unbroken));
    });

    // Two matches that cancel out tie the last two places, which lead to different targets.
    async function tiedPool(): Promise<Route> {
        const path = await route([3, 2, 1]);
        const match = await create('/matches', { name: 'Return', phaseGroupId: path.pool, scoringSystem: 'PlacementPointsWithFailZero', entrantIds: entrants.map(({ id }) => id) });
        await scoreByHand(match, [3, 1, 2]);
        await commit(path);
        await commit({ ...path, match });

        return path;
    }

    it('finishes a pool whose tiebreak was saved but never resolved', async () => {
        const path = await tiedPool();
        jest.spyOn(app.get(AdvancementRunner, { strict: false }), 'resolvePool').mockRejectedValueOnce(new Error('crashed'));
        await http().post(`/phase-groups/${path.pool}/tiebreaks`).send({ playerIds: entrants.slice(1).map(({ playerId }) => playerId), algorithm: 'DivisionSeed' }).expect(500);
        jest.restoreAllMocks();
        expect((await state(path)).source.result).toBeNull();

        await start();

        const after = await state(path);
        expect(after.source.state).toBe('completed');
        expect(after.seated).toHaveLength(2);
    });

    it('leaves alone a pool still held by a tie, without waiting for it', async () => {
        const path = await tiedPool();
        const before = await state(path);
        expect(before.source.state).toBe('tiebreak_required');
        const resolve = jest.spyOn(app.get(AdvancementRunner, { strict: false }), 'resolvePool');

        await start();

        expect(resolve).not.toHaveBeenCalled();
        expect(await state(path)).toEqual(before);
    });

    it('leaves alone a pool of a closed tournament and one whose target has started', async () => {
        const broken = await route();
        await commit(broken, { store: 'pool', call: 2 });
        const before = await state(broken);

        await dataSource.query(`UPDATE "tournament" SET "status" = 'closed'`);
        await start();
        await dataSource.query(`UPDATE "tournament" SET "status" = 'open'`);
        expect(await state(broken)).toEqual(before);

        await scoreByHand(broken.targetMatch, [2, 1]);
        await start();
        expect(await state(broken)).toEqual(before);
    });

    it('leaves alone a pool with a match still to commit', async () => {
        const path = await route();
        const before = await state(path);

        await start();

        expect(await state(path)).toEqual(before);
    });
});
