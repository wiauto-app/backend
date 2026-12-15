import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Dirección detallada de concesionarios: 8 columnas anulables, sin valores por
 * defecto (aditiva). `address` sigue siendo el texto compuesto de una línea.
 * El relleno de provincia y municipio para filas existentes lo hace el script
 * `scripts/backfill-dealership-address.ts` (solo PostGIS), no esta migración.
 */
export class DealershipAddressDetails1795300000000 implements MigrationInterface {
  name = "DealershipAddressDetails1795300000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "dealerships"
      ADD COLUMN IF NOT EXISTS "route" VARCHAR(200),
      ADD COLUMN IF NOT EXISTS "street_number" VARCHAR(20),
      ADD COLUMN IF NOT EXISTS "address_extra" VARCHAR(120),
      ADD COLUMN IF NOT EXISTS "postal_code" VARCHAR(10),
      ADD COLUMN IF NOT EXISTS "neighborhood" VARCHAR(120),
      ADD COLUMN IF NOT EXISTS "district" VARCHAR(120),
      ADD COLUMN IF NOT EXISTS "municipality" VARCHAR(120),
      ADD COLUMN IF NOT EXISTS "province" VARCHAR(120)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "dealerships"
      DROP COLUMN IF EXISTS "route",
      DROP COLUMN IF EXISTS "street_number",
      DROP COLUMN IF EXISTS "address_extra",
      DROP COLUMN IF EXISTS "postal_code",
      DROP COLUMN IF EXISTS "neighborhood",
      DROP COLUMN IF EXISTS "district",
      DROP COLUMN IF EXISTS "municipality",
      DROP COLUMN IF EXISTS "province"
    `);
  }
}
