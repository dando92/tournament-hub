import { Injectable } from '@nestjs/common';
import { Player, Score, Song } from '@tournament-hub/persistence';

import { MatchAggregate, MatchPoolState } from '@match/match.aggregate';
import { MatchStore } from '@match/match.store';
import { assertAlgorithmApplies } from '@tournament/competition/placement/tiebreak-algorithms';
import { ScheduleRunner } from '@tournament/competition/schedule/schedule.runner';
import { UiUpdatePublisher } from '@tournament/shared/ui-update.publisher';

export type TiebreakScoreInput = {
    percentage: number;
    isFailed: boolean;
    scoreId?: number;
};

export type CreateTiebreakInput = {
    playerIds: number[];
    songId?: number;
    algorithm?: string;
};

// A match attempt leaves the match ready to commit.
@Injectable()
export class MatchTiebreakCommands {
    constructor(
        private readonly store: MatchStore,
        private readonly controlRoom: ScheduleRunner,
        private readonly publisher: UiUpdatePublisher,
    ) {}

    async create(matchId: number, input: CreateTiebreakInput): Promise<number> {
        const algorithm = input.algorithm ? assertAlgorithmApplies(input.algorithm, 'match') : null;
        const players = await this.store.loadPlayers(input.playerIds);
        const song = input.songId ? (await this.store.loadSongs([input.songId]))[0] : null;
        const match = await this.store.loadOrFail(matchId);
        const before = match.poolState;
        const tiebreak = match.addTiebreak({ song, algorithm }, input.playerIds.map((playerId) => players.get(playerId)));
        await this.save(match, before);

        return tiebreak.id;
    }

    async remove(matchId: number, tiebreakId: number): Promise<void> {
        await this.edit(matchId, (match) => match.removeTiebreak(tiebreakId));
    }

    async upsertPoints(matchId: number, tiebreakId: number, playerId: number, points: number): Promise<void> {
        await this.edit(matchId, (match) => match.upsertTiebreakPoints(tiebreakId, playerId, points));
    }

    async clearStanding(matchId: number, tiebreakId: number, playerId: number): Promise<void> {
        await this.edit(matchId, (match) => match.clearTiebreakStanding(tiebreakId, playerId));
    }

    async upsertScore(matchId: number, tiebreakId: number, playerId: number, input: TiebreakScoreInput): Promise<void> {
        const match = await this.store.loadOrFail(matchId);
        const before = match.poolState;
        match.assertEditable();
        const player = await this.store.loadPlayer(playerId);
        const score = input.scoreId
            ? await this.store.loadAssignableTiebreakScore(input.scoreId, tiebreakId, playerId)
            : this.draftScore(player, match.tiebreakSongOf(tiebreakId), input);
        match.upsertTiebreakScore(tiebreakId, player, score);

        await this.save(match, before);
    }

    private async edit(matchId: number, change: (match: MatchAggregate) => void): Promise<void> {
        const match = await this.store.loadOrFail(matchId);
        const before = match.poolState;
        match.assertEditable();
        change(match);
        await this.save(match, before);
    }

    private async save(match: MatchAggregate, before: MatchPoolState): Promise<void> {
        await this.store.save(match);

        const after = match.poolState;
        if (after.completed !== before.completed || after.awaitingCommit !== before.awaitingCommit) {
            await this.controlRoom.recalculateForMatch(match.id);
        }
        await this.publisher.emitMatchUpdate(match.address);
        if (after.awaitingCommit !== before.awaitingCommit || after.awaitingResolution !== before.awaitingResolution) {
            await this.publisher.emitPhaseGroupUpdate(match.address);
        }
    }

    private draftScore(player: Player, song: Song, input: TiebreakScoreInput): Score {
        const score = new Score();
        score.player = player;
        score.song = song;
        score.percentage = input.percentage;
        score.isFailed = input.isFailed;

        return score;
    }
}
