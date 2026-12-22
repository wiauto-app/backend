import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, Repository } from "typeorm";

import { ChatParticipantState } from "../types/chatParticipantState";
import { ChatParticipantStateEntity } from "../entities/chat-participant-state.orm.entity";
import { ChatEntity } from "../entities/chat.entity";
import { CHAT_TYPE } from "../types/chat";
import type { ChatUnreadUpdate } from "../types/chat-unread-update";

export class TypeOrmChatParticipantStateRepository {
  constructor(
    @InjectRepository(ChatParticipantStateEntity)
    private readonly state_repository: Repository<ChatParticipantStateEntity>,
  ) {
  }

  async findOne(chat_id: string, user_id: string): Promise<ChatParticipantState | null> {
    const row = await this.state_repository.findOne({ where: { chat_id, user_id } });
    if (!row) return null;
    return this.mapRowToState(row);
  }

  async save(
    state: ChatParticipantState,
    manager: EntityManager = this.state_repository.manager,
  ): Promise<void> {
    const repository = manager.getRepository(ChatParticipantStateEntity);
    const primitive = {
      chat_id: state.chat_id,
      user_id: state.user_id,
      last_read_message_id: state.last_read_message_id,
      last_read_at: state.last_read_at,
      unread_count: state.unread_count,
    };
    const row = await repository.preload(primitive);
    await repository.save(row ?? primitive);
  }

  /**
   * Suma 1 a los demás participantes en una sola sentencia (crea la fila si falta).
   * El orden por usuario evita interbloqueos entre envíos simultáneos.
   */
  async incrementUnreadForOthers(
    chat_id: string,
    sender_id: string,
    manager: EntityManager = this.state_repository.manager,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO chat_participant_state (chat_id, user_id, unread_count)
       SELECT DISTINCT chat.id, participant.id::uuid, 1
       FROM chats chat
       CROSS JOIN LATERAL jsonb_array_elements_text(chat.participants) AS participant(id)
       WHERE chat.id = $1 AND participant.id <> $2
       ORDER BY 2
       ON CONFLICT (chat_id, user_id)
       DO UPDATE SET unread_count = chat_participant_state.unread_count + 1`,
      [chat_id, sender_id],
    );
  }

  /** Resta 1 a los demás participantes con pendientes; devuelve los que cambiaron. */
  async decrementUnreadForOthers(
    chat_id: string,
    sender_id: string,
    manager: EntityManager = this.state_repository.manager,
  ): Promise<ChatUnreadUpdate[]> {
    // En un UPDATE, el driver de Postgres de TypeORM devuelve [filas, afectadas]
    const [rows] = await manager.query<[ChatUnreadUpdate[], number]>(
      `UPDATE chat_participant_state
       SET unread_count = unread_count - 1
       WHERE chat_id = $1 AND user_id <> $2 AND unread_count > 0
       RETURNING chat_id, user_id, unread_count`,
      [chat_id, sender_id],
    );
    return rows;
  }

  /** Bloquea (y crea si falta) el estado del lector hasta el fin de la transacción. */
  async lockOrCreate(
    chat_id: string,
    user_id: string,
    manager: EntityManager,
  ): Promise<ChatParticipantState> {
    await manager.query(
      `INSERT INTO chat_participant_state (chat_id, user_id, unread_count)
       VALUES ($1, $2, 0)
       ON CONFLICT (chat_id, user_id) DO NOTHING`,
      [chat_id, user_id],
    );
    const row = await manager
      .getRepository(ChatParticipantStateEntity)
      .findOneOrFail({
        where: { chat_id, user_id },
        lock: { mode: "pessimistic_write" },
      });
    return this.mapRowToState(row);
  }

  async lockOthers(
    chat_id: string,
    sender_id: string,
    manager: EntityManager,
  ): Promise<void> {
    await manager.query(
      `SELECT user_id FROM chat_participant_state
       WHERE chat_id = $1 AND user_id <> $2
       ORDER BY user_id
       FOR UPDATE`,
      [chat_id, sender_id],
    );
  }

  async getUnreadTotal(
    user_id: string,
    excluded_profile_ids: string[] = [],
  ): Promise<number> {
    const qb = this.state_repository
      .createQueryBuilder("state")
      .innerJoin(ChatEntity, "chat", "chat.id = state.chat_id")
      .select("COALESCE(SUM(state.unread_count), 0)", "total")
      .where("state.user_id = :user_id", { user_id });

    if (excluded_profile_ids.length > 0) {
      qb.andWhere(
        `(chat.chat_type = :support_type_for_blocks OR NOT EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(chat.participants) AS other(id)
          WHERE other.id <> :user_id
          AND other.id IN (:...excluded_profile_ids)
        ))`,
        {
          support_type_for_blocks: CHAT_TYPE.SUPPORT,
          excluded_profile_ids,
        },
      );
    }

    const result = await qb.getRawOne<{ total: string }>();
    return Number(result?.total ?? 0);
  }

  async findByChatIdsForUser(
    chat_ids: string[],
    user_id: string,
  ): Promise<Map<string, ChatParticipantState>> {
    if (chat_ids.length === 0) return new Map();

    const rows = await this.state_repository
      .createQueryBuilder("state")
      .where("state.user_id = :user_id", { user_id })
      .andWhere("state.chat_id IN (:...chat_ids)", { chat_ids })
      .getMany();

    return new Map(rows.map((row) => [row.chat_id, this.mapRowToState(row)]));
  }

  private mapRowToState(row: ChatParticipantStateEntity): ChatParticipantState {
    return ChatParticipantState.create({
      chat_id: row.chat_id,
      user_id: row.user_id,
      last_read_message_id: row.last_read_message_id,
      last_read_at: row.last_read_at,
      unread_count: row.unread_count,
    });
  }
}
