// Builds a demo tournament through the HTTP API so that every state it shows is
// one the application computed: a pool held by a tie, a pool settled by an
// automatic seed tiebreak, warm-up rounds, a match tie, a locked seeding and a
// running schedule waiting on the pool tie.
//
//   node --env-file=.env scripts/seed-runtime-demo.mjs
//
// API_URL defaults to http://127.0.0.1:3000; the administrator comes from
// INITIAL_ADMIN_USERNAME and INITIAL_ADMIN_PASSWORD.

const API = (process.env.API_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
const NAME = process.env.DEMO_TOURNAMENT_NAME ?? 'Runtime Automation Demo';
let token = '';

async function call(method, path, body) {
    const response = await fetch(`${API}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) {
        throw new Error(`${method} ${path} -> ${response.status} ${text}`);
    }

    return text ? JSON.parse(text) : null;
}

async function login() {
    const username = process.env.INITIAL_ADMIN_USERNAME ?? 'admin';
    const password = process.env.INITIAL_ADMIN_PASSWORD;
    if (!password) {
        throw new Error('Set INITIAL_ADMIN_PASSWORD (for example with node --env-file=.env).');
    }
    token = (await call('POST', '/auth/login', { username, password })).access_token;
}

async function addPlayers(tournamentId, divisionId, names) {
    const players = {};
    for (const playerName of names) {
        const participant = await call('POST', `/tournaments/${tournamentId}/participants`, { playerName });
        const [entrant] = await call('POST', `/divisions/${divisionId}/participants`, { participantIds: [participant.id] });
        players[playerName] = { entrantId: entrant.id };
    }
    const roster = await call('GET', `/divisions/${divisionId}/entrants`);
    for (const entrant of roster) {
        const name = Object.keys(players).find((candidate) => players[candidate].entrantId === entrant.id);
        if (name) players[name].playerId = entrant.participants[0].player.id;
    }

    return players;
}

// A new phase starts with one empty pool; the first pool a demo phase needs reuses it.
async function firstPool(divisionId, phaseId, details) {
    const summary = await call('GET', `/divisions/${divisionId}/summary`);
    const pool = summary.phases.find((phase) => phase.id === phaseId).phaseGroups[0];
    await call('PATCH', `/phase-groups/${pool.id}`, details);

    return pool.id;
}

async function match(phaseGroupId, name, players, songIds, warmUpSongIds = []) {
    const { id } = await call('POST', '/matches', {
        name,
        phaseGroupId,
        scoringSystem: 'PlacementPointsWithFailZero',
        entrantIds: players.map((player) => player.entrantId),
        songIds,
        warmUpSongIds,
    });

    return id;
}

// scores: { songId: { playerName: percentage } }; a negative percentage is a fail.
async function score(matchId, players, scores) {
    const detail = await call('GET', `/matches/${matchId}`);
    for (const round of detail.rounds) {
        for (const [name, percentage] of Object.entries(scores[round.song.id] ?? {})) {
            await call('PUT', `/rounds/${round.id}/scores/${players[name].playerId}`, { percentage: Math.abs(percentage), isFailed: percentage < 0 });
        }
    }
}

async function main() {
    await login();
    const existing = await call('GET', '/tournaments').catch(() => []);
    if (Array.isArray(existing) && existing.some((tournament) => tournament.name === NAME)) {
        console.log(`"${NAME}" already exists; delete it or set DEMO_TOURNAMENT_NAME to build another.`);
        return;
    }

    const tournament = await call('POST', '/tournaments', { name: NAME });
    const songs = {};
    for (const [title, difficulty] of [['Warm Breeze', 8], ['Pulse Runner', 10], ['Neon Cascade', 11], ['Iron Sky', 12], ['Last Light', 12], ['Glass Hearts', 11]]) {
        songs[title] = (await call('POST', '/songs', { title, artist: 'Demo', group: 'Demo Pack', difficulty, tournamentId: tournament.id })).id;
    }

    const open = await call('POST', '/divisions', { name: 'Open', tournamentId: tournament.id });
    const players = await addPlayers(tournament.id, open.id, ['Ada', 'Bea', 'Cy', 'Dee', 'Eve', 'Fin', 'Gus', 'Hal', 'Ivo', 'Jun']);
    const seeding = ['Cy', 'Ada', 'Fin', 'Bea', 'Eve', 'Gus', 'Dee', 'Hal', 'Ivo', 'Jun'];
    await call('PATCH', `/divisions/${open.id}/entrants/seeding`, { entrantIds: seeding.map((name) => players[name].entrantId) });

    const pools = await call('POST', '/phases', { name: 'Pools', divisionId: open.id });
    const poolA = await firstPool(open.id, pools.id, { name: 'Pool A', displayIdentifier: 'A' });
    const poolB = (await call('POST', `/phases/${pools.id}/phase-groups`, { name: 'Pool B', displayIdentifier: 'B' })).id;
    const side = (await call('POST', `/phases/${pools.id}/phase-groups`, { name: 'Showdown', displayIdentifier: 'S' })).id;
    const finals = await call('POST', '/phases', { name: 'Finals', divisionId: open.id });
    const finalPool = await firstPool(open.id, finals.id, { name: 'Finals', displayIdentifier: 'Finals' });

    const counted = [songs['Pulse Runner'], songs['Neon Cascade']];
    const pick = (...names) => names.map((name) => players[name]);
    const grandFinal = await match(finalPool, 'Grand Final', [], [songs['Iron Sky'], songs['Last Light']]);
    const consolation = await match(finalPool, 'Consolation', [], [songs['Glass Hearts']]);
    const winners = await match(finalPool, 'Showdown winner', [], [songs['Last Light']]);
    const losers = await match(finalPool, 'Showdown loser', [], [songs['Glass Hearts']]);

    for (const [poolId, slot] of [[poolA, 1], [poolB, 2]]) {
        await call('PUT', `/advancement-rules/sources/phase_group/${poolId}`, {
            rules: [
                { sourcePlacement: 1, targetKind: 'match', targetId: grandFinal, targetSlot: slot },
                { sourcePlacement: 2, targetKind: 'match', targetId: consolation, targetSlot: slot },
            ],
        });
    }

    // Each pool: a warm-up and two counted songs. The first two finish level on
    // points, and the pool's places 1 and 2 lead to different matches.
    const pool = async (poolId, name, [first, second, third, fourth]) => {
        const id = await match(poolId, name, pick(first, second, third, fourth), [songs['Warm Breeze'], ...counted], [songs['Warm Breeze']]);
        await score(id, players, {
            [songs['Warm Breeze']]: { [first]: 88.4, [second]: 91.2, [third]: 99.1, [fourth]: -45 },
            [counted[0]]: { [first]: 98.1, [second]: 97.3, [third]: 90.5, [fourth]: 85.2 },
            [counted[1]]: { [first]: 96.2, [second]: 99.4, [third]: 92.8, [fourth]: 80.7 },
        });
        await call('PUT', `/matches/${id}/result`, {});

        return id;
    };
    await pool(poolA, 'Pool A', ['Ada', 'Bea', 'Cy', 'Dee']);
    await pool(poolB, 'Pool B', ['Eve', 'Fin', 'Gus', 'Hal']);

    const poolBStandings = await call('GET', `/phase-groups/${poolB}/standings`);
    await call('POST', `/phase-groups/${poolB}/tiebreaks`, { playerIds: poolBStandings.ambiguousTies[0].playerIds, algorithm: 'DivisionSeed' });

    // A match whose own tie decides where its players go, still open for a
    // tiebreak; its warm-up is scored for one player only.
    const showdown = await match(side, 'Showdown', pick('Ivo', 'Jun'), [songs['Warm Breeze'], ...counted], [songs['Warm Breeze']]);
    await call('PUT', `/advancement-rules/sources/match/${showdown}`, {
        rules: [
            { sourcePlacement: 1, targetKind: 'match', targetId: winners, targetSlot: 1 },
            { sourcePlacement: 2, targetKind: 'match', targetId: losers, targetSlot: 1 },
        ],
    });
    await score(showdown, players, {
        [songs['Warm Breeze']]: { Ivo: 93.5 },
        [counted[0]]: { Ivo: 95.4, Jun: 90.1 },
        [counted[1]]: { Ivo: 93.2, Jun: 97.6 },
    });

    const juniors = await call('POST', '/divisions', { name: 'Juniors', tournamentId: tournament.id });
    await addPlayers(tournament.id, juniors.id, ['Kai', 'Lia', 'Mo']);

    const schedule = await call('POST', `/tournaments/${tournament.id}/schedules`, {
        name: 'Main stage',
        willStartAt: new Date().toISOString(),
        defaultExpectedDurationMinutes: 20,
        matchIds: [grandFinal, consolation],
    });
    await call('POST', `/schedules/${schedule.id}/start`, {});

    console.log(`Created "${NAME}" (tournament ${tournament.id}).`);
    console.log(`  Pool A ${poolA}: held by a tie between Ada and Bea (Break tie).`);
    console.log(`  Pool B ${poolB}: settled by the Division seed tiebreak and advanced.`);
    console.log(`  Showdown match ${showdown}: tiebreak required between Ivo and Jun.`);
    console.log(`  Main stage schedule ${schedule.id}: running, waiting for Pool A.`);
}

main().catch((error) => {
    console.error(error.message ?? error);
    process.exitCode = 1;
});
