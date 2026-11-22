import { MigrationInterface, QueryRunner } from 'typeorm';

export class CountedRounds1795392000000 implements MigrationInterface {
    name = 'CountedRounds1795392000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "round" ADD "counted" boolean NOT NULL DEFAULT true`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "round" DROP COLUMN "counted"`);
    }
}
