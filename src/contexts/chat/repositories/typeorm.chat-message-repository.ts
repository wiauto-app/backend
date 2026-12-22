import { Injectable } from "@/src/contexts/shared/dependency-injectable/injectable";
import type { ChatLastMessageSnapshot } from "../types/chat-last-message-snapshot";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, In, IsNull, Repository, SelectQueryBuilder } from "typeorm";

import { PaginationFilter } from "@/src/contexts/shared/types/pagination.filter";
import { PaginatedResult } from "@/src/contexts/shared/types/paginated-result.vo";
import { Chat } from "../types/chat";
import {
  CHAT_MESSAGE_STATUS,
  CHAT_MESSAGE_TYPE,
  ChatMessage,
  type ChatMessageStatus,
} from "../types/chatMessage";
import { ChatMessageEntity } from "../entities/chat-message.orm.entity";

const CHAT_MESSAGE_SORT_KEYS = new Set([
  "id",
  "created_at",
  "updated_at",
  "status",
  "type",
]);

const UNREAD_STATUSES: ChatMessageStatus[] = [
  CHAT_MESSAGE_STATUS.SENT,
  CHAT_MESSAGE_STATUS.DELIVERED,
];

@Injectable()
export class TypeOrmChatMessageRepository {
  constructor(
    @InjectRepository(ChatMessageEntity)
    private readonly chat_message_repository: Repository<ChatMessageEntity>,
  ) {
  }

  runInTransaction<T>(
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.chat_message_repository.manager.transaction(work);
  }

  async save(
    chat_message: ChatMessage,
    manager: EntityManager = this.chat_message_repository.manager,
  ): Promise<void> {
    const repository = manager.getRepository(ChatMessageEntity);
    const primitive = {
      id: chat_message.id,
      chat_id: chat_message.chat.id,
      sender_id: chat_message.sender_id,
      content: chat_message.content,
      type: chat_message.type,
      status: chat_message.status,
      metadata: chat_message.metadata,
      edited_at: chat_message.edited_at,
      created_at: chat_message.created_at,
      updated_at: chat_message.updated_at,
      deleted_at: chat_message.deleted_at,
    };

    const row = await repository.preload(primitive);
    await repository.save(row ?? primitive);
  }

  async findOne(id: string): Promise<ChatMessage | null> {
    const row = await this.chat_message_repository.findOne({
      where: { id, deleted_at: IsNull() },
      relations: ["chat"],
    });
    if (!row) return null;
    return this.mapRowToChatMessage(row);
  }

  async findByChatId(
    chat_id: string,
    pagination: PaginationFilter,
  ): Promise<PaginatedResult<ChatMessage>> {
    const skip = (pagination.page - 1) * pagination.limit;
    const take = pagination.limit;
    const order_by =
      pagination.order_by && CHAT_MESSAGE_SORT_KEYS.has(pagination.order_by)
        ? pagination.order_by
        : "created_at";
    const order_direction = pagination.order_direction ?? "DESC";

    const qb = this.chat_message_repository
      .createQueryBuilder("message")
      .leftJoinAndSelect("message.chat", "chat")
      .where("message.chat_id = :chat_id", { chat_id })
      .andWhere("message.deleted_at IS NULL")
      .skip(skip)
      .take(take)
      .orderBy(`message.${order_by}`, order_direction)
      // Desempate por id para que la paginación sea estable
      .addOrderBy("message.id", order_direction);

    const [rows, total] = await qb.getManyAndCount();
    return new PaginatedResult(
      rows.map((row) => this.mapRowToChatMessage(row)),
      total,
      pagination.page,
      pagination.limit,
    );
  }

  /**
   * Borrado lógico idempotente. Devuelve `was_unread` si el mensaje seguía sin leer
   * en el momento de borrarlo.
   */
  async delete(
    id: string,
    manager: EntityManager = this.chat_message_repository.manager,
  ): Promise<{ was_unread: boolean }> {
    const now = new Date();
    const result = await manager
      .createQueryBuilder()
      .update(ChatMessageEntity)
      .set({ deleted_at: now, updated_at: now })
      .where("id = :id AND deleted_at IS NULL", { id })
      .returning("status")
      .execute();
    const rows = result.raw as { status: ChatMessageStatus }[];
    return {
      was_unread: rows.some((row) => UNREAD_STATUSES.includes(row.status)),
    };
  }

  async findLatestByChatIds(chat_ids: string[]): Promise<Map<string, ChatLastMessageSnapshot>> {
    if (chat_ids.length === 0) return new Map();

    const rows = await this.chat_message_repository
      .createQueryBuilder("message")
      .distinctOn(["message.chat_id"])
      .where("message.chat_id IN (:...chat_ids)", { chat_ids })
      .andWhere("message.deleted_at IS NULL")
      .orderBy("message.chat_id", "ASC")
      .addOrderBy("message.created_at", "DESC")
      .getMany();

    const map = new Map<string, ChatLastMessageSnapshot>();
    for (const row of rows) {
      map.set(row.chat_id, {
        chat_id: row.chat_id,
        content: row.content,
        type: row.type,
        created_at: row.created_at,
      });
    }
    return map;
  }

  /** Incluye mensajes borrados: siguen marcando hasta dónde leyó el usuario. */
  async existsInChat(
    id: string,
    chat_id: string,
    manager: EntityManager = this.chat_message_repository.manager,
  ): Promise<boolean> {
    return manager
      .getRepository(ChatMessageEntity)
      .exists({ where: { id, chat_id }, withDeleted: true });
  }

  /** Marca como leídos los pendientes; con `up_to_message_id`, solo hasta ese mensaje. */
  async markMessagesAsReadForRecipient(
    chat_id: string,
    recipient_id: string,
    up_to_message_id: string | null,
    manager: EntityManager = this.chat_message_repository.manager,
  ): Promise<ChatMessage[]> {
    const qb = this.unreadForRecipientQuery(chat_id, recipient_id, manager)
      .leftJoinAndSelect("message.chat", "chat")
      .orderBy("message.created_at", "ASC")
      .addOrderBy("message.id", "ASC");

    if (up_to_message_id) {
      // Se compara en SQL: `created_at` tiene microsegundos y `Date` los trunca
      qb.andWhere(
        `message.created_at <= (
          SELECT anchor.created_at FROM chat_messages anchor
          WHERE anchor.id = :up_to_message_id
        )`,
        { up_to_message_id },
      );
    }

    const rows = await qb.getMany();
    if (rows.length === 0) return [];

    const now = new Date();
    await manager
      .getRepository(ChatMessageEntity)
      .update(
        { id: In(rows.map((row) => row.id)) },
        { status: CHAT_MESSAGE_STATUS.READ, updated_at: now },
      );

    return rows.map((row) => {
      const message = this.mapRowToChatMessage(row).update({
        status: CHAT_MESSAGE_STATUS.READ,
      });
      message.updated_at = now;
      return message;
    });
  }

  async countUnreadForRecipient(
    chat_id: string,
    recipient_id: string,
    manager: EntityManager = this.chat_message_repository.manager,
  ): Promise<number> {
    return this.unreadForRecipientQuery(
      chat_id,
      recipient_id,
      manager,
    ).getCount();
  }

  private unreadForRecipientQuery(
    chat_id: string,
    recipient_id: string,
    manager: EntityManager,
  ): SelectQueryBuilder<ChatMessageEntity> {
    return manager
      .getRepository(ChatMessageEntity)
      .createQueryBuilder("message")
      .where("message.chat_id = :chat_id", { chat_id })
      .andWhere("message.sender_id != :recipient_id", { recipient_id })
      .andWhere("message.deleted_at IS NULL")
      .andWhere("message.status IN (:...statuses)", {
        statuses: UNREAD_STATUSES,
      });
  }

  async countAiAssistantMessagesInChat(chat_id: string): Promise<number> {
    return this.chat_message_repository
      .createQueryBuilder("message")
      .where("message.chat_id = :chat_id", { chat_id })
      .andWhere("message.deleted_at IS NULL")
      .andWhere("message.metadata ->> 'author' = :author", {
        author: "ai_assistant",
      })
      .getCount();
  }

  async hasSenderMessageAfter(
    chat_id: string,
    sender_ids: string[],
    after: Date,
  ): Promise<boolean> {
    if (sender_ids.length === 0) {
      return false;
    }

    const count = await this.chat_message_repository
      .createQueryBuilder("message")
      .where("message.chat_id = :chat_id", { chat_id })
      .andWhere("message.deleted_at IS NULL")
      .andWhere("message.sender_id IN (:...sender_ids)", { sender_ids })
      .andWhere("message.created_at > :after", { after })
      .getCount();

    return count > 0;
  }

  async findRecentTextExcerpts(chat_id: string, limit: number): Promise<string> {
    const rows = await this.chat_message_repository
      .createQueryBuilder("message")
      .where("message.chat_id = :chat_id", { chat_id })
      .andWhere("message.deleted_at IS NULL")
      .andWhere("message.type = :type", { type: CHAT_MESSAGE_TYPE.TEXT })
      .orderBy("message.created_at", "DESC")
      .take(limit)
      .getMany();

    return rows
      .reverse()
      .map((row) => {
        const prefix =
          row.metadata?.author === "ai_assistant" ? "[Asistente]" : "[Chat]";
        const text =
          row.content.length > 160
            ? `${row.content.slice(0, 157)}...`
            : row.content;
        return `${prefix}: ${text}`;
      })
      .join("\n");
  }

  async markMessagesAsDeliveredForRecipient(
    chat_id: string,
    recipient_id: string,
  ): Promise<ChatMessage[]> {
    const rows = await this.chat_message_repository
      .createQueryBuilder("message")
      .leftJoinAndSelect("message.chat", "chat")
      .where("message.chat_id = :chat_id", { chat_id })
      .andWhere("message.sender_id != :recipient_id", { recipient_id })
      .andWhere("message.deleted_at IS NULL")
      .andWhere("message.status = :status", { status: CHAT_MESSAGE_STATUS.SENT })
      .getMany();

    const updated: ChatMessage[] = [];
    for (const row of rows) {
      const message = this.mapRowToChatMessage(row);
      const next = message.update({ status: CHAT_MESSAGE_STATUS.DELIVERED });
      // Condicionado a SENT: no debe revertir un READ que llegue a la vez
      const result = await this.chat_message_repository.update(
        { id: next.id, status: CHAT_MESSAGE_STATUS.SENT },
        { status: next.status, updated_at: next.updated_at },
      );
      if (result.affected) updated.push(next);
    }
    return updated;
  }

  private mapRowToChatMessage(row: ChatMessageEntity): ChatMessage {
    const chat_message = new ChatMessage();
    chat_message.id = row.id;
    chat_message.sender_id = row.sender_id;
    chat_message.content = row.content;
    chat_message.type = row.type;
    chat_message.status = row.status;
    chat_message.metadata = row.metadata ?? null;
    chat_message.edited_at = row.edited_at ?? null;
    chat_message.created_at = row.created_at;
    chat_message.updated_at = row.updated_at;
    chat_message.deleted_at = row.deleted_at ?? null;
    chat_message.chat = this.mapRowToChat(row.chat);
    return chat_message;
  }

  private mapRowToChat(row: ChatMessageEntity["chat"]): Chat {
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
