import { MigrationInterface, QueryRunner } from "typeorm";

export class LeadTypeCall1795500000000 implements MigrationInterface {
  name = "LeadTypeCall1795500000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."lead_type" ADD VALUE IF NOT EXISTS 'call'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // El enum anterior no admite 'call': esos leads se conservan como 'contact'.
    await queryRunner.query(
      `UPDATE "leads" SET "type" = 'contact' WHERE "type" = 'call'`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."lead_type_old" AS ENUM('contact', 'call_me', 'financing')`,
    );
    await queryRunner.query(
      `ALTER TABLE "leads" ALTER COLUMN "type" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "leads" ALTER COLUMN "type" TYPE "public"."lead_type_old" USING "type"::"text"::"public"."lead_type_old"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leads" ALTER COLUMN "type" SET DEFAULT 'contact'`,
    );
    await queryRunner.query(`DROP TYPE "public"."lead_type"`);
    await queryRunner.query(
      `ALTER TYPE "public"."lead_type_old" RENAME TO "lead_type"`,
    );
  }
}
