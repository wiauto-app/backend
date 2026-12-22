import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/contexts/vehicles/repositories/typeorm.vehicle-repository", () => ({
  TypeOrmVehicleRepository: vi.fn(),
}));

import { DeleteChatMessageController } from "@/src/contexts/chat/api/v1/chat-messages/delete-chat-message/delete-chat-message.controller";
import { MarkChatMessagesReadController } from "@/src/contexts/chat/api/v1/chats/mark-chat-messages-read/mark-chat-messages-read.controller";
import { ChatMessageService } from "@/src/contexts/chat/services/chat-message.service";
import { CHAT_TYPE, Chat } from "@/src/contexts/chat/types/chat";
import { CHAT_MESSAGE_TYPE, ChatMessage } from "@/src/contexts/chat/types/chatMessage";
import { ChatParticipantState } from "@/src/contexts/chat/types/chatParticipantState";

const manager = { id: "tx" };

const buildChat = () =>
  Chat.create({
    participants: ["buyer-1", "seller-1"],
    chat_type: CHAT_TYPE.PRIVATE,
    vehicle_id: null,
  });

const buildMessage = (chat: Chat) =>
  ChatMessage.create({
    chat,
    sender_id: "buyer-1",
    content: "Hola",
    type: CHAT_MESSAGE_TYPE.TEXT,
  });

const buildService = (chat: Chat, state: ChatParticipantState) => {
  const messages = {
    runInTransaction: vi.fn((work: (m: unknown) => Promise<unknown>) => work(manager)),
    save: vi.fn().mockResolvedValue(),
    findOne: vi.fn().mockResolvedValue(null),
    delete: vi.fn().mockResolvedValue({ was_unread: true }),
    existsInChat: vi.fn().mockResolvedValue(true),
    markMessagesAsReadForRecipient: vi.fn().mockResolvedValue([]),
    countUnreadForRecipient: vi.fn().mockResolvedValue(0),
  };
  const states = {
    findOne: vi.fn().mockResolvedValue(state),
    save: vi.fn().mockResolvedValue(),
    lockOrCreate: vi.fn().mockResolvedValue(state),
    lockOthers: vi.fn().mockResolvedValue(),
    incrementUnreadForOthers: vi.fn().mockResolvedValue(),
    decrementUnreadForOthers: vi.fn().mockResolvedValue([]),
  };
  const gateway = {
    emitUnreadUpdated: vi.fn(),
    emitMessagesRead: vi.fn(),
    emitMessageDeleted: vi.fn(),
    isUserInChatRoom: vi.fn().mockResolvedValue(false),
  };
  const service = new ChatMessageService(
    messages as never,
    { findOne: vi.fn().mockResolvedValue(chat) } as never,
    states as never,
    {} as never,
    { findOne: vi.fn().mockResolvedValue(null) } as never,
    { enqueue_vehicle_event: vi.fn().mockResolvedValue() } as never,
    {} as never,
    { assertParticipantsNotBlocked: vi.fn().mockResolvedValue() } as never,
    gateway as never,
    { handleBuyerTextMessage: vi.fn().mockResolvedValue() } as never,
    {} as never,
  );
  return { service, messages, states, gateway };
};

describe("ChatMessageService: contador de no leídos", () => {
  let chat: Chat;
  let state: ChatParticipantState;
  let ctx: ReturnType<typeof buildService>;

  beforeEach(() => {
    chat = buildChat();
    state = ChatParticipantState.create({
      chat_id: chat.id,
      user_id: "seller-1",
      last_read_message_id: "msg-0",
      unread_count: 3,
    });
    ctx = buildService(chat, state);
  });

  it("guarda el mensaje y suma no leídos en la misma transacción", async () => {
    const message = await ctx.service.create({
      chat_id: chat.id,
      sender_id: "buyer-1",
      content: "Hola",
      type: CHAT_MESSAGE_TYPE.TEXT,
    });

    expect(ctx.messages.save).toHaveBeenCalledWith(message, manager);
    expect(ctx.states.incrementUnreadForOthers).toHaveBeenCalledWith(
      chat.id,
      "buyer-1",
      manager,
    );
  });

  it("con last_message_id deja sin leer lo que llegó después", async () => {
    ctx.messages.countUnreadForRecipient.mockResolvedValue(2);

    const result = await ctx.service.markAsRead({
      chat_id: chat.id,
      user_id: "seller-1",
      last_message_id: "msg-1",
    });

    expect(ctx.messages.markMessagesAsReadForRecipient).toHaveBeenCalledWith(
      chat.id,
      "seller-1",
      "msg-1",
      manager,
    );
    expect(result).toMatchObject({ unread_count: 2, changed: true });
    expect(ctx.states.save).toHaveBeenCalledWith(
      expect.objectContaining({ unread_count: 2, last_read_message_id: "msg-1" }),
      manager,
    );
  });

  it("sin last_message_id deja el contador en 0 y conserva el puntero", async () => {
    const result = await ctx.service.markAsRead({
      chat_id: chat.id,
      user_id: "seller-1",
    });

    expect(result).toMatchObject({ unread_count: 0, changed: true });
    expect(ctx.messages.countUnreadForRecipient).not.toHaveBeenCalled();
    expect(ctx.states.save).toHaveBeenCalledWith(
      expect.objectContaining({ last_read_message_id: "msg-0" }),
      manager,
    );
  });

  it("un last_message_id ajeno al chat equivale a leer todo", async () => {
    ctx.messages.existsInChat.mockResolvedValue(false);

    const result = await ctx.service.markAsRead({
      chat_id: chat.id,
      user_id: "seller-1",
      last_message_id: "otro",
    });

    expect(result.unread_count).toBe(0);
    expect(ctx.messages.markMessagesAsReadForRecipient).toHaveBeenCalledWith(
      chat.id,
      "seller-1",
      null,
      manager,
    );
  });

  it("borrar un mensaje sin leer resta y devuelve los contadores", async () => {
    const message = buildMessage(chat);
    const update = { chat_id: chat.id, user_id: "seller-1", unread_count: 2 };
    ctx.messages.findOne.mockResolvedValue(message);
    ctx.states.decrementUnreadForOthers.mockResolvedValue([update]);

    expect(await ctx.service.delete({ id: message.id })).toEqual([update]);
    expect(ctx.states.lockOthers.mock.invocationCallOrder[0]).toBeLessThan(
      ctx.messages.delete.mock.invocationCallOrder[0],
    );
  });

  it("borrar un mensaje ya leído no toca el contador", async () => {
    const message = buildMessage(chat);
    ctx.messages.findOne.mockResolvedValue(message);
    ctx.messages.delete.mockResolvedValue({ was_unread: false });

    expect(await ctx.service.delete({ id: message.id })).toEqual([]);
    expect(ctx.states.decrementUnreadForOthers).not.toHaveBeenCalled();
  });

  it("emitUnreadUpdatedForOthers avisa a todos menos al remitente", async () => {
    await ctx.service.emitUnreadUpdatedForOthers(chat, "buyer-1");

    expect(ctx.gateway.emitUnreadUpdated.mock.calls).toEqual([
      [{ chat_id: chat.id, user_id: "seller-1", unread_count: 3 }],
    ]);
  });
});

const buildReadController = (result: unknown) => {
  const { gateway } = buildService(buildChat(), {} as never);
  const controller = new MarkChatMessagesReadController(
    { findOne: vi.fn().mockResolvedValue({}) } as never,
    { markAsRead: vi.fn().mockResolvedValue(result) } as never,
    { assertChatAccess: vi.fn().mockResolvedValue() } as never,
    gateway as never,
  );
  return { controller, gateway };
};

describe("Controladores: eventos de no leídos", () => {
  it("releer sin cambios no emite y mantiene la forma de la respuesta", async () => {
    const { controller, gateway } = buildReadController({
      updated_messages: [],
      unread_count: 0,
      changed: false,
    });

    expect(await controller.run("seller-1", "chat-1", {})).toEqual({
      updated_messages: [],
      unread_count: 0,
    });
    expect(gateway.emitMessagesRead).not.toHaveBeenCalled();
    expect(gateway.emitUnreadUpdated).not.toHaveBeenCalled();
  });

  it("con cambios emite messages_read y unread_updated", async () => {
    const { controller, gateway } = buildReadController({
      updated_messages: [{ id: "msg-1" }],
      unread_count: 1,
      changed: true,
    });

    await controller.run("seller-1", "chat-1", { last_message_id: "msg-1" });

    expect(gateway.emitMessagesRead).toHaveBeenCalledWith({
      chat_id: "chat-1",
      reader_id: "seller-1",
      message_ids: ["msg-1"],
    });
    expect(gateway.emitUnreadUpdated).toHaveBeenCalledWith({
      chat_id: "chat-1",
      user_id: "seller-1",
      unread_count: 1,
    });
  });

  it("borrar emite unread_updated por cada contador que bajó", async () => {
    const { gateway } = buildReadController({});
    const update = { chat_id: "chat-1", user_id: "seller-1", unread_count: 0 };
    const controller = new DeleteChatMessageController(
      {
        findOne: vi.fn().mockResolvedValue({ sender_id: "buyer-1", chat: { id: "chat-1" } }),
        delete: vi.fn().mockResolvedValue([update]),
      } as never,
      gateway as never,
    );

    await controller.run("buyer-1", "msg-1");

    expect(gateway.emitMessageDeleted).toHaveBeenCalledTimes(1);
    expect(gateway.emitUnreadUpdated).toHaveBeenCalledWith(update);
  });
});
