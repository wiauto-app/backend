import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Aviso de vencimiento para los grants manuales creados antes de
 * `PlanAccessGrantExpiryReminder1795000000000`: quedaron con
 * `notify_days_before` NULL y el job diario nunca los avisaba.
 *
 * Se les asigna el valor por defecto actual (5 días) si siguen vigentes y
 * tienen fecha de vencimiento. Los que vencen en menos de 5 días también se
 * rellenan a propósito: entran en la siguiente ejecución del job de avisos
 * (09:00 Europe/Madrid), que calcula los días restantes reales a partir de
 * `expires_at`.
 *
 * `down` no hace nada: tras esta migración no se puede distinguir un 5
 * rellenado de uno elegido por el admin, y volver a NULL dejaría sin aviso
 * grants asignados después.
 */
export class BackfillPlanAccessGrantNotifyDaysBefore1795200000000
  implements MigrationInterface
{
  name = "BackfillPlanAccessGrantNotifyDaysBefore1795200000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "plan_access_grants"
      SET "notify_days_before" = 5
      WHERE "notify_days_before" IS NULL
        AND "expires_at" IS NOT NULL
        AND "expires_at" > NOW()
        AND "revoked_at" IS NULL
        AND "expired_processed_at" IS NULL
        AND "expiry_reminder_sent_at" IS NULL
    `);
  }

  public async down(): Promise<void> {
    // Migración de datos irreversible: ver comentario de la clase.
  }
}
