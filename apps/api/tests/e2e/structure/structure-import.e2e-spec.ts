import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { DataSource, Repository } from 'typeorm';

import { AppModule } from '../../../src/app.module';
import { Account } from '@tournament-hub/persistence';
import { dropTestDatabase, getTestDatabaseName, resetMigratedTestDatabase } from '../../support/postgres-test-database';

const database = getTestDatabaseName('structure_import');

process.env.DATABASE_NAME = database;

describe('Structure import (e2e)', () => {
    let app: INestApplication;
    let accessToken: string;
    let tournamentId: number;
    let dataSource: DataSource;

    beforeAll(async () => {
        const migrations = await resetMigratedTestDatabase(database);
        await migrations.destroy();

        const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
        app = moduleFixture.createNestApplication();
        await app.init();
        dataSource = moduleFixture.get(DataSource);

        const credentials = { username: 'import-owner', email: 'import-owner@example.test', password: 'ImportOwnerPassword!', playerName: 'Import Owner' };
        await request(app.getHttpServer()).post('/user').send(credentials).expect(201);
        const accounts = moduleFixture.get<Repository<Account>>(getRepositoryToken(Account));
        const account = await accounts.findOneByOrFail({ username: credentials.username });
        account.isTournamentCreator = true;
        await accounts.save(account);

        const login = await request(app.getHttpServer()).post('/auth/login').send({ username: credentials.username, password: credentials.password }).expect(201);
        accessToken = login.body.access_token;

        const tournament = await request(app.getHttpServer()).post('/tournaments').set('Authorization', `Bearer ${accessToken}`).send({ name: 'Import Tournament' }).expect(201);
        tournamentId = tournament.body.id;
    });

    afterAll(async () => {
        await app.close();
        await dropTestDatabase(database);
    });

    const create = { action: 'create' };

    function plan(nodes: object[], routes: object[] = []) {
        return { tournamentId, source: { kind: 'manual' }, basedOn: [], nodes, routes };
    }

    it('creates the structure, registers the players in seed order and seats the matches', async () => {
        const imported = await request(app.getHttpServer())
            .post(`/tournaments/${tournamentId}/structure/imports`)
            .set('Authorization', `Bearer ${accessToken}`)
            .send(
                plan(
                    [
                        { ...create, localId: 'd', kind: 'division', name: 'Main' },
                        { ...create, localId: 'p', kind: 'phase', parentLocalId: 'd', name: 'Round 1' },
                        { ...create, localId: 'g', kind: 'phaseGroup', parentLocalId: 'p', name: 'Pool' },
                        { ...create, localId: 'm1', kind: 'match', parentLocalId: 'g', name: 'Group A', entrantLocalIds: ['e2', 'e1'] },
                        { ...create, localId: 'm2', kind: 'match', parentLocalId: 'g', name: 'Final', subtitle: 'Warm-up 12' },
                        { ...create, localId: 'e1', kind: 'entrant', parentLocalId: 'd', name: 'import owner', seedNum: 2 },
                        { ...create, localId: 'e2', kind: 'entrant', parentLocalId: 'd', name: 'Newcomer', seedNum: 1 },
                    ],
                    [{ sourceLocalId: 'm1', sourcePlacement: 1, targetLocalId: 'm2', targetSlot: 1 }],
                ),
            )
            .expect(201);
        const ids = imported.body.rowIdByLocalId;

        const entrants = await request(app.getHttpServer()).get(`/divisions/${ids.d}/entrants`).expect(200);
        expect(entrants.body.map((entrant: { name: string }) => entrant.name)).toEqual(['Newcomer', 'Import Owner']);
        expect(entrants.body.map((entrant: { id: number }) => entrant.id)).toEqual([ids.e2, ids.e1]);

        const match = await request(app.getHttpServer()).get(`/matches/${ids.m1}`).expect(200);
        expect(match.body.entrants.map((entrant: { id: number }) => entrant.id).sort()).toEqual([ids.e1, ids.e2].sort());
    });

    it('refuses a plan that seats somebody it does not carry', async () => {
        const refused = await request(app.getHttpServer())
            .post(`/tournaments/${tournamentId}/structure/imports`)
            .set('Authorization', `Bearer ${accessToken}`)
            .send(
                plan([
                    { ...create, localId: 'd', kind: 'division', name: 'Refused' },
                    { ...create, localId: 'p', kind: 'phase', parentLocalId: 'd', name: 'Round 1' },
                    { ...create, localId: 'g', kind: 'phaseGroup', parentLocalId: 'p', name: 'Pool' },
                    { ...create, localId: 'm', kind: 'match', parentLocalId: 'g', name: 'Group A', entrantLocalIds: ['ghost'] },
                ]),
            )
            .expect(400);
        expect(JSON.stringify(refused.body)).toContain('ghost');
    });

    it('leaves nothing behind when it fails half way', async () => {
        const countsOf = async () => {
            const divisions = await request(app.getHttpServer()).get(`/tournaments/${tournamentId}/overview`).expect(200);
            const players = await dataSource.query('SELECT COUNT(*)::int AS "count" FROM "player"');
            const participants = await dataSource.query('SELECT COUNT(*)::int AS "count" FROM "participant"');
            return [JSON.stringify(divisions.body), players[0].count, participants[0].count];
        };
        const before = await countsOf();

        const refused = await request(app.getHttpServer())
            .post(`/tournaments/${tournamentId}/structure/imports`)
            .set('Authorization', `Bearer ${accessToken}`)
            .send(
                plan([
                    { ...create, localId: 'd1', kind: 'division', name: 'Half way' },
                    { ...create, localId: 'd2', kind: 'division', name: 'Other' },
                    { ...create, localId: 'p', kind: 'phase', parentLocalId: 'd1', name: 'Round 1' },
                    { ...create, localId: 'g', kind: 'phaseGroup', parentLocalId: 'p', name: 'Pool' },
                    { ...create, localId: 'm', kind: 'match', parentLocalId: 'g', name: 'Group A', entrantLocalIds: ['e'] },
                    { ...create, localId: 'e', kind: 'entrant', parentLocalId: 'd2', name: 'Stray player', seedNum: 1 },
                ]),
            )
            .expect(400);

        expect(JSON.stringify(refused.body)).toContain('not an entrant of this division');
        expect(await countsOf()).toEqual(before);
    });

    it('shares a player between divisions and leaves the unseeded without a seed', async () => {
        const imported = await request(app.getHttpServer())
            .post(`/tournaments/${tournamentId}/structure/imports`)
            .set('Authorization', `Bearer ${accessToken}`)
            .send(
                plan([
                    { ...create, localId: 'd1', kind: 'division', name: 'First' },
                    { ...create, localId: 'd2', kind: 'division', name: 'Second' },
                    { ...create, localId: 'a1', kind: 'entrant', parentLocalId: 'd1', name: 'Both' },
                    { ...create, localId: 'a2', kind: 'entrant', parentLocalId: 'd2', name: ' both ', seedNum: 5 },
                ]),
            )
            .expect(201);
        const { a1, a2 } = imported.body.rowIdByLocalId;
        const rows = await dataSource.query(
            'SELECT e."id", e."seedNum", ep."participantId" FROM "entrant" e JOIN "entrant_participants_participant" ep ON ep."entrantId" = e."id" WHERE e."id" = ANY($1) ORDER BY e."id"',
            [[a1, a2]],
        );

        expect(rows.map((row: { seedNum: number | null }) => row.seedNum)).toEqual([null, 1]);
        expect(rows[0].participantId).toBe(rows[1].participantId);
    });

    it('refuses an import from somebody who is not signed in', async () => {
        await request(app.getHttpServer())
            .post(`/tournaments/${tournamentId}/structure/imports`)
            .send(plan([{ ...create, localId: 'd', kind: 'division', name: 'Anonymous' }]))
            .expect(401);
    });
});
