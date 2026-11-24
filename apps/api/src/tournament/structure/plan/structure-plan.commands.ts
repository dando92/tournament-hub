import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { PlanNode, StructurePlan, StructurePlanAppliedDto } from '@tournament-hub/contracts';

import { normalizePlayerName } from '@tournament/catalog/player.store';
import { MatchCommands } from '@tournament/competition/match/match.commands';
import { ParticipantsCommands } from '@tournament/registration/participants.commands';
import { DivisionCommands } from '@tournament/structure/division/division.commands';
import { StructurePlanStore } from '@tournament/structure/plan/structure-plan.store';
import { orderedForWriting, validateStructurePlan } from '@tournament/structure/plan/structure-plan.validation';
import { StructureVersionStore } from '@tournament/structure/structure-version.store';
import { UiUpdatePublisher } from '@tournament/shared/ui-update.publisher';

const WRITABLE_KINDS = ['division', 'phase', 'phaseGroup', 'match'];

@Injectable()
export class StructurePlanCommands {
    constructor(
        private readonly store: StructurePlanStore,
        private readonly versions: StructureVersionStore,
        private readonly publisher: UiUpdatePublisher,
        private readonly participants: ParticipantsCommands,
        private readonly divisions: DivisionCommands,
        private readonly matches: MatchCommands,
    ) {}

    async apply(tournamentId: number, plan: StructurePlan): Promise<StructurePlanAppliedDto> {
        if (plan.tournamentId !== tournamentId) {
            throw new BadRequestException('The plan was computed for another tournament.');
        }

        const unsupported = plan.nodes.filter((node) => !WRITABLE_KINDS.includes(node.kind) && node.action !== 'skip');
        if (unsupported.length > 0) {
            throw new BadRequestException(
                `A plan applied here carries structure only. It also carries ${[...new Set(unsupported.map((node) => node.kind))].join(', ')}.`,
            );
        }

        const errors = validateStructurePlan(plan);
        const ordering = orderedForWriting(plan);
        const reasons = [...errors, ...ordering.errors];
        if (reasons.length > 0) {
            throw new BadRequestException(reasons);
        }

        await this.assertBasisIsCurrent(plan);

        const applied = await this.store.apply(tournamentId, plan, ordering.nodes);

        await this.publisher.emitTournamentUpdate(tournamentId);

        return { tournamentId, rowIdByLocalId: applied.rowIdByLocalId };
    }

    // Not atomic: the structure is written in one transaction, then players,
    // seeding and seats go through their own commands, as the Start.gg import does.
    async import(tournamentId: number, plan: StructurePlan): Promise<StructurePlanAppliedDto> {
        const entrants = plan.nodes.filter((node) => node.kind === 'entrant');
        const reasons = [...validateStructurePlan(plan), ...this.importErrors(plan, entrants)];
        if (reasons.length > 0) {
            throw new BadRequestException(reasons);
        }

        const structure = { ...plan, nodes: plan.nodes.filter((node) => WRITABLE_KINDS.includes(node.kind)) };
        const { rowIdByLocalId } = await this.apply(tournamentId, structure);

        for (const divisionLocalId of new Set(entrants.map((entrant) => entrant.parentLocalId!))) {
            const divisionId = rowIdByLocalId[divisionLocalId];
            const seeded = entrants
                .filter((entrant) => entrant.parentLocalId === divisionLocalId)
                .sort((a, b) => (a.seedNum ?? Infinity) - (b.seedNum ?? Infinity));
            const { entrants: admitted } = await this.participants.addPlayersToDivision(seeded.map((entrant) => entrant.name), divisionId);
            const entrantIdByName = new Map(admitted.map((entrant) => [normalizePlayerName(entrant.name), entrant.id]));
            for (const entrant of seeded) {
                rowIdByLocalId[entrant.localId] = entrantIdByName.get(normalizePlayerName(entrant.name))!;
            }

            const seedOrder = seeded.filter((entrant) => entrant.seedNum != null).map((entrant) => rowIdByLocalId[entrant.localId]);
            await this.divisions.updateSeeding(divisionId, seedOrder);
        }

        for (const match of plan.nodes.filter((node) => node.kind === 'match' && node.entrantLocalIds?.length)) {
            await this.matches.update(rowIdByLocalId[match.localId], { entrantIds: match.entrantLocalIds!.map((localId) => rowIdByLocalId[localId]) });
        }

        return { tournamentId, rowIdByLocalId };
    }

    private importErrors(plan: StructurePlan, entrants: PlanNode[]): string[] {
        const errors: string[] = [];
        const kindOf = new Map(plan.nodes.map((node) => [node.localId, node.kind]));
        const names = new Map<string, string>();

        for (const node of plan.nodes) {
            if (node.action !== 'create') {
                errors.push(`${node.localId} must be created: an import writes a new structure.`);
            }
            if (!WRITABLE_KINDS.includes(node.kind) && node.kind !== 'entrant') {
                errors.push(`${node.localId} is a ${node.kind}; an import names its players on entrants.`);
            }
            for (const localId of node.entrantLocalIds ?? []) {
                if (kindOf.get(localId) !== 'entrant') {
                    errors.push(`${node.localId} seats ${localId}, which is not an entrant of the plan.`);
                }
            }
        }

        for (const entrant of entrants) {
            const key = `${entrant.parentLocalId}#${normalizePlayerName(entrant.name)}`;
            if (names.has(key)) {
                errors.push(`${entrant.localId} and ${names.get(key)} are the same player in one division.`);
            }
            names.set(key, entrant.localId);
        }

        return errors;
    }

    private async assertBasisIsCurrent(plan: StructurePlan): Promise<void> {
        if (plan.basedOn.length === 0) {
            return;
        }

        const current = await this.versions.versionsOf(plan.basedOn.map((basis) => basis.divisionId));
        const moved = plan.basedOn.filter((basis) => current.get(basis.divisionId) !== basis.structureVersion);
        if (moved.length === 0) {
            return;
        }

        throw new ConflictException(
            `The structure changed while this plan was open: ${moved
                .map((basis) => `division ${basis.divisionId}`)
                .join(', ')}. Read it again and rebuild the plan.`,
        );
    }
}
