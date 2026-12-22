import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * `ChatVehicleIdNullable1779912981477` eliminó el índice de `chat_messages.chat_id` y nadie
 * lo repuso. Este cubre el orden de chats por último mensaje y la lista de mensajes.
 */
export class ChatMessagesChatIdCreatedAtIndex1795400000000
  implements MigrationInterface
{
  name = "ChatMessagesChatIdCreatedAtIndex1795400000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_chat_messages_chat_id_created_at"
      ON "chat_messages" ("chat_id", "created_at")
      WHERE "deleted_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_chat_messages_chat_id_created_at"`,
    );
  }
}
