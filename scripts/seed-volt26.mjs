// Builds the VOLT26 format (Master, Elite, Open) plus a Cases division through
// the HTTP API, and plays it to the points worth testing by hand: pool ties,
// match ties, warm-ups, reopening, the seeding lock and schedules held by a tie.
//
// Song counts follow the organizer: the first song of every match is a warm-up
// and every later one counts, so a two-song waterfall match is decided by one
// song. The one-song placement finals (7th–8th, 7th–9th) have no warm-up, which
// is what the rulebook's song totals add up to.
//
//   node --env-file=.env scripts/seed-volt26.mjs
//
// API_URL defaults to http://127.0.0.1:3000; the administrator comes from
// INITIAL_ADMIN_USERNAME and INITIAL_ADMIN_PASSWORD. VOLT_TOURNAMENT_NAME picks
// the tournament name, so a fresh copy can be built after testing.

const API = (process.env.API_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
const NAME = process.env.VOLT_TOURNAMENT_NAME ?? 'VOLT26 Test';
const PLACEMENT = 'PlacementPointsWithFailZero';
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

// Deterministic, so every run builds the same tournament.
function randomSource(seed) {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}
const random = randomSource(26);

const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

const FIRST = ['Ki', 'Ve', 'Ra', 'Lu', 'Mo', 'Za', 'Ne', 'To', 'Shi', 'Ari', 'Bo', 'Fe', 'Gi', 'Ka', 'Mi', 'Ri'];
const LAST = ['ro', 'xa', 'nex', 'mi', 'dra', 'lo', 'vin', 'ka', 'zu', 'rel'];
const handles = (() => {
    const all = [];
    for (const last of LAST) {
        for (const first of FIRST) {
            all.push(`${first}${last}`.replace(/^./, (letter) => letter.toUpperCase()));
        }
    }
    let cursor = 0;
    return (count) => {
        const taken = all.slice(cursor, cursor + count);
        cursor += count;
        return taken;
    };
})();

const ADJECTIVES = ['Neon', 'Static', 'Crimson', 'Hollow', 'Velvet', 'Solar', 'Glass', 'Iron', 'Silent', 'Electric'];
const NOUNS = ['Drift', 'Cascade', 'Signal', 'Horizon', 'Pulse', 'Engine', 'Mirage', 'Circuit', 'Bloom', 'Voltage'];
const songsByLevel = {};
const songCursor = {};

async function createSongs(tournamentId) {
    let index = 0;
    for (const level of [8, 9, 10, 11, 12, 13, 14, 15]) {
        songsByLevel[level] = [];
        songCursor[level] = 0;
        for (let copy = 0; copy < 8; copy += 1) {
            const title = `${ADJECTIVES[index % ADJECTIVES.length]} ${NOUNS[Math.floor(index / ADJECTIVES.length) % NOUNS.length]}`;
            index += 1;
            const song = await call('POST', '/songs', { title, artist: 'VOLT26 Test', group: 'VOLT26 Test Pack', difficulty: level, tournamentId });
            songsByLevel[level].push(song.id);
        }
    }
}

// Cycles through the eight charts of a level, so a match never repeats one.
function song(level) {
    const id = songsByLevel[level][songCursor[level] % songsByLevel[level].length];
    songCursor[level] += 1;
    return id;
}

async function addPlayers(tournamentId, divisionId, names) {
    const players = {};
    for (const playerName of names) {
        const participant = await call('POST', `/tournaments/${tournamentId}/participants`, { playerName });
        const [entrant] = await call('POST', `/divisions/${divisionId}/participants`, { participantIds: [participant.id] });
        players[playerName] = { name: playerName, entrantId: entrant.id };
    }
    const roster = await call('GET', `/divisions/${divisionId}/entrants`);
    for (const entrant of roster) {
        const player = Object.values(players).find((candidate) => candidate.entrantId === entrant.id);
        if (player) {
            player.playerId = entrant.participants[0].player.id;
        }
    }

    return players;
}

async function seedDivision(divisionId, ordered) {
    await call('PATCH', `/divisions/${divisionId}/entrants/seeding`, { entrantIds: ordered.map((player) => player.entrantId) });
    ordered.forEach((player, index) => {
        player.seed = index + 1;
    });
}

// A new phase starts with one empty pool; the phase's first pool reuses it.
async function phase(divisionId, name, poolName) {
    const created = await call('POST', '/phases', { name, divisionId });
    const summary = await call('GET', `/divisions/${divisionId}/summary`);
    const poolId = summary.phases.find((candidate) => candidate.id === created.id).phaseGroups[0].id;
    await call('PATCH', `/phase-groups/${poolId}`, { name: poolName ?? name });

    return { id: created.id, poolId };
}

async function pool(phaseId, name) {
    return (await call('POST', `/phases/${phaseId}/phase-groups`, { name })).id;
}

// rounds: chart levels; warmUp: the level of a warm-up played first, or null.
async function match(poolId, name, { players = [], warmUp = null, rounds = [], scoring = PLACEMENT }) {
    const warmUpId = warmUp === null ? null : song(warmUp);
    const songIds = [...(warmUpId === null ? [] : [warmUpId]), ...rounds.map((level) => song(level))];
    const { id } = await call('POST', '/matches', {
        name,
        phaseGroupId: poolId,
        scoringSystem: scoring,
        entrantIds: players.map((player) => player.entrantId),
        songIds,
        warmUpSongIds: warmUpId === null ? [] : [warmUpId],
    });

    return { id, name, warmUpId, countedIds: songIds.filter((songId) => songId !== warmUpId) };
}

// rules: [placement, targetMatchOrPoolId, slot, targetKind = 'match']
async function route(sourceKind, sourceId, rules) {
    await call('PUT', `/advancement-rules/sources/${sourceKind}/${sourceId}`, {
        rules: rules.map(([sourcePlacement, targetId, targetSlot, targetKind = 'match']) => ({ sourcePlacement, targetKind, targetId, targetSlot })),
    });
}

// scores: { songId: { playerName: percentage } }; a negative percentage is a fail.
async function play(matchId, players, scores) {
    const detail = await call('GET', `/matches/${matchId}`);
    for (const round of detail.rounds) {
        for (const [name, percentage] of Object.entries(scores[round.song?.id] ?? {})) {
            await call('PUT', `/rounds/${round.id}/scores/${players[name].playerId}`, { percentage: Math.abs(percentage), isFailed: percentage < 0 });
        }
    }
}

// Better seeds tend to score higher, with enough noise for upsets.
function simulate(songIds, field, level) {
    const scores = {};
    for (const songId of songIds) {
        const used = new Set();
        scores[songId] = {};
        for (const player of field) {
            let percentage = Math.round((100 - (level - 7) * 0.45 - player.seed * 0.12 - random() * 3.2) * 100) / 100;
            while (used.has(percentage)) {
                percentage = Math.round((percentage - 0.01) * 100) / 100;
            }
            used.add(percentage);
            scores[songId][player.name] = percentage;
        }
    }

    return scores;
}

// orders: one array of names per counted song, best first; percentages descend from top.
function ordered(songIds, orders, top = 98.6) {
    const scores = {};
    songIds.forEach((songId, index) => {
        scores[songId] = Object.fromEntries(orders[index].map((name, rank) => [name, Math.round((top - rank * 1.37 - index * 0.21) * 100) / 100]));
    });

    return scores;
}

// Points tie at 10 while the averages differ, which `ordered` cannot give: equal
// points mean equal rank sums, and its percentages follow the ranks exactly.
function toggleScores([first, second, third], c) {
    return {
        [first]: { [c[4]]: 98.0, [c[5]]: 96.5, [c[6]]: 95.0, [c[7]]: 93.0 },
        [second]: { [c[5]]: 97.8, [c[6]]: 96.9, [c[4]]: 95.9, [c[7]]: 92.1 },
        [third]: { [c[4]]: 97.4, [c[5]]: 96.2, [c[6]]: 95.5, [c[7]]: 94.0 },
    };
}

const commit = (matchId) => call('PUT', `/matches/${matchId}/result`, {});

async function schedule(tournamentId, name, matchIds) {
    const created = await call('POST', `/tournaments/${tournamentId}/schedules`, { name, willStartAt: new Date().toISOString(), defaultExpectedDurationMinutes: 15, matchIds });
    await call('POST', `/schedules/${created.id}/start`, {});

    return created.id;
}

// The format shared by Elite and Open: one leaderboard pool, a waterfall that
// climbs three places per match, a reverse waterfall that qualifies nine, and
// three semifinals feeding three placement finals.
async function buildLeaderboardDivision(tournamentId, divisionName, count, levels) {
    const division = await call('POST', '/divisions', { name: divisionName, tournamentId });
    const players = await addPlayers(tournamentId, division.id, handles(count));
    const field = Object.values(players);
    await seedDivision(division.id, field);

    const roundOne = await phase(division.id, 'Round 1', 'Leaderboard');
    const waterfallPhase = await phase(division.id, 'Waterfall');
    const reversePhase = await phase(division.id, 'Reverse Waterfall');
    const semifinalPhase = await phase(division.id, 'Semifinals');
    const finalPhase = await phase(division.id, 'Finals');

    const finals = {
        top: await match(finalPhase.poolId, 'Final 1st–3rd', { warmUp: levels.final, rounds: [levels.final, levels.final, levels.final] }),
        middle: await match(finalPhase.poolId, 'Final 4th–6th', { warmUp: levels.final, rounds: [levels.final, levels.final, levels.final] }),
        bottom: await match(finalPhase.poolId, 'Final 7th–9th', { rounds: [levels.final] }),
    };
    const semifinals = [];
    for (const letter of ['A', 'B', 'C']) {
        const semifinal = await match(semifinalPhase.poolId, `Semifinal ${letter}`, { warmUp: levels.semifinal, rounds: [levels.semifinal, levels.semifinal, levels.semifinal] });
        semifinals.push(semifinal);
        await route('match', semifinal.id, [[1, finals.top.id, semifinals.length], [2, finals.middle.id, semifinals.length], [3, finals.bottom.id, semifinals.length]]);
    }

    // Blocks of three places from the bottom: 21–24, 18–20, … for 24 players.
    const lows = [];
    for (let low = count - 3; low >= 1; low -= 3) {
        lows.push(low);
    }
    const waterfall = [];
    for (const [index, low] of lows.entries()) {
        const name = index === 0 ? `${ordinal(count)}–${ordinal(low)}` : `${ordinal(low + 3)}–${ordinal(low)}`;
        waterfall.push(await match(waterfallPhase.poolId, name, { warmUp: levels.waterfallWarmUp, rounds: levels.waterfall(low, index === lows.length - 1) }));
    }

    // The waterfall standing, best first: who it is and where it comes from.
    const last = waterfall.length - 1;
    const standing = [];
    for (let place = 1; place < lows[last]; place += 1) {
        standing.push(['phase_group', roundOne.poolId, place]);
    }
    for (let placement = 1; placement <= 4; placement += 1) {
        standing.push(['match', waterfall[last].id, placement]);
    }
    for (let index = last - 1; index >= 0; index -= 1) {
        for (let placement = 2; placement <= 4; placement += 1) {
            standing.push(['match', waterfall[index].id, placement]);
        }
    }

    const reverse = [];
    for (let index = 0; index < 4; index += 1) {
        const from = index * 2 + 1;
        reverse.push(await match(reversePhase.poolId, `${ordinal(from)}–${ordinal(from + 3)}`, { warmUp: levels.reverseWarmUp, rounds: levels.reverse }));
    }

    // Qualifiers in order Q1…Q9, snaked across the semifinals.
    const qualifierSlots = [[0, 1], [1, 1], [2, 1], [2, 2], [1, 2], [0, 2], [0, 3], [1, 3], [2, 3]];
    let qualifier = 0;
    const nextQualifier = () => {
        const [semifinal, slot] = qualifierSlots[qualifier];
        qualifier += 1;
        return [semifinals[semifinal].id, slot];
    };

    const sourceRules = new Map();
    const addRule = (kind, id, placement, targetId, slot) => {
        const key = `${kind}:${id}`;
        sourceRules.set(key, [...(sourceRules.get(key) ?? []), [placement, targetId, slot]]);
    };

    for (const [index, reverseMatch] of reverse.entries()) {
        const entrants = index === 0 ? standing.slice(0, 4) : standing.slice(index * 2 + 2, index * 2 + 4);
        const firstSlot = index === 0 ? 1 : 3;
        entrants.forEach(([kind, id, placement], offset) => addRule(kind, id, placement, reverseMatch.id, firstSlot + offset));
        const qualifying = index === reverse.length - 1 ? 3 : 2;
        for (let placement = 1; placement <= qualifying; placement += 1) {
            addRule('match', reverseMatch.id, placement, ...nextQualifier());
        }
        if (index < reverse.length - 1) {
            addRule('match', reverseMatch.id, 3, reverse[index + 1].id, 1);
            addRule('match', reverseMatch.id, 4, reverse[index + 1].id, 2);
        }
    }

    for (const [index, low] of lows.entries()) {
        if (index === 0) {
            [0, 1, 2, 3].forEach((offset) => addRule('phase_group', roundOne.poolId, low + offset, waterfall[0].id, offset + 1));
            continue;
        }
        addRule('match', waterfall[index - 1].id, 1, waterfall[index].id, 1);
        [0, 1, 2].forEach((offset) => addRule('phase_group', roundOne.poolId, low + offset, waterfall[index].id, offset + 2));
    }

    // Groups of four by snake seeding.
    const groupCount = count / 4;
    const groups = [];
    for (let index = 0; index < groupCount; index += 1) {
        const seeds = [index, 2 * groupCount - 1 - index, 2 * groupCount + index, 4 * groupCount - 1 - index];
        const members = seeds.map((seed) => field[seed]);
        const groupMatch = await match(roundOne.poolId, `Group ${String.fromCharCode(65 + index)}`, { players: members, warmUp: levels.groupWarmUp, rounds: levels.group });
        groups.push({ ...groupMatch, members });
    }

    for (const [key, rules] of sourceRules) {
        const [kind, id] = key.split(':');
        await route(kind, Number(id), rules);
    }

    return { division, players, field, roundOne, groups, waterfall, reverse, semifinals, finals, levels };
}

async function buildMaster(tournamentId) {
    const division = await call('POST', '/divisions', { name: 'Master', tournamentId });
    const players = await addPlayers(tournamentId, division.id, handles(8));
    const field = Object.values(players);
    await seedDivision(division.id, field);
    const [s1, s2, s3, s4, s5, s6, s7, s8] = field.map((player) => player.name);

    const groupsPhase = await phase(division.id, 'Day 1 Groups', 'Groups');
    const bracketPhase = await phase(division.id, 'Day 1 Brackets', 'Brackets');
    const dayTwo = await phase(division.id, 'Day 2', 'Finals');

    const finalTop = await match(dayTwo.poolId, 'Final 1st–2nd (Bo5)', { warmUp: 15, rounds: [15, 15, 15], scoring: 'RoundWinner' });
    const finalBottom = await match(dayTwo.poolId, 'Final 3rd–4th (Bo3)', { warmUp: 14, rounds: [14, 14], scoring: 'RoundWinner' });
    const semifinal = await match(dayTwo.poolId, 'Semifinal', { warmUp: 14, rounds: [14, 14, 14] });
    const seventh = await match(bracketPhase.poolId, 'Final 7th–8th', { rounds: [13] });
    const lastChance = await match(bracketPhase.poolId, 'Last Chance', { warmUp: 13, rounds: [13, 14] });
    const winners = await match(bracketPhase.poolId, 'Winner Bracket', { warmUp: 13, rounds: [13, 14] });
    const losers = await match(bracketPhase.poolId, 'Loser Bracket', { warmUp: 13, rounds: [13, 14] });
    const groupOne = await match(groupsPhase.poolId, 'Group 1', { players: [players[s1], players[s4], players[s5], players[s8]], warmUp: 13, rounds: [13, 13, 14] });
    const groupTwo = await match(groupsPhase.poolId, 'Group 2', { players: [players[s2], players[s3], players[s6], players[s7]], warmUp: 13, rounds: [13, 13, 14] });

    await route('match', semifinal.id, [[1, finalTop.id, 1], [2, finalTop.id, 2], [3, finalBottom.id, 1], [4, finalBottom.id, 2]]);
    await route('match', lastChance.id, [[1, semifinal.id, 3], [2, semifinal.id, 4]]);
    await route('match', winners.id, [[1, semifinal.id, 1], [2, semifinal.id, 2], [3, lastChance.id, 1], [4, lastChance.id, 2]]);
    await route('match', losers.id, [[1, lastChance.id, 3], [2, lastChance.id, 4], [3, seventh.id, 1], [4, seventh.id, 2]]);
    await route('match', groupOne.id, [[1, winners.id, 1], [2, winners.id, 3], [3, losers.id, 1], [4, losers.id, 3]]);
    await route('match', groupTwo.id, [[1, winners.id, 2], [2, winners.id, 4], [3, losers.id, 2], [4, losers.id, 4]]);

    // Groups and the Winner Bracket finish without ties.
    await play(groupOne.id, players, { ...ordered(groupOne.countedIds, [[s1, s4, s5, s8], [s1, s5, s4, s8], [s4, s1, s5, s8]]), [groupOne.warmUpId]: { [s1]: 97.2, [s4]: 96.1, [s5]: 95.4, [s8]: 92.8 } });
    await play(groupTwo.id, players, { ...ordered(groupTwo.countedIds, [[s2, s3, s6, s7], [s3, s2, s7, s6], [s2, s6, s3, s7]]), [groupTwo.warmUpId]: { [s2]: 96.9, [s3]: 97.4, [s6]: 94.0, [s7]: 93.1 } });
    await commit(groupOne.id);
    await commit(groupTwo.id);
    await play(winners.id, players, { ...ordered(winners.countedIds, [[s1, s3, s2, s4], [s2, s1, s4, s3]]), [winners.warmUpId]: { [s1]: 96.0, [s2]: 96.5, [s3]: 95.1, [s4]: 94.7 } });
    await commit(winners.id);

    // Loser Bracket: s5 and s7 tie for 2nd–3rd (Last Chance or the 7th–8th
    // final) with identical match averages; s7's 99.90 warm-up must not count.
    await play(losers.id, players, {
        [losers.countedIds[0]]: { [s5]: 97.1, [s6]: 96.4, [s7]: 95.0, [s8]: 93.2 },
        [losers.countedIds[1]]: { [s6]: 96.8, [s7]: 96.0, [s8]: 94.1, [s5]: 93.9 },
        [losers.warmUpId]: { [s5]: 94.2, [s6]: 95.3, [s7]: 99.9, [s8]: 91.0 },
    });

    return { division, players, names: { s1, s2, s3, s4, s5, s6, s7, s8 }, winners, losers, lastChance, seventh, semifinal, finalTop, finalBottom };
}

// Breaks every decisive tie of a pool by division seed except the ones kept for testing.
async function settlePoolTiesExcept(poolId, keepSizes) {
    const kept = [];
    const attempted = new Set();
    for (;;) {
        const standings = await call('GET', `/phase-groups/${poolId}/standings`);
        const keys = new Set(kept.map((tie) => tie.key));
        const open = standings.ambiguousTies.map((tie) => ({ ...tie, key: [...tie.playerIds].sort().join(',') })).filter((tie) => !keys.has(tie.key));
        const keepable = open.find((tie) => keepSizes.includes(tie.playerIds.length) && !kept.some((other) => other.playerIds.length === tie.playerIds.length));
        if (keepable) {
            kept.push(keepable);
            continue;
        }
        if (open.length === 0) {
            return kept;
        }
        if (attempted.has(open[0].key)) {
            throw new Error(`Division seed did not separate ${open[0].key} in pool ${poolId}.`);
        }
        attempted.add(open[0].key);
        await call('POST', `/phase-groups/${poolId}/tiebreaks`, { playerIds: open[0].playerIds, algorithm: 'DivisionSeed' });
    }
}

async function buildCases(tournamentId) {
    const division = await call('POST', '/divisions', { name: 'Cases', tournamentId });
    const players = await addPlayers(tournamentId, division.id, handles(12));
    const field = Object.values(players);
    await seedDivision(division.id, field);
    const late = await addPlayers(tournamentId, division.id, handles(2));
    Object.assign(players, late);
    const c = field.map((player) => player.name);
    const [l1, l2] = Object.keys(late);
    const pick = (...names) => names.map((name) => players[name]);

    const matchCases = await phase(division.id, 'Match cases');
    const destinations = await phase(division.id, 'Destinations');
    const poolCases = await phase(division.id, 'Pool cases', 'Unseeded tie');
    const dest = {};
    for (const letter of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I']) {
        dest[letter] = await match(destinations.poolId, `Destination ${letter}`, { rounds: [12] });
    }

    const bestOfFive = await match(matchCases.poolId, 'Bo5 at 2–1', { players: pick(c[0], c[1]), warmUp: 12, rounds: [12, 12, 12], scoring: 'RoundWinner' });
    await play(bestOfFive.id, players, { ...ordered(bestOfFive.countedIds, [[c[0], c[1]], [c[1], c[0]], [c[0], c[1]]]), [bestOfFive.warmUpId]: { [c[0]]: 95.5, [c[1]]: 96.2 } });

    const harmless = await match(matchCases.poolId, 'Tie that changes nothing', { players: pick(c[2], c[3]), rounds: [12, 12] });
    await play(harmless.id, players, { [harmless.countedIds[0]]: { [c[2]]: 98.4, [c[3]]: 95.1 }, [harmless.countedIds[1]]: { [c[3]]: 97.0, [c[2]]: 96.9 } });

    const average = await match(matchCases.poolId, 'Average decides', { players: pick(c[4], c[5], c[6], c[7]), warmUp: 12, rounds: [12, 12] });
    await route('match', average.id, [[1, dest.A.id, 1], [2, dest.B.id, 1]]);
    await play(average.id, players, {
        [average.countedIds[0]]: { [c[4]]: 98.2, [c[5]]: 96.0, [c[6]]: 94.4, [c[7]]: 92.0 },
        [average.countedIds[1]]: { [c[5]]: 97.5, [c[4]]: 95.0, [c[6]]: 94.1, [c[7]]: 93.3 },
        [average.warmUpId]: { [c[4]]: 99.9, [c[5]]: 93.0, [c[6]]: 92.5, [c[7]]: 90.0 },
    });

    const failed = await match(matchCases.poolId, 'Failed throughout', { players: pick(c[8], c[9], c[10], c[11]), rounds: [12, 12] });
    await route('match', failed.id, [[3, dest.C.id, 1]]);
    await play(failed.id, players, {
        [failed.countedIds[0]]: { [c[8]]: 97.3, [c[9]]: 95.8, [c[10]]: -61.2, [c[11]]: -48.9 },
        [failed.countedIds[1]]: { [c[9]]: 96.6, [c[8]]: 96.1, [c[10]]: -55.0, [c[11]]: -70.4 },
    });

    // c8 and c9 tie for 1st–2nd, but both go on to Destination H: only their
    // seats differ, so the match is ready without a tiebreak.
    const sameTarget = await match(matchCases.poolId, 'Tie into the same match', { players: pick(c[8], c[9], c[10], c[11]), rounds: [12, 12] });
    await route('match', sameTarget.id, [[1, dest.H.id, 1], [2, dest.H.id, 2]]);
    await play(sameTarget.id, players, {
        [sameTarget.countedIds[0]]: { [c[8]]: 97.9, [c[9]]: 96.4, [c[10]]: 94.0, [c[11]]: 92.2 },
        [sameTarget.countedIds[1]]: { [c[9]]: 98.1, [c[8]]: 95.7, [c[10]]: 93.6, [c[11]]: 91.0 },
    });

    const missingWarmUp = await match(matchCases.poolId, 'Warm-up not played by all', { players: pick(c[0], c[1], c[2], c[3]), warmUp: 12, rounds: [12, 12] });
    await play(missingWarmUp.id, players, { ...ordered(missingWarmUp.countedIds, [[c[0], c[1], c[2], c[3]], [c[0], c[2], c[1], c[3]]]), [missingWarmUp.warmUpId]: { [c[0]]: 96.0, [c[1]]: 95.2 } });

    // c4 and c5 tie on 10 points; turning round 1 into a warm-up breaks the tie
    // and must invalidate the average tiebreak already settling it.
    const toggle = await match(matchCases.poolId, 'Turn round 1 into a warm-up', { players: pick(c[4], c[5], c[6], c[7]), rounds: [12, 12, 12] });
    await route('match', toggle.id, [[1, dest.A.id, 2], [2, dest.B.id, 2]]);
    await play(toggle.id, players, toggleScores(toggle.countedIds, c));
    await call('POST', `/matches/${toggle.id}/tiebreaks`, { playerIds: [players[c[4]].playerId, players[c[5]].playerId], algorithm: 'MatchAveragePercentage' });

    // Pools of two one-song matches whose winners tie on points; 1st and 2nd go
    // to the targets given, so the tie blocks only when they are different.
    const twoMatchPool = async (poolId, [winnerOne, loserOne, winnerTwo, loserTwo], [firstTarget, secondTarget]) => {
        const first = await match(poolId, `${winnerOne} v ${loserOne}`, { players: pick(winnerOne, loserOne), rounds: [12] });
        const second = await match(poolId, `${winnerTwo} v ${loserTwo}`, { players: pick(winnerTwo, loserTwo), rounds: [12] });
        await route('phase_group', poolId, [[1, firstTarget.id, 1], [2, secondTarget.id, firstTarget === secondTarget ? 2 : 1]]);
        await play(first.id, players, { [first.countedIds[0]]: { [winnerOne]: 97.0, [loserOne]: 94.0 } });
        await play(second.id, players, { [second.countedIds[0]]: { [winnerTwo]: 96.5, [loserTwo]: 93.5 } });
        await commit(first.id);
        await commit(second.id);

        return [first, second];
    };

    const unseededPool = poolCases.poolId;
    await twoMatchPool(unseededPool, [l1, c[8], l2, c[9]], [dest.D, dest.I]);

    const reopenPool = await pool(poolCases.id, 'Reopen me');
    const reopenMatches = await twoMatchPool(reopenPool, [c[0], c[2], c[1], c[3]], [dest.E, dest.G]);
    await call('POST', `/phase-groups/${reopenPool}/tiebreaks`, { playerIds: [players[c[0]].playerId, players[c[1]].playerId], algorithm: 'DivisionSeed' });

    // Both winners go into Destination F, so the pool advances without a tiebreak.
    const blockedPool = await pool(poolCases.id, 'Reopen blocked');
    const blockedMatches = await twoMatchPool(blockedPool, [c[4], c[6], c[5], c[7]], [dest.F, dest.F]);
    await play(dest.F.id, players, { [dest.F.countedIds[0]]: { [c[4]]: 95.0, [c[5]]: 96.0 } });
    await commit(dest.F.id);

    return { division, late: [l1, l2], reopenMatches, blockedMatches };
}

async function main() {
    const username = process.env.INITIAL_ADMIN_USERNAME ?? 'admin';
    const password = process.env.INITIAL_ADMIN_PASSWORD;
    if (!password) {
        throw new Error('Set INITIAL_ADMIN_PASSWORD (for example with node --env-file=.env).');
    }
    token = (await call('POST', '/auth/login', { username, password })).access_token;

    const existing = await call('GET', '/tournaments/public');
    if (existing.some((tournament) => tournament.name === NAME)) {
        console.log(`"${NAME}" already exists; delete it or set VOLT_TOURNAMENT_NAME to build another.`);
        return;
    }

    const tournament = await call('POST', '/tournaments', { name: NAME });
    await createSongs(tournament.id);

    const master = await buildMaster(tournament.id);

    const elite = await buildLeaderboardDivision(tournament.id, 'Elite', 24, {
        groupWarmUp: 11,
        group: [11, 12, 12],
        waterfallWarmUp: 11,
        waterfall: (low, isLast) => (isLast ? [12] : [11]),
        reverseWarmUp: 11,
        reverse: [12],
        semifinal: 12,
        final: 13,
    });
    for (const group of elite.groups) {
        await play(group.id, elite.players, simulate([group.warmUpId, ...group.countedIds], group.members, 11));
        await commit(group.id);
    }
    const eliteKept = await settlePoolTiesExcept(elite.roundOne.poolId, [2, 3]);

    const open = await buildLeaderboardDivision(tournament.id, 'Open', 32, {
        groupWarmUp: 8,
        group: [8, 9, 9],
        waterfallWarmUp: 8,
        waterfall: (low) => (low >= 20 ? [8] : [9]),
        reverseWarmUp: 9,
        reverse: [9],
        semifinal: 10,
        final: 11,
    });
    for (const group of open.groups) {
        await play(group.id, open.players, simulate([group.warmUpId, ...group.countedIds], group.members, 8));
    }

    const cases = await buildCases(tournament.id);

    await schedule(tournament.id, 'Cab 1', elite.waterfall.slice(0, 3).map((entry) => entry.id));
    await schedule(tournament.id, 'Cab 2', [master.lastChance.id, master.seventh.id, master.semifinal.id]);

    const nameOf = (players, ids) => ids.map((id) => Object.values(players).find((player) => player.playerId === id)?.name ?? id).join(', ');
    const { s5, s7 } = master.names;
    console.log(`Created "${NAME}" (tournament ${tournament.id}).`);
    console.log('');
    console.log('Master — Day 1 played to the Loser Bracket.');
    console.log(`  Loser Bracket: ${s5} and ${s7} tie for 2nd–3rd with identical averages; ${s7}'s 99.90 warm-up must not count.`);
    console.log('    Try Automatic → Match average (leaves the tie), then Division seed; or a song tiebreak.');
    console.log('  Final 1st–2nd is Bo5 under RoundWinner: add rounds as players pick.');
    console.log('');
    console.log('Elite — Round 1 committed, the leaderboard pool is held by ties; seeding is locked.');
    for (const tie of eliteKept) {
        console.log(`  Places ${tie.fromPlacement}–${tie.toPlacement}: ${nameOf(elite.players, tie.playerIds)}${tie.playerIds.length > 2 ? ' (try By hand in two steps)' : ' (try Automatic → Division seed)'}.`);
    }
    if (eliteKept.length < 2) {
        console.log('  Only the ties listed above occurred with this data.');
    }
    console.log('  Every other decisive tie was settled by Division seed: the pool view shows those columns.');
    console.log('  Once the ties are broken the pool advances into the Waterfall and Reverse Waterfall.');
    console.log('');
    console.log('Open — all eight groups scored, none committed; seeding still editable.');
    console.log('  Reorder the seeding, commit one group and watch the lock; commit all eight to resolve the pool.');
    console.log('');
    console.log('Cases');
    console.log('  Bo5 at 2–1: RoundWinner already offers Commit at 2–1; add a fourth round before committing.');
    console.log('  Tie that changes nothing: 3–3 on points, no routes, ordered by average without blocking.');
    console.log('  Average decides: 1st–2nd lead apart; Match average wins it; the 99.90 warm-up must not count.');
    console.log('  Failed throughout: two players failed every song, tie for 3rd–4th; Match average cannot help, Division seed can.');
    console.log('  Tie into the same match: 1st–2nd tied, both go to Destination H; ready to commit, ordered by average.');
    console.log('  Warm-up not played by all: ready to commit with two warm-up scores missing.');
    console.log('  Turn round 1 into a warm-up: tie settled by Match average; uncount round 1 and the attempt is invalidated.');
    console.log(`  Pool cases / Unseeded tie: ${cases.late.join(' and ')} have no seed; Division seed cannot separate them.`);
    console.log('  Pool cases / Reopen me: winners tied for Destinations E and G, split by seed and advanced; reopen one of its matches.');
    console.log('  Pool cases / Reopen blocked: winners tied into Destination F, advanced with no tiebreak, F committed; reopening must be refused.');
    console.log('');
    console.log('Schedules: Cab 1 waits on the Elite pool tie, Cab 2 on the Master Loser Bracket tie.');
}

main().catch((error) => {
    console.error(error.message ?? error);
    process.exitCode = 1;
});
