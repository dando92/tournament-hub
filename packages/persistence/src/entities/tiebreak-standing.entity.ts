import { Column, Entity, Index, JoinColumn, ManyToOne, OneToOne, PrimaryGeneratedColumn } from "typeorm";

import { Tiebreak } from "./tiebreak.entity";
import { Player } from "./player.entity";
import { Score } from "./score.entity";

@Entity()
@Index("UQ_tiebreak_standing_player", ["tiebreak", "player"], { unique: true })
@Index("IDX_tiebreak_standing_player_lookup", ["player"])
export class TiebreakStanding {
    @PrimaryGeneratedColumn()
    id: number;

    @ManyToOne(() => Tiebreak, (tiebreak) => tiebreak.standings, { nullable: false, onDelete: "CASCADE" })
    @JoinColumn({ name: "tiebreakId", foreignKeyConstraintName: "FK_tiebreak_standing_tiebreak" })
    tiebreak: Tiebreak;

    @ManyToOne(() => Player, { nullable: false, onDelete: "CASCADE" })
    @JoinColumn({ name: "playerId", foreignKeyConstraintName: "FK_tiebreak_standing_player" })
    player: Player;

    @OneToOne(() => Score, { nullable: true })
    @JoinColumn({ name: "scoreId", foreignKeyConstraintName: "FK_tiebreak_standing_score" })
    score?: Score | null;

    @Column({
        type: "numeric",
        nullable: true,
        transformer: {
            to: (value: number | null | undefined) => value,
            from: (value: string | null) => (value === null ? null : Number(value)),
        },
    })
    value?: number | null;
}
