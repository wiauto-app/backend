import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { Chat, CHAT_TYPE } from "../types/chat";
import { PaginationFilter } from "@/src/contexts/shared/types/pagination.filter";
import { PaginatedResult } from "@/src/contexts/shared/types/paginated-result.vo";
import { ChatEntity } from "../entities/chat.entity";

const CHAT_SORT_KEYS = new Set([
  "id",
  "chat_type",
  "vehicle_id",
  "ticket_id",
  "created_at",
  "updated_at",
]);

const LAST_MESSAGE_AT_SORT_KEY = "last_message_at";
const LAST_MESSAGE_AT_ALIAS = "sort_last_message_at";
/** Último mensaje no borrado; un chat sin mensajes se ordena por su creación. */
const LAST_MESSAGE_AT_SQL = `COALESCE((
  SELECT MAX(last_message.created_at)
  FROM chat_messages last_message
  WHERE last_message.chat_id = chat.id
    AND last_message.deleted_at IS NULL
), chat.created_at)`;

export class TypeOrmChatRepository {
  constructor(
    @InjectRepository(ChatEntity)
    private readonly chat_repository: Repository<ChatEntity>,
  ) {}

  async save(chat: Chat): Promise<void> {
    await this.chat_repository.save({
      id: chat.id,
      participants: chat.participants,
      chat_type: chat.chat_type,
      vehicle_id: chat.vehicle_id,
      ticket_id: chat.ticket_id,
      created_at: chat.created_at,
      updated_at: chat.updated_at,
    });
  }

  async findOne(id: string): Promise<Chat | null> {
    const row = await this.chat_repository.findOne({ where: { id } });
    if (!row) return null;
    return this.mapRowToChat(row);
  }

  async findOneByTicketId(ticket_id: string): Promise<Chat | null> {
    const row = await this.chat_repository.findOne({ where: { ticket_id } });
    if (!row) return null;
    return this.mapRowToChat(row);
  }

  async findByParticipantsIds(
    participants_ids: string[],
    pagination: PaginationFilter,
    options?: {
      include_support_chats?: boolean;
      excluded_profile_ids?: string[];
    },
  ): Promise<PaginatedResult<Chat>> {
    const skip = (pagination.page - 1) * pagination.limit;
    const take = pagination.limit;
    const order_by =
      pagination.order_by && CHAT_SORT_KEYS.has(pagination.order_by)
        ? pagination.order_by
        : "created_at";
    const order_direction = pagination.order_direction;

    const qb = this.chat_repository.createQueryBuilder("chat");

    if (options?.include_support_chats) {
      qb.where(
        "(chat.participants @> :participant OR chat.chat_type = :support_type)",
        {
          participant: JSON.stringify(participants_ids),
          support_type: CHAT_TYPE.SUPPORT,
        },
      );
    } else {
      qb.where("chat.participants @> :participant", {
        participant: JSON.stringify(participants_ids),
      });
    }

    const viewer_id = participants_ids[0];
    const excluded_profile_ids = options?.excluded_profile_ids ?? [];
    if (viewer_id && excluded_profile_ids.length > 0) {
      qb.andWhere(
        `(chat.chat_type = :support_type_for_blocks OR NOT EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(chat.participants) AS other(id)
          WHERE other.id <> :viewer_id
          AND other.id IN (:...excluded_profile_ids)
        ))`,
        {
          support_type_for_blocks: CHAT_TYPE.SUPPORT,
          viewer_id,
          excluded_profile_ids,
        },
      );
    }

    if (pagination.order_by === LAST_MESSAGE_AT_SORT_KEY) {
      // Solo ordena: `getManyAndCount` descarta la columna extra al hidratar.
      qb.addSelect(LAST_MESSAGE_AT_SQL, LAST_MESSAGE_AT_ALIAS).orderBy(
        LAST_MESSAGE_AT_ALIAS,
        order_direction,
      );
    } else {
      qb.orderBy(`chat.${order_by}`, order_direction);
    }
    // Desempate por id para que la paginación sea estable
    qb.addOrderBy("chat.id", order_direction).skip(skip).take(take);

    const [rows, total] = await qb.getManyAndCount();

    return new PaginatedResult(
      rows.map((row) => this.mapRowToChat(row)),
      total,
      pagination.page,
      pagination.limit,
    );
  }

  async chatExists(
    participants_ids: string[],
    vehicle_id: string | null,
  ): Promise<boolean> {
    const row = await this.findChatRowByParticipantsAndVehicle(
      participants_ids,
      vehicle_id,
    );
    return row !== null;
  }

  async findOneByParticipantsAndVehicle(
    participants_ids: string[],
    vehicle_id: string | null,
  ): Promise<Chat | null> {
    const row = await this.findChatRowByParticipantsAndVehicle(
      participants_ids,
      vehicle_id,
    );
    return row ? this.mapRowToChat(row) : null;
  }

  private async findChatRowByParticipantsAndVehicle(
    participants_ids: string[],
    vehicle_id: string | null,
  ): Promise<ChatEntity | null> {
    const query = this.chat_repository
      .createQueryBuilder("chat")
      .where("chat.participants @> :participants", {
        participants: JSON.stringify(participants_ids),
      })
      .andWhere("jsonb_array_length(chat.participants) = :participant_count", {
        participant_count: participants_ids.length,
      })
      .andWhere("chat.chat_type != :support_type", {
        support_type: CHAT_TYPE.SUPPORT,
      });

    if (vehicle_id === null) {
      query.andWhere("chat.vehicle_id IS NULL");
    } else {
      query.andWhere("chat.vehicle_id = :vehicle_id", { vehicle_id });
    }

    return query.getOne();
  }

  async delete(id: string): Promise<void> {
    await this.chat_repository.delete(id);
  }

  private mapRowToChat(row: ChatEntity): Chat {
    const chat = new Chat();
    chat.id = row.id;
    chat.participants = row.participants;
    chat.chat_type = row.chat_type;
    chat.vehicle_id = row.vehicle_id;
    chat.ticket_id = row.ticket_id;
    chat.created_at = row.created_at;
    chat.updated_at = row.updated_at;
    return chat;
  }
}
