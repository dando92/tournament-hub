import { Injectable } from '@nestjs/common';
import { Player, Score, Song } from '@tournament-hub/persistence';

import { MatchAggregate, MatchPoolState } from '@match/match.aggregate';
import { MatchStore } from '@match/match.store';
import { assertAlgorithmApplies } from '@tournament/competition/placement/tiebreak-algorithms';
import { ScheduleRunner } from '@tournament/competition/schedule/schedule.runner';
import { UiUpdatePublisher } from '@tournament/shared/ui-update.publisher';
import { AdvancementRunner } from '@tournament/structure/advancement/advancement.runner';
import { PhaseGroupAggregate } from '@tournament/structure/phase-group/phase-group.aggregate';
import { PhaseGroupStore } from '@tournament/structure/phase-group/phase-group.store';

export type TiebreakOwner = { kind: 'match' | 'phase_group'; id: number };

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

// One entry point for the attempts of both owners. A match attempt leaves the
// match ready to commit; a pool attempt re-resolves the pool and advances it
// within the same request.
@Injectable()
export class TiebreakCommands {
    constructor(
        private readonly matches: MatchStore,
        private readonly phaseGroups: PhaseGroupStore,
        private readonly advancement: AdvancementRunner,
        private readonly controlRoom: ScheduleRunner,
        private readonly publisher: UiUpdatePublisher,
    ) {}

    async create(owner: TiebreakOwner, input: CreateTiebreakInput): Promise<number> {
        const algorithm = input.algorithm ? assertAlgorithmApplies(input.algorithm, owner.kind) : null;
        const players = await this.matches.loadPlayers(input.playerIds);
        const tied = input.playerIds.map((playerId) => players.get(playerId));

        if (owner.kind === 'phase_group') {
            const pool = await this.phaseGroups.loadOrFail(owner.id);
            const tiebreak = pool.addTiebreak(algorithm, tied);
            await this.savePool(pool);

            return tiebreak.id;
        }

        const song = input.songId ? (await this.matches.loadSongs([input.songId]))[0] : null;
        const match = await this.matches.loadOrFail(owner.id);
        const before = match.poolState;
        const tiebreak = match.addTiebreak({ song, algorithm }, tied);
        await this.saveMatch(match, before);

        return tiebreak.id;
    }

    async remove(owner: TiebreakOwner, tiebreakId: number): Promise<void> {
        await this.edit(owner, (holder) => holder.removeTiebreak(tiebreakId));
    }

    async upsertPoints(owner: TiebreakOwner, tiebreakId: number, playerId: number, points: number): Promise<void> {
        await this.edit(owner, (holder) => holder.upsertTiebreakPoints(tiebreakId, playerId, points));
    }

    async clearStanding(owner: TiebreakOwner, tiebreakId: number, playerId: number): Promise<void> {
        await this.edit(owner, (holder) => holder.clearTiebreakStanding(tiebreakId, playerId));
    }

    async upsertScore(matchId: number, tiebreakId: number, playerId: number, input: TiebreakScoreInput): Promise<void> {
        const match = await this.matches.loadOrFail(matchId);
        const before = match.poolState;
        match.assertEditable();
        const player = await this.matches.loadPlayer(playerId);
        const score = input.scoreId
            ? await this.matches.loadAssignableTiebreakScore(input.scoreId, tiebreakId, playerId)
            : this.draftScore(player, match.tiebreakSongOf(tiebreakId), input);
        match.upsertTiebreakScore(tiebreakId, player, score);

        await this.saveMatch(match, before);
    }

    private async edit(owner: TiebreakOwner, change: (holder: MatchAggregate | PhaseGroupAggregate) => void): Promise<void> {
        if (owner.kind === 'phase_group') {
            const pool = await this.phaseGroups.loadOrFail(owner.id);
            change(pool);
            await this.savePool(pool);

            return;
        }

        const match = await this.matches.loadOrFail(owner.id);
        const before = match.poolState;
        match.assertEditable();
        change(match);
        await this.saveMatch(match, before);
    }

    private async savePool(pool: PhaseGroupAggregate): Promise<void> {
        await this.phaseGroups.save(pool);
        await this.publisher.emitPhaseGroupUpdate(pool.address);
        await this.advancement.resolvePool(pool.id);
    }

    private async saveMatch(match: MatchAggregate, before: MatchPoolState): Promise<void> {
        await this.matches.save(match);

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
