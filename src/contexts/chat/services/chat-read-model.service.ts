import { Injectable } from "@/src/contexts/shared/dependency-injectable/injectable";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";

import { PaginatedResult } from "@/src/contexts/shared/types/paginated-result.vo";
import { TicketEntity } from "@/src/contexts/support/entities/ticket.entity";
import { VehicleEntity } from "@/src/contexts/vehicles/entities/vehicle.entity";
import type { StatusVehicle } from "@/src/contexts/vehicles/types/vehicle";
import { formatVehicleDisplayName } from "@/src/contexts/vehicles/utils/format-vehicle-display-name";
import { VEHICLE_PRICE_STATUS } from "@/src/contexts/vehicles/vehicle-prices/types/vehicle-price";

import { Chat } from "../types/chat";
import {
  ChatListItem,
  ChatTicketSummary,
  ChatVehicleSummary,
} from "../types/chat-list-item";
import { ChatParticipantLookupPort } from "../ports/chat-participant-lookup.port";
import { ChatParticipantSummary } from "../types/chat-participant-summary";
import { TypeOrmChatParticipantStateRepository } from "@/src/contexts/chat/repositories/typeorm.chat-participant-state-repository";
import { TypeOrmChatMessageRepository } from "@/src/contexts/chat/repositories/typeorm.chat-message-repository";
import { ChatListItemMapper } from "./chat-list-item.mapper";
import { ChatMessageReadModelService } from "./chat-message-read-model.service";

@Injectable()
export class ChatReadModelService {
  constructor(
    private readonly chat_participant_lookup_port: ChatParticipantLookupPort,
    private readonly chat_list_item_mapper: ChatListItemMapper,
    private readonly chat_participant_state_repository: TypeOrmChatParticipantStateRepository,
    private readonly chat_message_repository: TypeOrmChatMessageRepository,
    private readonly chat_message_read_model_service: ChatMessageReadModelService,
    @InjectRepository(TicketEntity)
    private readonly ticket_repository: Repository<TicketEntity>,
    @InjectRepository(VehicleEntity)
    private readonly vehicle_repository: Repository<VehicleEntity>,
  ) {}

  async toChatListItem(
    chat: Chat,
    requesting_user_id: string,
  ): Promise<ChatListItem> {
    const participants_map = await this.getParticipantsMap(chat.participants);
    const base = this.chat_list_item_mapper.mapOne(
      chat,
      participants_map,
      requesting_user_id,
    );
    const [states_map, last_messages_map, tickets_map, vehicles_map] =
      await Promise.all([
        this.chat_participant_state_repository.findByChatIdsForUser(
          [chat.id],
          requesting_user_id,
        ),
        this.chat_message_repository.findLatestByChatIds([chat.id]),
        this.getTicketsMap(chat.ticket_id ? [chat.ticket_id] : []),
        this.getVehiclesMap(chat.vehicle_id ? [chat.vehicle_id] : []),
      ]);
    return this.applyEnrichment(
      base,
      states_map,
      last_messages_map,
      tickets_map,
      vehicles_map,
    );
  }

  async toChatList(
    chats: PaginatedResult<Chat>,
    requesting_user_id: string,
  ): Promise<PaginatedResult<ChatListItem>> {
    const unique_participant_ids = [
      ...new Set(chats.data.flatMap((chat) => chat.participants)),
    ];
    const participants_map = await this.getParticipantsMap(
      unique_participant_ids,
    );
    const base_items = chats.data.map((chat) =>
      this.chat_list_item_mapper.mapOne(
        chat,
        participants_map,
        requesting_user_id,
      ),
    );

    const chat_ids = chats.data.map((chat) => chat.id);
    const ticket_ids = chats.data
      .map((chat) => chat.ticket_id)
      .filter((id): id is string => Boolean(id));
    const vehicle_ids = chats.data
      .map((chat) => chat.vehicle_id)
      .filter((id): id is string => Boolean(id));

    const [states_map, last_messages_map, tickets_map, vehicles_map] =
      await Promise.all([
        this.chat_participant_state_repository.findByChatIdsForUser(
          chat_ids,
          requesting_user_id,
        ),
        this.chat_message_repository.findLatestByChatIds(chat_ids),
        this.getTicketsMap(ticket_ids),
        this.getVehiclesMap(vehicle_ids),
      ]);

    const enriched = base_items.map((item) =>
      this.applyEnrichment(
        item,
        states_map,
        last_messages_map,
        tickets_map,
        vehicles_map,
      ),
    );
    return new PaginatedResult(enriched, chats.total, chats.page, chats.limit);
  }

  private applyEnrichment(
    item: ChatListItem,
    states_map: Map<
      string,
      import("../types/chatParticipantState").ChatParticipantState
    >,
    last_messages_map: Map<
      string,
      import("../types/chat-last-message-snapshot").ChatLastMessageSnapshot
    >,
    tickets_map: Map<string, ChatTicketSummary>,
    vehicles_map: Map<string, ChatVehicleSummary>,
  ): ChatListItem {
    const state = states_map.get(item.id);
    const last_message = last_messages_map.get(item.id);
    const ticket = item.ticket_id
      ? (tickets_map.get(item.ticket_id) ?? null)
      : null;
    const vehicle = item.vehicle_id
      ? (vehicles_map.get(item.vehicle_id) ?? null)
      : null;
    return {
      ...item,
      ticket,
      vehicle,
      unread_count: state?.unread_count ?? 0,
      last_message_preview: last_message
        ? this.chat_message_read_model_service.buildPreview(
            last_message.type,
            last_message.content,
            null,
          )
        : null,
      last_message_at: last_message?.created_at ?? null,
      last_message_type: last_message?.type ?? null,
    };
  }

  private async getTicketsMap(
    ticket_ids: string[],
  ): Promise<Map<string, ChatTicketSummary>> {
    if (ticket_ids.length === 0) {
      return new Map();
    }

    const unique_ids = [...new Set(ticket_ids)];
    const rows = await this.ticket_repository.find({
      where: { id: In(unique_ids) },
      select: ["id", "title", "status"],
    });

    return new Map(
      rows.map((row) => [
        row.id,
        { id: row.id, title: row.title, status: row.status },
      ]),
    );
  }

  /**
   * Una sola query por página: título (marca/modelo/versión), portada lista,
   * precio activo y estado. Incluye anuncios eliminados para no perder contexto.
   */
  private async getVehiclesMap(
    vehicle_ids: string[],
  ): Promise<Map<string, ChatVehicleSummary>> {
    if (vehicle_ids.length === 0) {
      return new Map();
    }

    const unique_ids = [...new Set(vehicle_ids)];
    const rows = await this.vehicle_repository
      .createQueryBuilder("vehicle")
      .withDeleted()
      .leftJoin("version", "ver", "ver.id = vehicle.version_id")
      .leftJoin("make", "mk", "mk.id = ver.make_id")
      .leftJoin("model", "md", "md.id = ver.model_id")
      .leftJoin("dealerships", "dlr", "dlr.id = vehicle.dealership_id")
      .select("vehicle.id", "id")
      .addSelect("vehicle.status", "status")
      .addSelect("vehicle.mileage", "mileage")
      .addSelect("vehicle.deleted_at", "deleted_at")
      .addSelect("mk.name", "make_name")
      .addSelect("md.name", "model_name")
      .addSelect("ver.name", "version_name")
      .addSelect("dlr.id", "dealership_id")
      .addSelect("dlr.slug", "dealership_slug")
      .addSelect("dlr.name", "dealership_name")
      .addSelect("dlr.avatar_url", "dealership_avatar_url")
      .addSelect(
        `(SELECT vi.url FROM vehicle_images vi
          WHERE vi.vehicle_id = vehicle.id
            AND vi.status = 'ready'
            AND vi.url IS NOT NULL
          ORDER BY vi."order" ASC
          LIMIT 1)`,
        "image_url",
      )
      .addSelect(
        `(SELECT vp.price FROM vehicle_prices vp
          WHERE vp.vehicle_id = vehicle.id
            AND vp.status = :active_price_status
          ORDER BY vp.created_at DESC
          LIMIT 1)`,
        "price",
      )
      .where("vehicle.id IN (:...vehicle_ids)", { vehicle_ids: unique_ids })
      .setParameter("active_price_status", VEHICLE_PRICE_STATUS.ACTIVE)
      .getRawMany<ChatVehicleRow>();

    return new Map(
      rows.map((row) => [row.id, this.toVehicleSummary(row)]),
    );
  }

  private toVehicleSummary(row: ChatVehicleRow): ChatVehicleSummary {
    return {
      id: row.id,
      title: formatVehicleDisplayName({
        make_name: row.make_name,
        model_name: row.model_name,
        version_name: row.version_name,
      }),
      image_url: row.image_url ?? null,
      price: toNullableNumber(row.price),
      mileage: toNullableNumber(row.mileage),
      status: row.status,
      is_deleted: row.deleted_at !== null,
      dealership:
        row.dealership_id && row.dealership_slug
          ? {
              id: row.dealership_id,
              slug: row.dealership_slug,
              name: row.dealership_name ?? "",
              avatar_url: row.dealership_avatar_url ?? null,
            }
          : null,
    };
  }

  private async getParticipantsMap(
    participant_ids: string[],
  ): Promise<Map<string, ChatParticipantSummary>> {
    const participants =
      await this.chat_participant_lookup_port.findByIds(participant_ids);
    return new Map(
      participants.map((participant) => [participant.id, participant]),
    );
  }
}

interface ChatVehicleRow {
  id: string;
  status: StatusVehicle;
  mileage: number | string | null;
  deleted_at: Date | null;
  dealership_id: string | null;
  dealership_slug: string | null;
  dealership_name: string | null;
  dealership_avatar_url: string | null;
  make_name: string | null;
  model_name: string | null;
  version_name: string | null;
  image_url: string | null;
  price: number | string | null;
}

const toNullableNumber = (value: number | string | null): number | null => {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
