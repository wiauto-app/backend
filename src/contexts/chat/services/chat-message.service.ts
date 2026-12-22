import { Injectable } from "@/src/contexts/shared/dependency-injectable/injectable";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { PaginationFilter } from "@/src/contexts/shared/types/pagination.filter";
import { PaginatedResult } from "@/src/contexts/shared/types/paginated-result.vo";

import { AlertProcessingEnqueueService } from "@/src/contexts/alerts/queues/alert-processing-enqueue.service";
import { NotificationChannelDispatcher } from "@/src/contexts/alerts/services/notification-channel-dispatcher.service";
import { ALERT_EVENT_TYPE } from "@/src/contexts/alerts/types/alert-event-type.enum";
import {
  ALERT_NOTIFICATION_CHANNEL,
  type AlertNotificationChannel,
} from "@/src/contexts/alerts/types/alert-notification-channel.enum";
import { PUSH_TYPE } from "@/src/contexts/alerts/types/push-message";
import { TypeOrmVehicleRepository } from "@/src/contexts/vehicles/repositories/typeorm.vehicle-repository";
import { TypeOrmProfileRepository } from "@/src/contexts/profiles/repositories/typeorm.profile-repository";
import { User } from "@/src/contexts/users/entities/user.entity";
import { UserBlocksService } from "@/src/contexts/user-blocks/services/user-blocks.service";

import { ChatMessageGateway } from "../gateways/chat-message.gateway";
import { ChatNotFoundException } from "../exceptions/chat-not-found.exception";
import { ChatMessageNotFoundException } from "../exceptions/chat-message-not-found.exception";
import { CHAT_TYPE, Chat } from "../types/chat";
import {
  CHAT_MESSAGE_TYPE,
  ChatMessage,
  type ChatMessageType,
} from "../types/chatMessage";
import { ChatMessageMetadata } from "../types/chatMessageMetadata";
import type { ChatUnreadUpdate } from "../types/chat-unread-update";
import { TypeOrmChatMessageRepository } from "@/src/contexts/chat/repositories/typeorm.chat-message-repository";
import { TypeOrmChatParticipantStateRepository } from "@/src/contexts/chat/repositories/typeorm.chat-participant-state-repository";
import { TypeOrmChatRepository } from "@/src/contexts/chat/repositories/typeorm.chat-repository";
import { CreateChatMessageDto } from "../dto/create-chat-message.dto";
import { DeleteChatMessageDto } from "../dto/delete-chat-message.dto";
import { FindChatMessageDto } from "../dto/find-chat-message.dto";
import { FindMessagesByChatDto } from "../dto/find-messages-by-chat.dto";
import { MarkChatMessagesReadDto } from "../dto/mark-chat-messages-read.dto";
import { UpdateChatMessageDto } from "../dto/update-chat-message.dto";
import { LeadAssistantChatHookService } from "@/src/contexts/lead-assistant/services/lead-assistant-chat-hook.service";

@Injectable()
export class ChatMessageService {
  constructor(
    private readonly chat_message_repository: TypeOrmChatMessageRepository,
    private readonly chat_repository: TypeOrmChatRepository,
    private readonly chat_participant_state_repository: TypeOrmChatParticipantStateRepository,
    private readonly vehicle_repository: TypeOrmVehicleRepository,
    private readonly profile_repository: TypeOrmProfileRepository,
    private readonly alert_processing_enqueue_service: AlertProcessingEnqueueService,
    private readonly notification_channel_dispatcher: NotificationChannelDispatcher,
    private readonly user_blocks_service: UserBlocksService,
    private readonly chat_message_gateway: ChatMessageGateway,
    private readonly lead_assistant_chat_hook_service: LeadAssistantChatHookService,
    @InjectRepository(User)
    private readonly user_repository: Repository<User>,
  ) { }

  async create(
    create_chat_message_dto: CreateChatMessageDto,
  ): Promise<ChatMessage> {
    const chat = await this.chat_repository.findOne(
      create_chat_message_dto.chat_id,
    );
    if (!chat) {
      throw new ChatNotFoundException(create_chat_message_dto.chat_id);
    }

    if (chat.chat_type !== CHAT_TYPE.SUPPORT && !chat.ticket_id) {
      await this.user_blocks_service.assertParticipantsNotBlocked(
        chat.participants,
      );
    }

    const chat_message = ChatMessage.create({
      chat,
      sender_id: create_chat_message_dto.sender_id,
      content: create_chat_message_dto.content,
      type: create_chat_message_dto.type,
      metadata: create_chat_message_dto.metadata,
    });
    // Atómico: si no, un "marcar leído" entre ambos pasos descuadra el contador
    await this.chat_message_repository.runInTransaction(async (manager) => {
      await this.chat_message_repository.save(chat_message, manager);
      await this.chat_participant_state_repository.incrementUnreadForOthers(
        chat.id,
        create_chat_message_dto.sender_id,
        manager,
      );
    });

    await this.enqueueMessageAlerts(
      chat,
      create_chat_message_dto.sender_id,
      create_chat_message_dto.content,
      create_chat_message_dto.type,
      create_chat_message_dto.metadata ?? null,
    );

    await this.lead_assistant_chat_hook_service.handleBuyerTextMessage(
      chat,
      chat_message,
      create_chat_message_dto.sender_id,
    );

    return chat_message;
  }

  async findOne(
    find_chat_message_dto: FindChatMessageDto,
  ): Promise<ChatMessage> {
    const chat_message = await this.chat_message_repository.findOne(
      find_chat_message_dto.id,
    );
    if (!chat_message) {
      throw new ChatMessageNotFoundException(find_chat_message_dto.id);
    }
    return chat_message;
  }

  async findByChat(
    find_messages_by_chat_dto: FindMessagesByChatDto,
  ): Promise<PaginatedResult<ChatMessage>> {
    const pagination_filter = new PaginationFilter(
      find_messages_by_chat_dto.page,
      find_messages_by_chat_dto.limit,
      find_messages_by_chat_dto.order_direction ?? "ASC",
      find_messages_by_chat_dto.query,
      find_messages_by_chat_dto.order_by,
      find_messages_by_chat_dto.search,
    );

    return this.chat_message_repository.findByChatId(
      find_messages_by_chat_dto.chat_id,
      pagination_filter,
    );
  }

  /**
   * Con `last_message_id`, lo posterior a ese mensaje sigue sin leer; sin él (o si no
   * pertenece al chat) se marca todo. `changed` es false cuando la llamada no alteró nada.
   */
  async markAsRead(dto: MarkChatMessagesReadDto): Promise<{
    updated_messages: ChatMessage[];
    unread_count: number;
    changed: boolean;
  }> {
    const chat = await this.chat_repository.findOne(dto.chat_id);
    if (!chat) {
      throw new ChatNotFoundException(dto.chat_id);
    }

    return this.chat_message_repository.runInTransaction(async (manager) => {
      // El bloqueo va primero: serializa con los envíos y borrados del chat
      const state = await this.chat_participant_state_repository.lockOrCreate(
        dto.chat_id,
        dto.user_id,
        manager,
      );
      const previous_unread_count = state.unread_count;

      const up_to_message_id =
        dto.last_message_id &&
        (await this.chat_message_repository.existsInChat(
          dto.last_message_id,
          dto.chat_id,
          manager,
        ))
          ? dto.last_message_id
          : null;

      const updated_messages =
        await this.chat_message_repository.markMessagesAsReadForRecipient(
          dto.chat_id,
          dto.user_id,
          up_to_message_id,
          manager,
        );

      state.unread_count = up_to_message_id
        ? await this.chat_message_repository.countUnreadForRecipient(
            dto.chat_id,
            dto.user_id,
            manager,
          )
        : 0;
      state.last_read_message_id =
        up_to_message_id ??
        updated_messages.at(-1)?.id ??
        state.last_read_message_id;
      state.last_read_at = new Date();
      await this.chat_participant_state_repository.save(state, manager);

      return {
        updated_messages,
        unread_count: state.unread_count,
        changed:
          updated_messages.length > 0 ||
          state.unread_count !== previous_unread_count,
      };
    });
  }

  /** Para mensajes creados fuera del endpoint de chat (p. ej. leads). */
  async emitUnreadUpdatedForOthers(
    chat: Chat,
    sender_id: string,
  ): Promise<void> {
    for (const participant_id of chat.participants) {
      if (participant_id === sender_id) continue;
      const state = await this.chat_participant_state_repository.findOne(
        chat.id,
        participant_id,
      );
      this.chat_message_gateway.emitUnreadUpdated({
        chat_id: chat.id,
        user_id: participant_id,
        unread_count: state?.unread_count ?? 0,
      });
    }
  }

  async update(
    update_chat_message_dto: UpdateChatMessageDto,
  ): Promise<ChatMessage> {
    const existing = await this.chat_message_repository.findOne(
      update_chat_message_dto.id,
    );
    if (!existing) {
      throw new ChatMessageNotFoundException(update_chat_message_dto.id);
    }

    const content_changed =
      update_chat_message_dto.content !== undefined &&
      update_chat_message_dto.content !== existing.content;

    const updated_chat_message = existing.update({
      content: update_chat_message_dto.content,
      type: update_chat_message_dto.type,
      status: update_chat_message_dto.status,
      metadata: update_chat_message_dto.metadata,
      edited_at:
        content_changed && existing.type === CHAT_MESSAGE_TYPE.TEXT
          ? new Date()
          : existing.edited_at,
    });

    await this.chat_message_repository.save(updated_chat_message);
    return updated_chat_message;
  }

  /** Devuelve los contadores que bajaron porque el mensaje seguía sin leer. */
  async delete(
    delete_chat_message_dto: DeleteChatMessageDto,
  ): Promise<ChatUnreadUpdate[]> {
    const message = await this.chat_message_repository.findOne(
      delete_chat_message_dto.id,
    );
    if (!message) return [];

    return this.chat_message_repository.runInTransaction(async (manager) => {
      await this.chat_participant_state_repository.lockOthers(
        message.chat.id,
        message.sender_id,
        manager,
      );
      const { was_unread } = await this.chat_message_repository.delete(
        message.id,
        manager,
      );
      if (!was_unread) return [];
      return this.chat_participant_state_repository.decrementUnreadForOthers(
        message.chat.id,
        message.sender_id,
        manager,
      );
    });
  }

  private async enqueueMessageAlerts(
    chat: Chat,
    sender_id: string,
    content: string,
    type: ChatMessageType = CHAT_MESSAGE_TYPE.TEXT,
    metadata: ChatMessageMetadata | null = null,
  ): Promise<void> {
    if (chat.ticket_id ?? chat.chat_type === CHAT_TYPE.SUPPORT) {
      await this.notifySupportChatMessage(chat, sender_id, content, type, metadata);
      return;
    }

    // El vehículo es contexto opcional: enriquece el evento y define "vendedor",
    // pero un chat sin vehículo (o con vehículo borrado) notifica igual.
    const vehicle = chat.vehicle_id
      ? await this.vehicle_repository.findOne(chat.vehicle_id)
      : null;
    const sender_is_owner =
      vehicle?.profile_id != null && sender_id === vehicle.profile_id;
    const { sender_name, message_excerpt } = await this.buildSenderExcerpt(
      sender_id,
      content,
      type,
      metadata,
    );

    for (const participant_id of chat.participants) {
      if (participant_id === sender_id) {
        continue;
      }

      const event_type = sender_is_owner
        ? ALERT_EVENT_TYPE.SELLER_REPLY
        : ALERT_EVENT_TYPE.NEW_MESSAGE;

      await this.alert_processing_enqueue_service.enqueue_vehicle_event({
        vehicle_id: vehicle && chat.vehicle_id ? chat.vehicle_id : undefined,
        event_type,
        profile_id: participant_id,
        metadata: {
          chat_id: chat.id,
          sender_name,
          message_excerpt,
          ...(vehicle ? { publisher_type: vehicle.publisher_type } : {}),
        },
        exclude_channels: await this.resolvePushExclusion(chat.id, participant_id),
      });
    }
  }

  private async notifySupportChatMessage(
    chat: Chat,
    sender_id: string,
    content: string,
    type: ChatMessageType,
    metadata: ChatMessageMetadata | null,
  ): Promise<void> {
    const { sender_name, message_excerpt } = await this.buildSenderExcerpt(
      sender_id,
      content,
      type,
      metadata,
    );
    const title = "Nuevo mensaje de soporte";
    const body = `${sender_name}: ${message_excerpt || "Nuevo mensaje"}`;
    const data = {
      chat_id: chat.id,
      ticket_id: chat.ticket_id,
      sender_name,
      message_excerpt,
    };

    const recipient_ids = new Set<string>();

    for (const participant_id of chat.participants) {
      if (participant_id !== sender_id) {
        recipient_ids.add(participant_id);
      }
    }

    const admins = await this.user_repository.find({
      where: { is_admin: true },
      select: ["id"],
    });
    for (const admin of admins) {
      if (admin.id !== sender_id) {
        recipient_ids.add(admin.id);
      }
    }

    await Promise.all(
      [...recipient_ids].map(async (profile_id) =>
        this.notification_channel_dispatcher.notify({
          profile_id,
          category: "new_message",
          title,
          body,
          data,
          push_type: PUSH_TYPE.SUPPORT_MESSAGE,
          exclude_channels: await this.resolvePushExclusion(chat.id, profile_id),
        }),
      ),
    );
  }

  /**
   * Si el destinatario ya tiene el chat abierto (está en la sala del socket) el mensaje le
   * llega en vivo: se omite el push para no duplicarlo.
   */
  private async resolvePushExclusion(
    chat_id: string,
    recipient_id: string,
  ): Promise<readonly AlertNotificationChannel[] | undefined> {
    const in_room = await this.chat_message_gateway.isUserInChatRoom(
      chat_id,
      recipient_id,
    );
    return in_room ? [ALERT_NOTIFICATION_CHANNEL.PUSH] : undefined;
  }

  private async buildSenderExcerpt(
    sender_id: string,
    content: string,
    type: ChatMessageType,
    metadata: ChatMessageMetadata | null,
  ): Promise<{ sender_name: string; message_excerpt: string }> {
    const sender_profile = await this.profile_repository.findOne(sender_id);
    const sender_name = sender_profile
      ? [sender_profile.name, sender_profile.last_name]
        .filter(Boolean)
        .join(" ")
        .trim() || "Alguien"
      : "Alguien";

    return {
      sender_name,
      message_excerpt: this.buildMessageExcerpt(type, content, metadata),
    };
  }

  /** Attachments store a file path in `content`; notifications describe the kind instead. */
  private buildMessageExcerpt(
    type: ChatMessageType,
    content: string,
    metadata: ChatMessageMetadata | null,
  ): string {
    const attachment_label = this.attachmentNotificationLabel(type);

    if (attachment_label) {
      const caption = metadata?.caption?.trim();
      if (!caption) {
        return attachment_label;
      }

      const clipped_caption =
        caption.length > 120 ? `${caption.slice(0, 117)}...` : caption;
      return `${attachment_label}: ${clipped_caption}`;
    }

    const trimmed = content.trim();
    return trimmed.length > 160 ? `${trimmed.slice(0, 157)}...` : trimmed;
  }

  private attachmentNotificationLabel(type: ChatMessageType): string | null {
    if (type === CHAT_MESSAGE_TYPE.IMAGE) {
      return "Te ha enviado una foto";
    }
    if (type === CHAT_MESSAGE_TYPE.AUDIO) {
      return "Te ha enviado un audio";
    }
    if (type === CHAT_MESSAGE_TYPE.FILE) {
      return "Te ha enviado un archivo";
    }
    return null;
  }
}
