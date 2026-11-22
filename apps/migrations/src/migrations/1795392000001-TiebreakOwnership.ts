import { MigrationInterface, QueryRunner } from 'typeorm';

// Renames the match tiebreak tables to owner-neutral names and lets a pool own
// an attempt. Every existing row keeps its match, so it satisfies the owner
// check, and becomes `song` or `manual` by what it already holds.
export class TiebreakOwnership1795392000001 implements MigrationInterface {
    name = 'TiebreakOwnership1795392000001';

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "match_tiebreak" RENAME TO "tiebreak"`);
        await queryRunner.query(`ALTER SEQUENCE "match_tiebreak_id_seq" RENAME TO "tiebreak_id_seq"`);
        await queryRunner.query(`ALTER TABLE "tiebreak" RENAME CONSTRAINT "PK_20ed2a26de4f6be38b0a7f172f4" TO "PK_15660a796c7618d2c9d1a9c2a3b"`);
        await queryRunner.query(`ALTER TABLE "tiebreak" RENAME CONSTRAINT "FK_match_tiebreak_match" TO "FK_tiebreak_match"`);
        await queryRunner.query(`ALTER TABLE "tiebreak" RENAME CONSTRAINT "FK_match_tiebreak_song" TO "FK_tiebreak_song"`);
        await queryRunner.query(`ALTER INDEX "IDX_match_tiebreak_song" RENAME TO "IDX_tiebreak_song"`);
        await queryRunner.query(`DROP INDEX "UQ_match_tiebreak_sequence"`);

        await queryRunner.query(`ALTER TABLE "match_tiebreak_standing" RENAME TO "tiebreak_standing"`);
        await queryRunner.query(`ALTER SEQUENCE "match_tiebreak_standing_id_seq" RENAME TO "tiebreak_standing_id_seq"`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" RENAME CONSTRAINT "PK_b5811b14144f69c841999b259be" TO "PK_c48f0714ed1c8155fd55f17273a"`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" RENAME CONSTRAINT "REL_cbcff6220a97011ab94ee89542" TO "REL_17684ad89b262c80b89c9c5f97"`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" RENAME CONSTRAINT "FK_match_tiebreak_standing_tiebreak" TO "FK_tiebreak_standing_tiebreak"`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" RENAME CONSTRAINT "FK_match_tiebreak_standing_player" TO "FK_tiebreak_standing_player"`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" RENAME CONSTRAINT "FK_match_tiebreak_standing_score" TO "FK_tiebreak_standing_score"`);
        await queryRunner.query(`ALTER INDEX "UQ_match_tiebreak_standing_player" RENAME TO "UQ_tiebreak_standing_player"`);
        await queryRunner.query(`ALTER INDEX "IDX_match_tiebreak_standing_player_lookup" RENAME TO "IDX_tiebreak_standing_player_lookup"`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" RENAME COLUMN "manualPoints" TO "value"`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" ALTER COLUMN "value" TYPE numeric USING "value"::numeric`);

        await queryRunner.query(`ALTER TABLE "tiebreak" ALTER COLUMN "matchId" DROP NOT NULL`);
        await queryRunner.query(`ALTER TABLE "tiebreak" ADD "phaseGroupId" integer`);
        await queryRunner.query(`ALTER TABLE "tiebreak" ADD CONSTRAINT "FK_tiebreak_phase_group" FOREIGN KEY ("phaseGroupId") REFERENCES "phase_group"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "tiebreak" ADD CONSTRAINT "CHK_tiebreak_owner" CHECK (num_nonnulls("matchId", "phaseGroupId") = 1)`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_tiebreak_match_sequence" ON "tiebreak" ("matchId", "sequence") WHERE "matchId" IS NOT NULL`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_tiebreak_phase_group_sequence" ON "tiebreak" ("phaseGroupId", "sequence") WHERE "phaseGroupId" IS NOT NULL`);

        await queryRunner.query(`ALTER TABLE "tiebreak" ADD "kind" character varying`);
        await queryRunner.query(`ALTER TABLE "tiebreak" ADD "algorithm" character varying`);
        await queryRunner.query(`UPDATE "tiebreak" SET "kind" = CASE WHEN "songId" IS NOT NULL THEN 'song' ELSE 'manual' END`);
        await queryRunner.query(`ALTER TABLE "tiebreak" ALTER COLUMN "kind" SET NOT NULL`);
        await queryRunner.query(`ALTER TABLE "tiebreak" ADD CONSTRAINT "CHK_tiebreak_kind" CHECK ("kind" IN ('song', 'manual', 'automatic'))`);

    }

    // Pool-owned attempts have no match to return to and are dropped; an
    // automatic attempt goes back as a manual one with its values rounded.
    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DELETE FROM "tiebreak" WHERE "phaseGroupId" IS NOT NULL`);
        await queryRunner.query(`ALTER TABLE "tiebreak" DROP CONSTRAINT "CHK_tiebreak_kind"`);
        await queryRunner.query(`ALTER TABLE "tiebreak" DROP COLUMN "algorithm"`);
        await queryRunner.query(`ALTER TABLE "tiebreak" DROP COLUMN "kind"`);
        await queryRunner.query(`DROP INDEX "UQ_tiebreak_phase_group_sequence"`);
        await queryRunner.query(`DROP INDEX "UQ_tiebreak_match_sequence"`);
        await queryRunner.query(`ALTER TABLE "tiebreak" DROP CONSTRAINT "CHK_tiebreak_owner"`);
        await queryRunner.query(`ALTER TABLE "tiebreak" DROP CONSTRAINT "FK_tiebreak_phase_group"`);
        await queryRunner.query(`ALTER TABLE "tiebreak" DROP COLUMN "phaseGroupId"`);
        await queryRunner.query(`ALTER TABLE "tiebreak" ALTER COLUMN "matchId" SET NOT NULL`);

        await queryRunner.query(`ALTER TABLE "tiebreak_standing" ALTER COLUMN "value" TYPE integer USING round("value")::integer`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" RENAME COLUMN "value" TO "manualPoints"`);
        await queryRunner.query(`ALTER INDEX "IDX_tiebreak_standing_player_lookup" RENAME TO "IDX_match_tiebreak_standing_player_lookup"`);
        await queryRunner.query(`ALTER INDEX "UQ_tiebreak_standing_player" RENAME TO "UQ_match_tiebreak_standing_player"`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" RENAME CONSTRAINT "FK_tiebreak_standing_score" TO "FK_match_tiebreak_standing_score"`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" RENAME CONSTRAINT "FK_tiebreak_standing_player" TO "FK_match_tiebreak_standing_player"`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" RENAME CONSTRAINT "FK_tiebreak_standing_tiebreak" TO "FK_match_tiebreak_standing_tiebreak"`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" RENAME CONSTRAINT "REL_17684ad89b262c80b89c9c5f97" TO "REL_cbcff6220a97011ab94ee89542"`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" RENAME CONSTRAINT "PK_c48f0714ed1c8155fd55f17273a" TO "PK_b5811b14144f69c841999b259be"`);
        await queryRunner.query(`ALTER SEQUENCE "tiebreak_standing_id_seq" RENAME TO "match_tiebreak_standing_id_seq"`);
        await queryRunner.query(`ALTER TABLE "tiebreak_standing" RENAME TO "match_tiebreak_standing"`);

        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_match_tiebreak_sequence" ON "tiebreak" ("matchId", "sequence") `);
        await queryRunner.query(`ALTER INDEX "IDX_tiebreak_song" RENAME TO "IDX_match_tiebreak_song"`);
        await queryRunner.query(`ALTER TABLE "tiebreak" RENAME CONSTRAINT "FK_tiebreak_song" TO "FK_match_tiebreak_song"`);
        await queryRunner.query(`ALTER TABLE "tiebreak" RENAME CONSTRAINT "FK_tiebreak_match" TO "FK_match_tiebreak_match"`);
        await queryRunner.query(`ALTER TABLE "tiebreak" RENAME CONSTRAINT "PK_15660a796c7618d2c9d1a9c2a3b" TO "PK_20ed2a26de4f6be38b0a7f172f4"`);
        await queryRunner.query(`ALTER SEQUENCE "tiebreak_id_seq" RENAME TO "match_tiebreak_id_seq"`);
        await queryRunner.query(`ALTER TABLE "tiebreak" RENAME TO "match_tiebreak"`);
    }
}
