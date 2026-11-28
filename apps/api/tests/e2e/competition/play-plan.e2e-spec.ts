import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { LIVE_EVENT_PUBLISHER } from '@tournament-hub/live-messaging';
import * as request from 'supertest';
import { DataSource } from 'typeorm';

import { AppModule } from '../../../src/app.module';
import { dropTestDatabase, getTestDatabaseName, resetMigratedTestDatabase } from '../../support/postgres-test-database';

const database = getTestDatabaseName('play_plan');

process.env.DATABASE_NAME = database;

describe('Play plan (e2e)', () => {
    let app: INestApplication;
    let dataSource: DataSource;
    let tournamentId: number;
    let key: string;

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

        const credentials = { username: 'plan-owner', email: 'plan-owner@example.test', password: 'PlanPassword!', playerName: 'Plan Owner' };
        await request(app.getHttpServer()).post('/user').send(credentials).expect(201);
        await dataSource.query(`UPDATE "account" SET "isTournamentCreator" = true WHERE "username" = $1`, [credentials.username]);
        const login = await request(app.getHttpServer()).post('/auth/login').send({ username: credentials.username, password: credentials.password }).expect(201);
        const authorization = `Bearer ${login.body.access_token}`;

        const named = async (name: string): Promise<number> => (await request(app.getHttpServer()).post('/tournaments').set('Authorization', authorization).send({ name }).expect(201)).body.id;
        tournamentId = await named('Plan');
        const otherId = await named('Other');
        for (const [id, player, song] of [[tournamentId, 'Ada', 'Mine'], [otherId, 'Bea', 'Theirs']] as const) {
            await request(app.getHttpServer()).post(`/tournaments/${id}/participants`).set('Authorization', authorization).send({ playerName: player }).expect(201);
            await dataSource.query(`INSERT INTO "song" ("title", "group", "difficulty", "tournamentId") VALUES ($1, 'Pack', 9, $2)`, [song, id]);
        }
        key = (await request(app.getHttpServer()).post(`/tournaments/${tournamentId}/control-room-key`).set('Authorization', authorization).expect(201)).body.key;
    });

    afterAll(async () => {
        await app.close();
        await dropTestDatabase(database);
    });

    it('carries the songs and the players of its own tournament', async () => {
        const plan = await request(app.getHttpServer()).get('/v1/play-plan').set('Authorization', `Bearer ${key}`).expect(200);

        expect(plan.body.songs).toEqual([{ songId: expect.any(Number), title: 'Mine' }]);
        expect(plan.body.players.map((player: { name: string }) => player.name).sort()).toEqual(['Ada', 'Plan Owner']);
        expect(plan.body.lanes).toEqual([]);
    });

    it('is refused without a key', async () => {
        await request(app.getHttpServer()).get('/v1/play-plan').expect(401);
    });
});
