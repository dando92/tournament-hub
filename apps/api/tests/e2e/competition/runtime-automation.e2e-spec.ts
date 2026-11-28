import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { AppModule } from '../../../src/app.module';
import { Account } from '@tournament-hub/persistence';
import { LIVE_EVENT_PUBLISHER } from '@tournament-hub/live-messaging';
import { dropTestDatabase, getTestDatabaseName, resetMigratedTestDatabase } from '../../support/postgres-test-database';
import { asAdmin } from '../../support/authenticated-request';

const database = getTestDatabaseName('runtime_automation');

process.env.DATABASE_NAME = database;

describe('Runtime automation (e2e)', () => {
  let app: INestApplication;
  let tournamentId: number;
  let divisionId: number;
  let poolId: number;
  let finalPoolId: number;
  const entrants: Record<string, { entrantId: number; playerId: number }> = {};

  const http = () => asAdmin(app);

  beforeAll(async () => {
    const migrations = await resetMigratedTestDatabase(database);
    await migrations.destroy();

    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LIVE_EVENT_PUBLISHER)
      .useValue({ publish: () => Promise.resolve() })
      .compile();
    app = moduleFixture.createNestApplication();
    await app.init();

    const accounts = moduleFixture.get<Repository<Account>>(getRepositoryToken(Account));
    const credentials = { username: 'runtime-owner', email: 'runtime-owner@example.test', password: 'RuntimePassword!', playerName: 'Runtime Owner' };
    await http().post('/user').send(credentials).expect(201);
    const account = await accounts.findOneByOrFail({ username: credentials.username });
    account.isTournamentCreator = true;
    await accounts.save(account);
    const login = await http().post('/auth/login').send({ username: credentials.username, password: credentials.password }).expect(201);
    const token = login.body.access_token;

    tournamentId = (await http().post('/tournaments').set('Authorization', `Bearer ${token}`).send({ name: 'Runtime' }).expect(201)).body.id;
    divisionId = (await http().post('/divisions').send({ name: 'Open', tournamentId }).expect(201)).body.id;
    for (const name of ['Ada', 'Bea', 'Cy']) {
      const participant = await http().post(`/tournaments/${tournamentId}/participants`).set('Authorization', `Bearer ${token}`).send({ playerName: name }).expect(201);
      const entrantId = (await http().post(`/divisions/${divisionId}/participants`).send({ participantIds: [participant.body.id] }).expect(201)).body[0].id;
      const roster = (await http().get(`/divisions/${divisionId}/entrants`).expect(200)).body;
      entrants[name] = { entrantId, playerId: roster.find((entrant: { id: number }) => entrant.id === entrantId).participants[0].player.id };
    }
    await http().patch(`/divisions/${divisionId}/entrants/seeding`).send({ entrantIds: [entrants.Cy.entrantId, entrants.Ada.entrantId, entrants.Bea.entrantId] }).expect(204);

    const pools = (await http().post('/phases').send({ name: 'Pools', divisionId }).expect(201)).body.id;
    poolId = (await http().post(`/phases/${pools}/phase-groups`).send({ name: 'Pool A' }).expect(201)).body.id;
    const finals = (await http().post('/phases').send({ name: 'Finals', divisionId }).expect(201)).body.id;
    finalPoolId = (await http().post(`/phases/${finals}/phase-groups`).send({ name: 'Final' }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app.close();
    await dropTestDatabase(database);
  });

  async function handScoredMatch(name: string, phaseGroupId: number, points: Record<string, number>): Promise<number> {
    const everyone = Object.values(entrants).map((entrant) => entrant.entrantId);
    const matchId = (await http().post('/matches').send({ name, phaseGroupId, scoringSystem: 'PlacementPointsWithFailZero', entrantIds: everyone }).expect(201)).body.id;
    await http().post(`/matches/${matchId}/rounds`).send({}).expect(204);
    const roundId = (await http().get(`/matches/${matchId}`).expect(200)).body.rounds[0].id;
    for (const [player, value] of Object.entries(points)) {
      await http().put(`/rounds/${roundId}/points/${entrants[player].playerId}`).send({ points: value }).expect(204);
    }

    return matchId;
  }

  it('holds a pool on a tie that decides who advances, then advances it by seed', async () => {
    const final = (await http().post('/matches').send({ name: 'Grand Final', phaseGroupId: finalPoolId, scoringSystem: 'PlacementPointsWithFailZero' }).expect(201)).body.id;
    const first = await handScoredMatch('Round 1', poolId, { Ada: 3, Bea: 1, Cy: 2 });
    const second = await handScoredMatch('Round 2', poolId, { Ada: 1, Bea: 3, Cy: 0 });
    await http().put(`/advancement-rules/sources/phase_group/${poolId}`).send({ rules: [{ sourcePlacement: 1, targetKind: 'match', targetId: final, targetSlot: 1 }] }).expect(204);

    await http().put(`/matches/${first}/result`).send({}).expect(200);
    await http().patch(`/divisions/${divisionId}/entrants/seeding`).send({ entrantIds: [entrants.Ada.entrantId, entrants.Bea.entrantId, entrants.Cy.entrantId] }).expect(409);
    await http().put(`/matches/${second}/result`).send({}).expect(200);

    const held = (await http().get(`/phase-groups/${poolId}/standings`).expect(200)).body;
    expect(held).toMatchObject({ state: 'tiebreak_required', status: 'tiebreak_required', ambiguousTies: [{ fromPlacement: 1, toPlacement: 2 }] });
    expect(held.rows.map((row: { name: string; seedNum: number }) => [row.name, row.seedNum])).toEqual([['Ada', 2], ['Bea', 3], ['Cy', 1]]);

    const tied = [entrants.Ada.playerId, entrants.Bea.playerId];
    await http().post(`/phase-groups/${poolId}/tiebreaks`).send({ playerIds: tied, algorithm: 'MatchAveragePercentage' }).expect(400);
    await http().post(`/phase-groups/${poolId}/tiebreaks`).send({ playerIds: tied, algorithm: 'DivisionSeed' }).expect(201);

    const settled = (await http().get(`/phase-groups/${poolId}/standings`).expect(200)).body;
    expect(settled.status).toBe('completed');
    expect(settled.rows.map((row: { name: string; placement: number }) => [row.name, row.placement])).toEqual([['Ada', 1], ['Bea', 2], ['Cy', 3]]);
    expect(settled.tiebreaks[0]).toMatchObject({ kind: 'automatic', algorithm: 'DivisionSeed' });
    const seated = (await http().get(`/matches/${final}`).expect(200)).body.entrants.map((entrant: { id: number }) => entrant.id);
    expect(seated).toEqual([entrants.Ada.entrantId]);
  });

  it('records a warm-up without counting it, and recounts when it changes', async () => {
    const songIds = [];
    for (const title of ['Warm Up', 'For Points']) {
      songIds.push((await http().post('/songs').send({ title, artist: 'A', group: 'Test', difficulty: 9, tournamentId }).expect(201)).body.id);
    }
    const matchId = (await http().post('/matches').send({
      name: 'Warmed',
      phaseGroupId: finalPoolId,
      scoringSystem: 'PlacementPointsWithFailZero',
      entrantIds: [entrants.Ada.entrantId, entrants.Bea.entrantId],
      songIds,
      warmUpSongIds: [songIds[0]],
    }).expect(201)).body.id;

    const created = (await http().get(`/matches/${matchId}`).expect(200)).body;
    const [warmUp, counted] = created.rounds;
    expect([warmUp.counted, counted.counted]).toEqual([false, true]);

    await http().put(`/rounds/${counted.id}/scores/${entrants.Ada.playerId}`).send({ percentage: 95, isFailed: false }).expect(204);
    await http().put(`/rounds/${counted.id}/scores/${entrants.Bea.playerId}`).send({ percentage: 90, isFailed: false }).expect(204);
    await http().put(`/rounds/${warmUp.id}/scores/${entrants.Bea.playerId}`).send({ percentage: 99, isFailed: false }).expect(204);

    const ready = (await http().get(`/matches/${matchId}`).expect(200)).body;
    expect(ready.resultState.status).toBe('ready');
    expect(ready.rounds[0].standings.map((standing: { points: number }) => standing.points)).toEqual([0]);

    await http().put(`/rounds/${warmUp.id}`).send({ counted: true }).expect(204);
    expect((await http().get(`/matches/${matchId}`).expect(200)).body.resultState.status).toBe('incomplete');
  });
});
