import { BadRequestException } from '@nestjs/common';
import { AdvancementRule, Entrant, Phase, PhaseGroup, PhaseGroupEntrant, PhaseGroupState, Player, Tiebreak } from '@tournament-hub/persistence';
import type { MatchResultStateDto, TiebreakAlgorithm } from '@tournament-hub/contracts';

import { PlacementPointEntry, placementStatus, resolvePlacements } from '@tournament/competition/placement/placement.resolver';
import { computeTiebreakValues } from '@tournament/competition/placement/tiebreak-algorithms';
import { attemptInputs, attemptOf, clearAttemptStanding, invalidateAttempts, openAttempt, stateAttemptValue } from '@tournament/competition/placement/tiebreak-attempts';

export type PhaseGroupAddress = {
    tournamentId: number;
    divisionId: number;
    phaseId: number;
    phaseGroupId: number;
};

export type PhaseAddress = {
    tournamentId: number;
    divisionId: number;
    phaseId: number;
};

export type PhaseGroupDetails = {
    name?: string;
    displayIdentifier?: string | null;
    bracketType?: string | null;
    state?: string;
};

export type Placement = {
    entrant: Entrant;
    slot?: number | null;
    sourceAdvancementRuleId?: number | null;
};

const DEFAULT_IDENTIFIER = 'Pool';
const STATES: PhaseGroupState[] = ['pending', 'active', 'completed'];

export type PhaseGroupRemovals = {
    seatIds: number[];
    tiebreakIds: number[];
};

export class PhaseGroupAggregate {
    private readonly removedSeatIds: number[] = [];
    private readonly removedTiebreakIds: number[] = [];

    private constructor(
        private readonly phaseGroup: PhaseGroup,
        private readonly advancementRules: AdvancementRule[] = [],
    ) {}

    static of(phaseGroup: PhaseGroup, advancementRules: AdvancementRule[] = []): PhaseGroupAggregate {
        return new PhaseGroupAggregate(phaseGroup, advancementRules);
    }

    static create(details: PhaseGroupDetails, phase: Phase): PhaseGroupAggregate {
        const displayIdentifier = details.displayIdentifier?.trim() || PhaseGroupAggregate.nextIdentifier(phase);

        const phaseGroup = new PhaseGroup();
        phaseGroup.name = details.name?.trim() || displayIdentifier;
        phaseGroup.displayIdentifier = displayIdentifier;
        phaseGroup.bracketType = details.bracketType ?? null;
        phaseGroup.state = 'pending';
        phaseGroup.phase = phase;
        phaseGroup.entrants = [];
        phaseGroup.matches = [];
        phaseGroup.tiebreaks = [];
        phaseGroup.result = null;

        return new PhaseGroupAggregate(phaseGroup);
    }

    get id(): number {
        return this.phaseGroup.id;
    }

    get entity(): PhaseGroup {
        return this.phaseGroup;
    }

    get address(): PhaseGroupAddress {
        return { ...this.phaseAddress, phaseGroupId: this.phaseGroup.id };
    }

    get phaseAddress(): PhaseAddress {
        const phase = this.phaseGroup.phase;

        return {
            tournamentId: phase?.division?.tournament?.id,
            divisionId: phase?.division?.id,
            phaseId: phase?.id,
        };
    }

    get removals(): PhaseGroupRemovals {
        return { seatIds: [...this.removedSeatIds], tiebreakIds: [...this.removedTiebreakIds] };
    }

    get state(): PhaseGroupState {
        return this.phaseGroup.state;
    }

    get isDecided(): boolean {
        const matches = this.phaseGroup.matches ?? [];

        return matches.length > 0 && matches.every((match) => Boolean(match.matchResult));
    }

    get isFrozen(): boolean {
        return Boolean(this.phaseGroup.result);
    }

    get tiebreaks(): Tiebreak[] {
        return this.phaseGroup.tiebreaks ?? [];
    }

    get isDecidedByTiebreak(): boolean {
        return this.isFrozen && this.tiebreaks.some((tiebreak) => !tiebreak.invalidated);
    }

    get resultState(): MatchResultStateDto {
        if (this.phaseGroup.result) {
            return { status: 'completed', entries: this.phaseGroup.result, ambiguousTies: [] };
        }

        const points = this.pointEntries();
        if (!points) {
            return { status: 'incomplete', entries: [], ambiguousTies: [] };
        }

        const rules = this.advancementRules.filter((rule) => rule.sourceKind === 'phase_group' && rule.sourceId === this.phaseGroup.id);
        const resolution = resolvePlacements(points, attemptInputs(this.tiebreaks), rules);

        return { status: placementStatus(resolution), ...resolution };
    }

    // Entrants in placement order: the frozen result once there is one.
    get placements(): Entrant[] {
        const entrantByPlayer = new Map(this.matchEntrants().map((entrant) => [entrant.participants?.[0]?.player?.id, entrant]));

        return this.resultState.entries.map((entry) => entrantByPlayer.get(entry.playerId)).filter((entrant): entrant is Entrant => Boolean(entrant));
    }

    describe(details: PhaseGroupDetails): void {
        if (details.name !== undefined) this.phaseGroup.name = details.name;
        if (details.displayIdentifier !== undefined) this.phaseGroup.displayIdentifier = details.displayIdentifier;
        if (details.bracketType !== undefined) this.phaseGroup.bracketType = details.bracketType;
        if (details.state !== undefined && STATES.includes(details.state as PhaseGroupState)) {
            this.phaseGroup.state = details.state as PhaseGroupState;
        }
    }

    seat(entrants: Entrant[]): void {
        const seatsByEntrantId = new Map((this.phaseGroup.entrants ?? []).map((seat) => [seat.entrant.id, seat]));

        this.phaseGroup.entrants = entrants.map((entrant, index) => {
            const seat = seatsByEntrantId.get(entrant.id) ?? this.newSeat(entrant);
            seatsByEntrantId.delete(entrant.id);
            seat.seedNum = index + 1;
            seat.slot = index + 1;
            seat.status = 'active';

            return seat;
        });

        for (const seat of seatsByEntrantId.values()) this.drop(seat);
    }

    place(placement: Placement): void {
        const seats = this.phaseGroup.entrants ?? [];
        let seat = seats.find((candidate) => candidate.entrant.id === placement.entrant.id);
        if (!seat) {
            seat = this.newSeat(placement.entrant);
            this.phaseGroup.entrants = [...seats, seat];
        }

        const slot = placement.slot ?? seat.slot ?? this.nextSlot();
        seat.slot = slot;
        seat.seedNum = slot;
        seat.status = 'active';
        if (placement.sourceAdvancementRuleId) {
            seat.sourceAdvancementRule = { id: placement.sourceAdvancementRuleId } as PhaseGroupEntrant['sourceAdvancementRule'];
        }
    }

    release(entrantId: number): void {
        const seat = (this.phaseGroup.entrants ?? []).find((candidate) => candidate.entrant.id === entrantId);
        if (!seat) return;

        this.phaseGroup.entrants = (this.phaseGroup.entrants ?? []).filter((candidate) => candidate !== seat);
        this.drop(seat);
    }

    markAdvanced(entrantIds: number[]): void {
        const advanced = new Set(entrantIds);

        for (const seat of this.phaseGroup.entrants ?? []) {
            if (advanced.has(seat.entrant.id)) seat.status = 'advanced';
            else if (seat.status === 'advanced') seat.status = 'active';
        }
    }

    // Freezes the result when it is ready, or records that a tie holds it.
    resolve(): boolean {
        const { status, entries } = this.resultState;
        if (status === 'ready') {
            this.phaseGroup.result = entries;
            this.phaseGroup.state = 'completed';

            return true;
        }

        this.phaseGroup.state = status === 'tiebreak_required' ? 'tiebreak_required' : this.phaseGroup.state === 'tiebreak_required' ? 'active' : this.phaseGroup.state;

        return false;
    }

    reopen(): void {
        this.phaseGroup.result = null;
        this.phaseGroup.state = 'active';
        invalidateAttempts(this.tiebreaks);
    }

    addTiebreak(algorithm: TiebreakAlgorithm | null, players: Player[]): Tiebreak {
        this.assertOpen();
        const values = algorithm ? computeTiebreakValues(algorithm, players.map((player) => ({ playerId: player.id, averagePercentage: null, seed: this.seedOf(player.id) }))) : undefined;
        const tiebreak = openAttempt(this.tiebreaks, this.resultState.ambiguousTies, players, { song: null, algorithm }, values);
        this.phaseGroup.tiebreaks = [...this.tiebreaks, tiebreak];

        return tiebreak;
    }

    removeTiebreak(tiebreakId: number): void {
        this.assertOpen();
        const tiebreak = this.tiebreakOf(tiebreakId);
        this.phaseGroup.tiebreaks = this.tiebreaks.filter((candidate) => candidate !== tiebreak);
        if (tiebreak.id) {
            this.removedTiebreakIds.push(tiebreak.id);
        }
    }

    upsertTiebreakPoints(tiebreakId: number, playerId: number, points: number): void {
        this.assertOpen();
        stateAttemptValue(this.tiebreakOf(tiebreakId), playerId, points);
    }

    clearTiebreakStanding(tiebreakId: number, playerId: number): void {
        this.assertOpen();
        clearAttemptStanding(this.tiebreakOf(tiebreakId), playerId);
    }

    settle(): void {
        this.removedSeatIds.length = 0;
        this.removedTiebreakIds.length = 0;
    }

    private assertOpen(): void {
        if (this.isFrozen) {
            throw new BadRequestException(`Pool ${this.phaseGroup.id} is completed; reopen one of its matches to change its result`);
        }
    }

    private tiebreakOf(tiebreakId: number): Tiebreak {
        return attemptOf(this.tiebreaks, tiebreakId, `pool ${this.phaseGroup.id}`);
    }

    private matchEntrants(): Entrant[] {
        const byId = new Map((this.phaseGroup.matches ?? []).flatMap((match) => match.entrants ?? []).map((entrant) => [entrant.id, entrant]));

        return [...byId.values()];
    }

    private seedOf(playerId: number): number | null {
        return this.matchEntrants().find((entrant) => entrant.participants?.[0]?.player?.id === playerId)?.seedNum ?? null;
    }

    // A pool's points are the committed points of its matches, so it has none
    // until every match is committed.
    private pointEntries(): PlacementPointEntry[] | null {
        if (!this.isDecided) {
            return null;
        }

        const totals = new Map<number, number>();
        for (const match of this.phaseGroup.matches ?? []) {
            const points = new Map((match.matchResult?.playerPoints ?? []).map((entry) => [entry.playerId, entry.points]));
            for (const entrant of match.entrants ?? []) {
                const playerId = entrant.participants?.[0]?.player?.id;
                if (playerId) {
                    totals.set(playerId, (totals.get(playerId) ?? 0) + (points.get(playerId) ?? 0));
                }
            }
        }

        return [...totals].map(([playerId, points]) => ({ playerId, points, seed: this.seedOf(playerId) }));
    }

    private newSeat(entrant: Entrant): PhaseGroupEntrant {
        const seat = new PhaseGroupEntrant();
        seat.phaseGroup = this.phaseGroup;
        seat.entrant = entrant;
        seat.status = 'active';

        return seat;
    }

    private drop(seat: PhaseGroupEntrant): void {
        if (seat.id) this.removedSeatIds.push(seat.id);
    }

    private nextSlot(): number {
        return (this.phaseGroup.entrants ?? []).reduce((max, seat) => Math.max(max, seat.slot ?? 0), 0) + 1;
    }

    private static nextIdentifier(phase: Phase): string {
        const pools = phase.phaseGroups ?? [];
        if (pools.length === 0) return DEFAULT_IDENTIFIER;

        const taken = new Set(
            pools
                .flatMap((phaseGroup) => [phaseGroup.displayIdentifier?.trim(), phaseGroup.name?.trim()])
                .filter((identifier): identifier is string => Boolean(identifier)),
        );
        let number = pools.length + 1;
        while (taken.has(`${DEFAULT_IDENTIFIER} ${number}`)) number += 1;

        return `${DEFAULT_IDENTIFIER} ${number}`;
    }
}
