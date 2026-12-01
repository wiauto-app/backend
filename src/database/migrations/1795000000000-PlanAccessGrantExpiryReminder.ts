import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Aviso previo al vencimiento de los grants manuales:
 * - `notify_days_before`: días de antelación con los que se avisa (NULL = sin aviso).
 * - `expiry_reminder_sent_at`: marca el aviso ya enviado (se envía una sola vez).
 * Los grants existentes quedan con `notify_days_before` NULL: no se avisa de forma retroactiva.
 */
export class PlanAccessGrantExpiryReminder1795000000000
  implements MigrationInterface
{
  name = "PlanAccessGrantExpiryReminder1795000000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "plan_access_grants"
      ADD COLUMN IF NOT EXISTS "notify_days_before" INTEGER
    `);
    await queryRunner.query(`
      ALTER TABLE "plan_access_grants"
      ADD COLUMN IF NOT EXISTS "expiry_reminder_sent_at" TIMESTAMP
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_plan_access_grants_pending_reminder"
      ON "plan_access_grants" ("expires_at")
      WHERE "revoked_at" IS NULL
        AND "expiry_reminder_sent_at" IS NULL
        AND "notify_days_before" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_plan_access_grants_pending_reminder"`,
    );
    await queryRunner.query(`
      ALTER TABLE "plan_access_grants"
      DROP COLUMN IF EXISTS "expiry_reminder_sent_at"
    `);
    await queryRunner.query(`
      ALTER TABLE "plan_access_grants"
      DROP COLUMN IF EXISTS "notify_days_before"
    `);
  }
}
