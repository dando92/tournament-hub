import { Injectable, NotFoundException } from '@nestjs/common';

import { PlayerStore } from '@tournament/catalog/player.store';
import { assertAlgorithmApplies } from '@tournament/competition/placement/tiebreak-algorithms';
import { UiUpdatePublisher } from '@tournament/shared/ui-update.publisher';
import { AdvancementRunner } from '@tournament/structure/advancement/advancement.runner';
import { PhaseGroupAggregate } from '@tournament/structure/phase-group/phase-group.aggregate';
import { PhaseGroupStore } from '@tournament/structure/phase-group/phase-group.store';

// A pool attempt re-resolves the pool and advances it within the same request.
@Injectable()
export class PoolTiebreakCommands {
    constructor(
        private readonly store: PhaseGroupStore,
        private readonly players: PlayerStore,
        private readonly advancement: AdvancementRunner,
        private readonly publisher: UiUpdatePublisher,
    ) {}

    async create(phaseGroupId: number, playerIds: number[], requested?: string): Promise<number> {
        const algorithm = requested ? assertAlgorithmApplies(requested, 'phase_group') : null;
        const players = await this.players.byIds(playerIds);
        const missing = playerIds.find((playerId) => !players.has(playerId));
        if (missing) {
            throw new NotFoundException(`Player with id ${missing} not found`);
        }

        const pool = await this.store.loadOrFail(phaseGroupId);
        const tiebreak = pool.addTiebreak(algorithm, playerIds.map((playerId) => players.get(playerId)));
        await this.save(pool);

        return tiebreak.id;
    }

    async remove(phaseGroupId: number, tiebreakId: number): Promise<void> {
        const pool = await this.store.loadOrFail(phaseGroupId);
        pool.removeTiebreak(tiebreakId);
        await this.save(pool);
    }

    async upsertPoints(phaseGroupId: number, tiebreakId: number, playerId: number, points: number): Promise<void> {
        const pool = await this.store.loadOrFail(phaseGroupId);
        pool.upsertTiebreakPoints(tiebreakId, playerId, points);
        await this.save(pool);
    }

    async clearStanding(phaseGroupId: number, tiebreakId: number, playerId: number): Promise<void> {
        const pool = await this.store.loadOrFail(phaseGroupId);
        pool.clearTiebreakStanding(tiebreakId, playerId);
        await this.save(pool);
    }

    private async save(pool: PhaseGroupAggregate): Promise<void> {
        await this.store.save(pool);
        await this.publisher.emitPhaseGroupUpdate(pool.address);
        await this.advancement.resolvePool(pool.id);
    }
}
