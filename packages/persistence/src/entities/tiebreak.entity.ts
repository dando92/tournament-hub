import { Check, Column, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from "typeorm";

import { Match } from "./match.entity";
import { PhaseGroup } from "./phase-group.entity";
import { TiebreakStanding } from "./tiebreak-standing.entity";
import { Song } from "./song.entity";

export type TiebreakKind = "song" | "manual" | "automatic";

@Entity()
@Index("UQ_tiebreak_match_sequence", ["match", "sequence"], { unique: true, where: '"matchId" IS NOT NULL' })
@Index("UQ_tiebreak_phase_group_sequence", ["phaseGroup", "sequence"], { unique: true, where: '"phaseGroupId" IS NOT NULL' })
@Index("IDX_tiebreak_song", ["song"])
@Check("CHK_tiebreak_owner", `num_nonnulls("matchId", "phaseGroupId") = 1`)
@Check("CHK_tiebreak_kind", `"kind" IN ('song', 'manual', 'automatic')`)
export class Tiebreak {
    @PrimaryGeneratedColumn()
    id: number;

    @Column()
    sequence: number;

    @Column({ default: false })
    invalidated: boolean;

    @Column({ type: "varchar" })
    kind: TiebreakKind;

    @Column({ type: "varchar", nullable: true })
    algorithm?: string | null;

    @ManyToOne(() => Match, (match) => match.tiebreaks, { nullable: true, onDelete: "CASCADE" })
    @JoinColumn({ name: "matchId", foreignKeyConstraintName: "FK_tiebreak_match" })
    match?: Match | null;

    @ManyToOne(() => PhaseGroup, (phaseGroup) => phaseGroup.tiebreaks, { nullable: true, onDelete: "CASCADE" })
    @JoinColumn({ name: "phaseGroupId", foreignKeyConstraintName: "FK_tiebreak_phase_group" })
    phaseGroup?: PhaseGroup | null;

    @ManyToOne(() => Song, { onDelete: "CASCADE", nullable: true })
    @JoinColumn({ name: "songId", foreignKeyConstraintName: "FK_tiebreak_song" })
    song?: Song | null;

    @OneToMany(() => TiebreakStanding, (standing) => standing.tiebreak, { cascade: true })
    standings: TiebreakStanding[];
}
