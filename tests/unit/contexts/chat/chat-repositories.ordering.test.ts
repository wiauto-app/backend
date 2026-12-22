import { describe, expect, it, vi } from "vitest";

import { TypeOrmChatMessageRepository } from "@/src/contexts/chat/repositories/typeorm.chat-message-repository";
import { TypeOrmChatParticipantStateRepository } from "@/src/contexts/chat/repositories/typeorm.chat-participant-state-repository";
import { TypeOrmChatRepository } from "@/src/contexts/chat/repositories/typeorm.chat-repository";
import { PaginationFilter } from "@/src/contexts/shared/types/pagination.filter";

const buildQueryBuilder = () => {
  const qb: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const method of [
    "where",
    "andWhere",
    "addSelect",
    "leftJoinAndSelect",
    "orderBy",
    "addOrderBy",
    "skip",
    "take",
  ]) {
    qb[method] = vi.fn().mockReturnValue(qb);
  }
  qb.getManyAndCount = vi.fn().mockResolvedValue([[], 0]);
  return qb;
};

const listChats = async (order_by?: string) => {
  const qb = buildQueryBuilder();
  const repository = new TypeOrmChatRepository({
    createQueryBuilder: () => qb,
  } as never);
  await repository.findByParticipantsIds(
    ["user-1"],
    new PaginationFilter(2, 10, "DESC", undefined, order_by),
  );
  return qb;
};

describe("Orden y paginación de chats", () => {
  it("order_by=last_message_at ordena por el último mensaje con desempate por id", async () => {
    const qb = await listChats("last_message_at");

    expect(qb.addSelect).toHaveBeenCalledWith(
      expect.stringMatching(/COALESCE[\S\s]+deleted_at IS NULL[\S\s]+chat\.created_at/),
      "sort_last_message_at",
    );
    expect(qb.orderBy).toHaveBeenCalledWith("sort_last_message_at", "DESC");
    expect(qb.addOrderBy).toHaveBeenCalledWith("chat.id", "DESC");
    expect(qb.skip).toHaveBeenCalledWith(10);
  });

  it.each([undefined, "no_permitido"])(
    "order_by=%s mantiene created_at por defecto",
    async (order_by) => {
      const qb = await listChats(order_by);

      expect(qb.addSelect).not.toHaveBeenCalled();
      expect(qb.orderBy).toHaveBeenCalledWith("chat.created_at", "DESC");
    },
  );

  it("los mensajes se ordenan por fecha con desempate por id", async () => {
    const qb = buildQueryBuilder();
    const repository = new TypeOrmChatMessageRepository({
      createQueryBuilder: () => qb,
    } as never);

    await repository.findByChatId("chat-1", new PaginationFilter(1, 20, "DESC"));

    expect(qb.orderBy).toHaveBeenCalledWith("message.created_at", "DESC");
    expect(qb.addOrderBy).toHaveBeenCalledWith("message.id", "DESC");
  });
});

describe("TypeOrmChatParticipantStateRepository", () => {
  it("incrementa con un único upsert", async () => {
    const query = vi.fn().mockResolvedValue([]);
    const repository = new TypeOrmChatParticipantStateRepository({
      manager: { query },
    } as never);

    await repository.incrementUnreadForOthers("chat-1", "user-1");

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, string[]];
    expect(sql).toMatch(/ON CONFLICT \(chat_id, user_id\)\s+DO UPDATE/);
    expect(params).toEqual(["chat-1", "user-1"]);
  });

  it("decrementa sin bajar de 0 y devuelve solo las filas", async () => {
    const rows = [{ chat_id: "chat-1", user_id: "user-2", unread_count: 0 }];
    const query = vi.fn().mockResolvedValue([rows, 1]);
    const repository = new TypeOrmChatParticipantStateRepository({
      manager: { query },
    } as never);

    expect(await repository.decrementUnreadForOthers("chat-1", "user-1")).toEqual(rows);
    expect(query.mock.calls[0][0]).toContain("unread_count > 0");
  });
});
