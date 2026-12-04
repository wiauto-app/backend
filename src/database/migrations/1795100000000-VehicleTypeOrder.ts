import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Orden manual de `vehicle_types` (se reordena desde la dashboard arrastrando).
 * Los tipos existentes se numeran 0..n-1 por nombre para conservar el orden actual.
 */
export class VehicleTypeOrder1795100000000 implements MigrationInterface {
  name = "VehicleTypeOrder1795100000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "vehicle_types"
      ADD COLUMN IF NOT EXISTS "order" INTEGER NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      UPDATE "vehicle_types" AS v
      SET "order" = s.rn
      FROM (
        SELECT "id", (ROW_NUMBER() OVER (ORDER BY "name" ASC) - 1)::int AS rn
        FROM "vehicle_types"
      ) AS s
      WHERE v."id" = s."id"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "vehicle_types"
      DROP COLUMN IF EXISTS "order"
    `);
  }
}
