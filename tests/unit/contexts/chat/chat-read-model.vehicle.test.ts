import { describe, expect, it, vi } from "vitest";

import { ChatListItemMapper } from "@/src/contexts/chat/services/chat-list-item.mapper";
import { ChatReadModelService } from "@/src/contexts/chat/services/chat-read-model.service";
import { CHAT_TYPE, Chat } from "@/src/contexts/chat/types/chat";
import { PaginatedResult } from "@/src/contexts/shared/types/paginated-result.vo";

const buildChat = (overrides: Partial<Chat>): Chat =>
  ({
    id: "chat-1",
    participants: ["buyer-1", "seller-1"],
    chat_type: CHAT_TYPE.PRIVATE,
    vehicle_id: null,
    ticket_id: null,
    created_at: new Date("2026-11-01T10:00:00Z"),
    updated_at: new Date("2026-11-01T10:00:00Z"),
    ...overrides,
  }) as Chat;

const buildService = (vehicle_rows: Record<string, unknown>[]) => {
  const get_raw_many = vi.fn().mockResolvedValue(vehicle_rows);
  const query_builder: Record<string, unknown> = {};
  for (const method of [
    "withDeleted",
    "leftJoin",
    "select",
    "addSelect",
    "where",
    "setParameter",
  ]) {
    query_builder[method] = vi.fn().mockReturnValue(query_builder);
  }
  query_builder.getRawMany = get_raw_many;

  const vehicle_repository = {
    createQueryBuilder: vi.fn().mockReturnValue(query_builder),
  };

  const service = new ChatReadModelService(
    { findByIds: vi.fn().mockResolvedValue([]) } as never,
    new ChatListItemMapper(),
    { findByChatIdsForUser: vi.fn().mockResolvedValue(new Map()) } as never,
    { findLatestByChatIds: vi.fn().mockResolvedValue(new Map()) } as never,
    { buildPreview: vi.fn() } as never,
    { find: vi.fn().mockResolvedValue([]) } as never,
    vehicle_repository as never,
  );

  return { service, vehicle_repository, query_builder };
};

describe("ChatReadModelService vehicle enrichment", () => {
  it("adds the vehicle summary to each chat with a single query per page", async () => {
    const { service, vehicle_repository, query_builder } = buildService([
      {
        id: "veh-1",
        status: "active",
        mileage: 45_000,
        deleted_at: null,
        make_name: "Seat",
        model_name: "León",
        version_name: "1.5 TSI FR",
        image_url: "https://media.example/veh-1.webp",
        price: "18990",
        dealership_id: "dlr-1",
        dealership_slug: "autos-pardo",
        dealership_name: "Autos Pardo",
        dealership_avatar_url: null,
      },
    ]);

    const result = await service.toChatList(
      new PaginatedResult(
        [
          buildChat({ id: "chat-1", vehicle_id: "veh-1" }),
          buildChat({ id: "chat-2", vehicle_id: "veh-1" }),
          buildChat({ id: "chat-3", vehicle_id: null }),
          buildChat({ id: "chat-4", vehicle_id: "veh-missing" }),
        ],
        4,
        1,
        30,
      ),
      "buyer-1",
    );

    expect(vehicle_repository.createQueryBuilder).toHaveBeenCalledTimes(1);
    expect(query_builder.where).toHaveBeenCalledWith(
      "vehicle.id IN (:...vehicle_ids)",
      { vehicle_ids: ["veh-1", "veh-missing"] },
    );

    const [first, second, without_vehicle, missing] = result.data;
    expect(first.vehicle).toEqual({
      id: "veh-1",
      title: "Seat León 1.5 TSI FR",
      image_url: "https://media.example/veh-1.webp",
      price: 18_990,
      mileage: 45_000,
      status: "active",
      is_deleted: false,
      dealership: {
        id: "dlr-1",
        slug: "autos-pardo",
        name: "Autos Pardo",
        avatar_url: null,
      },
    });
    expect(second.vehicle?.id).toBe("veh-1");
    expect(without_vehicle.vehicle).toBeNull();
    expect(missing.vehicle).toBeNull();
  });

  it("skips the vehicle query when no chat has a vehicle", async () => {
    const { service, vehicle_repository } = buildService([]);

    const item = await service.toChatListItem(
      buildChat({ chat_type: CHAT_TYPE.SUPPORT, vehicle_id: null }),
      "buyer-1",
    );

    expect(vehicle_repository.createQueryBuilder).not.toHaveBeenCalled();
    expect(item.vehicle).toBeNull();
  });

  it("marks deleted vehicles and falls back on missing catalog data", async () => {
    const { service } = buildService([
      {
        id: "veh-2",
        status: "sold",
        mileage: null,
        deleted_at: new Date("2026-11-20T00:00:00Z"),
        make_name: null,
        model_name: null,
        version_name: null,
        image_url: null,
        price: null,
      },
    ]);

    const item = await service.toChatListItem(
      buildChat({ vehicle_id: "veh-2" }),
      "buyer-1",
    );

    expect(item.vehicle).toEqual({
      id: "veh-2",
      title: "Vehículo",
      image_url: null,
      price: null,
      mileage: null,
      status: "sold",
      is_deleted: true,
      dealership: null,
    });
  });
});
