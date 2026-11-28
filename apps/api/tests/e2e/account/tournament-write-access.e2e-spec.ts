import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { LIVE_EVENT_PUBLISHER } from '@tournament-hub/live-messaging';
import * as request from 'supertest';
import { DataSource } from 'typeorm';

import { AppModule } from '../../../src/app.module';
import { asAdmin, tokenFor } from '../../support/authenticated-request';
import { dropTestDatabase, getTestDatabaseName, resetMigratedTestDatabase } from '../../support/postgres-test-database';

const database = getTestDatabaseName('write_access');

process.env.DATABASE_NAME = database;

type Method = 'post' | 'put' | 'patch' | 'delete';
type Route = { method: Method; path: string };

// Writes that are open on purpose: signing in, signing up and a draw, which stores nothing.
const OPEN_ROUTES = ['post /auth/login', 'post /user', 'post /songs/roll'];

describe('Tournament write access (e2e)', () => {
    let app: INestApplication;
    let dataSource: DataSource;
    let tournamentId: number;
    let otherId: number;
    let divisionId: number;
    let otherDivisionId: number;
    let matchId: number;
    let otherPoolId: number;
    let scheduleId: number;
    let songId: number;
    let playerId: number;
    const tokens: Record<string, string> = {};

    const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
    const http = () => request(app.getHttpServer());

    async function insert(table: string, values: Record<string, unknown>): Promise<number> {
        const columns = Object.keys(values).map((column) => `"${column}"`).join(', ');
        const slots = Object.keys(values).map((_, index) => `$${index + 1}`).join(', ');
        const rows = await dataSource.query(`INSERT INTO "${table}" (${columns}) VALUES (${slots}) RETURNING "id"`, Object.values(values));

        return rows[0].id;
    }

    async function account(name: string): Promise<{ id: string; playerId: number }> {
        await http().post('/user').send({ username: name, email: `${name}@example.test`, password: 'AccessPassword!', playerName: name }).expect(201);
        const [row] = await dataSource.query('SELECT "id", "playerId" FROM "account" WHERE "username" = $1', [name]);
        tokens[name] = tokenFor(app, { id: row.id });

        return row;
    }

    beforeAll(async () => {
        const migrations = await resetMigratedTestDatabase(database);
        await migrations.destroy();

        const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
            .overrideProvider(LIVE_EVENT_PUBLISHER)
            .useValue({ publish: () => Promise.resolve() })
            .compile();
        app = moduleFixture.createNestApplication();
        await app.init();
        dataSource = moduleFixture.get(DataSource);

        const [owner, staff, linked, competitor, stranger] = [await account('owner'), await account('staff'), await account('linked'), await account('competitor'), await account('stranger')];
        tokens.admin = tokenFor(app, { isAdmin: true });

        tournamentId = await insert('tournament', { name: 'Mine' });
        otherId = await insert('tournament', { name: 'Theirs' });
        playerId = owner.playerId;
        await insert('participant', { tournamentId, playerId: owner.playerId, accountId: owner.id, roles: ['owner'] });
        await insert('participant', { tournamentId, playerId: staff.playerId, accountId: staff.id, roles: ['competitor', 'staff'] });
        await insert('participant', { tournamentId, playerId: linked.playerId, accountId: null, roles: ['staff'] });
        await insert('participant', { tournamentId, playerId: competitor.playerId, accountId: competitor.id, roles: ['competitor'] });
        await insert('participant', { tournamentId: otherId, playerId: stranger.playerId, accountId: stranger.id, roles: ['owner'] });

        const build = async (name: string, id: number) => {
            const division = (await asAdmin(app).post('/divisions').send({ name, tournamentId: id }).expect(201)).body.id;
            const phase = (await asAdmin(app).post('/phases').send({ name: 'Phase', divisionId: division }).expect(201)).body.id;
            const pool = (await asAdmin(app).post(`/phases/${phase}/phase-groups`).send({ name: 'Extra' }).expect(201)).body.id;
            const match = (await asAdmin(app).post('/matches').send({ name: 'Match', phaseGroupId: pool, scoringSystem: 'PlacementPointsWithFailZero' }).expect(201)).body.id;
            return { division, pool, match };
        };
        const mine = await build('Open', tournamentId);
        const theirs = await build('Open', otherId);
        divisionId = mine.division;
        matchId = mine.match;
        otherDivisionId = theirs.division;
        otherPoolId = theirs.pool;
        songId = await insert('song', { title: 'Song', group: 'Pack', difficulty: 9, tournamentId });
        scheduleId = (await asAdmin(app).post(`/tournaments/${tournamentId}/schedules`)
            .send({ name: 'Stage', willStartAt: '2026-11-28T10:00:00.000Z', defaultExpectedDurationMinutes: 20, matchIds: [] }).expect(201)).body.id;
    });

    afterAll(async () => {
        await app.close();
        await dropTestDatabase(database);
    });

    function writeRoutes(): Route[] {
        const layers: Array<{ route?: { path: string; methods: Record<string, boolean> } }> = app.getHttpAdapter().getInstance().router.stack;

        return layers.flatMap(({ route }) =>
            (['post', 'put', 'patch', 'delete'] as Method[]).filter((method) => route?.methods[method]).map((method) => ({ method, path: route!.path })),
        );
    }

    it('refuses every write nobody signed in for', async () => {
        const guarded = writeRoutes().filter(({ method, path }) => !OPEN_ROUTES.includes(`${method} ${path}`));
        const answers = await guarded.reduce<Promise<string[]>>(async (previous, { method, path }) => {
            const found = await previous;
            const response = await http()[method](path.replace(/:\w+/g, '1')).send({ tournamentId, divisionId, phaseGroupId: otherPoolId });
            return response.status === 401 ? found : [...found, `${method} ${path} answered ${response.status}`];
        }, Promise.resolve([]));

        expect(guarded.length).toBeGreaterThan(60);
        expect(answers).toEqual([]);
    });

    it('lets the administrator, the owner and the staff write', async () => {
        for (const who of ['admin', 'owner', 'staff', 'linked']) {
            await http().patch(`/divisions/${divisionId}`).set(as(who)).send({ name: `By ${who}` }).expect(204);
        }
    });

    it('refuses a competitor, a stranger and an invalid token', async () => {
        for (const who of ['competitor', 'stranger']) {
            await http().patch(`/divisions/${divisionId}`).set(as(who)).send({ name: 'No' }).expect(403);
            await http().delete(`/schedules/${scheduleId}`).set(as(who)).expect(403);
            await http().delete(`/matches/${matchId}`).set(as(who)).expect(403);
            await http().delete(`/songs/${songId}`).set(as(who)).expect(403);
            await http().post(`/schedules/${scheduleId}/archive`).set(as(who)).expect(403);
            await http().put(`/advancement-rules/sources/match/${matchId}`).set(as(who)).send({ rules: [] }).expect(403);
            await http().post('/divisions').set(as(who)).send({ name: 'No', tournamentId }).expect(403);
            await http().post(`/players/${playerId}/divisions/${divisionId}`).set(as(who)).expect(403);
        }
        await http().patch(`/divisions/${divisionId}`).set('Authorization', 'Bearer forged').send({ name: 'No' }).expect(401);
    });

    it('refuses moving something into a tournament one does not run', async () => {
        await http().patch(`/divisions/${divisionId}`).set(as('owner')).send({ tournamentId: otherId }).expect(403);
        await http().patch(`/matches/${matchId}`).set(as('owner')).send({ phaseGroupId: otherPoolId }).expect(403);
        await http().patch(`/divisions/${otherDivisionId}`).set(as('owner')).send({ name: 'No' }).expect(403);
    });

    it('keeps the reads and the draw public', async () => {
        await http().get(`/divisions/${divisionId}/summary`).expect(200);
        await http().get(`/tournaments/${tournamentId}/schedules`).expect(200);
        await http().get(`/matches/${matchId}`).expect(200);
        await http().post('/songs/roll').send({ divisionId, levels: [9] }).expect(200);
    });

    it('still takes a score from the control room with its key alone', async () => {
        const entrantIds = (await asAdmin(app).post(`/divisions/${divisionId}/participants`)
            .send({ participantIds: (await dataSource.query('SELECT "id" FROM "participant" WHERE "tournamentId" = $1 ORDER BY "id"', [tournamentId])).slice(0, 2).map((row: { id: number }) => row.id) })
            .expect(201)).body.map((entrant: { id: number }) => entrant.id);
        await asAdmin(app).patch(`/matches/${matchId}`).send({ entrantIds }).expect(204);
        await asAdmin(app).post(`/matches/${matchId}/rounds`).send({ songId }).expect(204);
        await asAdmin(app).put(`/matches/${matchId}/active`).send({ active: true }).expect(204);
        const { key } = (await asAdmin(app).post(`/tournaments/${tournamentId}/control-room-key`).expect(201)).body;
        const run = { submissionId: '3f1f3a52-8f0e-4a53-9f1b-2a5d8a0c7e11', songId, runs: [{ playerId, score: 95, exScore: 93.5, isFailed: false }] };

        const reported = await http().post('/v1/runs').set('Authorization', `Bearer ${key}`).send(run);

        expect(reported.status).toBeLessThan(300);
        expect(reported.body.runs).toEqual([{ playerId, recorded: true, applied: true, reason: null }]);
        const match = (await http().get(`/matches/${matchId}`).expect(200)).body;
        expect(match.rounds[0].standings[0].score.percentage).toBe(93.5);
        await http().post('/v1/runs').send(run).expect(401);
        await http().patch(`/divisions/${divisionId}`).set('Authorization', `Bearer ${key}`).send({ name: 'No' }).expect(401);
    });

    it('keeps refusing a closed tournament, and archiving in one to its staff', async () => {
        await dataSource.query(`UPDATE "tournament" SET "status" = 'closed' WHERE "id" = $1`, [tournamentId]);
        await http().patch(`/divisions/${divisionId}`).set(as('owner')).send({ name: 'Late' }).expect(409);
        await http().delete(`/schedules/${scheduleId}/archive`).set(as('stranger')).expect(403);
        await http().delete(`/schedules/${scheduleId}/archive`).set(as('staff')).then((response) => expect(response.status).not.toBe(403));
    });
});
