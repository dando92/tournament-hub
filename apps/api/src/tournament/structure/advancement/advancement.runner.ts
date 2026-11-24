import { Inject, Injectable } from '@nestjs/common';
import { AdvancementRule, Entrant } from '@tournament-hub/persistence';
import { ScoringSystemProvider } from '@tournament-hub/scoring';

import { MatchAggregate } from '@match/match.aggregate';
import { MatchStore } from '@match/match.store';
import { UiUpdatePublisher } from '@tournament/shared/ui-update.publisher';
import { AdvancementRuleStore } from './advancement-rule.store';
import { PhaseGroupStore } from '@tournament/structure/phase-group/phase-group.store';
import { ScheduleRunner } from '@tournament/competition/schedule/schedule.runner';

type PoolPlacement = {
    rule: AdvancementRule;
    entrant: Entrant;
};

@Injectable()
export class AdvancementRunner {
    constructor(
        @Inject()
        private readonly matches: MatchStore,
        @Inject()
        private readonly advancementRules: AdvancementRuleStore,
        @Inject()
        private readonly phaseGroups: PhaseGroupStore,
        @Inject()
        private readonly publisher: UiUpdatePublisher,
        @Inject()
        private readonly scoringSystems: ScoringSystemProvider,
        private readonly controlRoom: ScheduleRunner,
    ) {}

    async advanceFromMatch(match: MatchAggregate): Promise<void> {
        await this.applyRules('match', match.id, match.entrantsByPlacement(), 'place');
        await this.resolvePool(match.phaseGroupId);
    }

    async revertFromMatch(match: MatchAggregate): Promise<void> {
        await this.applyRules('match', match.id, match.entrantsByPlacement(), 'remove');
        await this.reopenPool(match.phaseGroupId);
    }

    // Its matches stay committed, so the pool lands back on the tie its
    // invalidated tiebreaks had settled and waits for a new attempt.
    async reopenPoolResult(phaseGroupId: number): Promise<void> {
        await this.reopenPool(phaseGroupId);
        await this.resolvePool(phaseGroupId);
    }

    // Freezes and advances a pool whose result is ready; a pool held by a tie
    // records it and waits for a pool tiebreak.
    async resolvePool(phaseGroupId: number): Promise<void> {
        if (!phaseGroupId) {
            return;
        }

        const phaseGroup = await this.phaseGroups.load(phaseGroupId);
        if (!phaseGroup || phaseGroup.isFrozen) {
            return;
        }

        const before = phaseGroup.state;
        if (phaseGroup.resolve()) {
            const advanced = await this.applyRules('phase_group', phaseGroupId, phaseGroup.placements, 'place');
            phaseGroup.markAdvanced(advanced.map((entrant) => entrant.id));
        } else if (phaseGroup.state === before) {
            return;
        }

        await this.phaseGroups.save(phaseGroup);
        await this.publisher.emitPhaseGroupUpdate(phaseGroup.address);
        await this.controlRoom.recalculateForPhaseGroup(phaseGroupId);
    }

    private async reopenPool(phaseGroupId: number): Promise<void> {
        if (!phaseGroupId) {
            return;
        }

        const phaseGroup = await this.phaseGroups.load(phaseGroupId);
        if (!phaseGroup) {
            return;
        }

        if (phaseGroup.isFrozen) {
            await this.applyRules('phase_group', phaseGroupId, phaseGroup.placements, 'remove');
            phaseGroup.markAdvanced([]);
        }
        phaseGroup.reopen();

        await this.phaseGroups.save(phaseGroup);
        await this.publisher.emitPhaseGroupUpdate(phaseGroup.address);
        await this.controlRoom.recalculateForPhaseGroup(phaseGroupId);
    }

    private async applyRules(
        sourceKind: 'match' | 'phase_group',
        sourceId: number,
        placements: Entrant[],
        direction: 'place' | 'remove',
    ): Promise<Entrant[]> {
        const rules = await this.advancementRules.findBySource(sourceKind, sourceId);
        const moved: Entrant[] = [];
        const byPool = new Map<number, PoolPlacement[]>();

        for (const rule of rules) {
            const entrant = placements[rule.sourcePlacement - 1];
            if (!entrant) continue;
            moved.push(entrant);

            if (rule.targetKind === 'match') {
                await this.writeTargetMatch(rule, entrant, direction);
            }
            if (rule.targetKind === 'phase_group') {
                byPool.set(rule.targetId, [...(byPool.get(rule.targetId) ?? []), { rule, entrant }]);
            }
        }

        for (const [phaseGroupId, placementsInPool] of byPool) {
            await this.writeTargetPool(phaseGroupId, placementsInPool, direction);
        }

        return moved;
    }

    private async writeTargetMatch(rule: AdvancementRule, entrant: Entrant, direction: 'place' | 'remove'): Promise<void> {
        const target = await this.matches.load(rule.targetId);
        if (!target) return;

        if (direction === 'place') target.placeEntrant(entrant, rule.targetSlot, this.scoringSystems);
        else if (!target.removeEntrant(entrant.id, this.scoringSystems)) return;

        await this.matches.save(target);
        await this.controlRoom.recalculateForMatch(target.id);
        await this.publisher.emitMatchUpdate(target.address);
        await this.publisher.emitPhaseGroupUpdate(target.address);
    }

    private async writeTargetPool(phaseGroupId: number, placements: PoolPlacement[], direction: 'place' | 'remove'): Promise<void> {
        const phaseGroup = await this.phaseGroups.load(phaseGroupId);
        if (!phaseGroup) return;

        for (const { rule, entrant } of placements) {
            if (direction === 'place') phaseGroup.place({ entrant, slot: rule.targetSlot, sourceAdvancementRuleId: rule.id });
            else phaseGroup.release(entrant.id);
        }

        await this.phaseGroups.save(phaseGroup);
        await this.publisher.emitPhaseGroupUpdate(phaseGroup.address);
    }
}
