import { describe, expect, it, vi } from "vitest";

vi.mock("@/src/contexts/vehicles/repositories/typeorm.vehicle-repository", () => ({
  TypeOrmVehicleRepository: vi.fn(),
}));

import { CHAT_TYPE } from "@/src/contexts/chat/types/chat";
import { LEAD_ASSISTANT_REPLY_CHANNEL } from "@/src/contexts/lead-assistant/queues/lead-assistant-reply.queue.constants";
import { LeadAssistantChatHookService } from "@/src/contexts/lead-assistant/services/lead-assistant-chat-hook.service";
import { LeadAssistantLeadHookService } from "@/src/contexts/lead-assistant/services/lead-assistant-lead-hook.service";
import { LeadAssistantReplyJobService } from "@/src/contexts/lead-assistant/services/lead-assistant-reply-job.service";
import { LEAD_TYPE } from "@/src/contexts/vehicles/types/lead";

const EXCLUDED_TYPES = [LEAD_TYPE.CALL_ME, LEAD_TYPE.CALL];

const buildLead = (type: string) => ({
  id: "lead-1",
  type,
  vehicle_id: "veh-1",
  email: "ana@example.com",
  ai_replied_at: null,
});

const vehicle_repository = {
  findOne: vi.fn().mockResolvedValue({ profile_id: "seller-1" }),
};
const settings_repository = {
  findOne: vi.fn().mockResolvedValue({ enabled: true, reply_delay_seconds: 0 }),
};
const profile_repository = {
  findOne: vi.fn().mockResolvedValue({ user: { is_admin: false } }),
};

const runLeadHook = async (type: string) => {
  const enqueue_service = { enqueueEmail: vi.fn() };
  await new LeadAssistantLeadHookService(
    settings_repository as never,
    profile_repository as never,
    vehicle_repository as never,
    enqueue_service as never,
  ).handleGuestLead(buildLead(type) as never);
  return enqueue_service.enqueueEmail;
};

const runChatHook = async (type: string) => {
  const enqueue_service = { enqueue: vi.fn() };
  await new LeadAssistantChatHookService(
    settings_repository as never,
    profile_repository as never,
    vehicle_repository as never,
    enqueue_service as never,
    { findLatestByChatId: vi.fn().mockResolvedValue(buildLead(type)) } as never,
    { enqueueRecalculate: vi.fn() } as never,
  ).handleBuyerTextMessage(
    { id: "chat-1", vehicle_id: "veh-1", chat_type: CHAT_TYPE.PRIVATE } as never,
    { id: "msg-1", type: "text" } as never,
    "buyer-1",
  );
  return enqueue_service.enqueue;
};

/** Devuelve los repositorios que el job consulta justo después de mirar el tipo. */
const runReplyJob = async (type: string, channel: string) => {
  const stop = new Error("continuó tras la comprobación de tipo");
  const next_step = vi.fn().mockRejectedValue(stop);
  const service = new LeadAssistantReplyJobService(
    ...([
      {},
      {},
      {},
      {},
      { findOne: next_step },
      {},
      {},
      {},
      {},
      {},
      {},
      { findOne: next_step },
      {},
      {},
      {},
      { findEntityById: vi.fn().mockResolvedValue(buildLead(type)) },
      {},
      {},
    ] as unknown as ConstructorParameters<typeof LeadAssistantReplyJobService>),
  );
  await service
    .process({
      channel,
      lead_id: "lead-1",
      seller_id: "seller-1",
      vehicle_id: "veh-1",
      chat_id: "chat-1",
      trigger_message_id: "msg-1",
      buyer_id: "buyer-1",
    } as never)
    .catch((error: unknown) => {
      if (error !== stop) {
        throw error;
      }
    });
  return next_step;
};

describe("el asistente de IA ignora los leads de llamada", () => {
  it.each(EXCLUDED_TYPES)("no encola respuesta por correo para %s", async (type) => {
    expect(await runLeadHook(type)).not.toHaveBeenCalled();
  });

  it.each(EXCLUDED_TYPES)("no encola respuesta por chat para %s", async (type) => {
    expect(await runChatHook(type)).not.toHaveBeenCalled();
  });

  it.each(Object.values(LEAD_ASSISTANT_REPLY_CHANNEL))(
    "el job %s se detiene con los tipos excluidos",
    async (channel) => {
      for (const type of EXCLUDED_TYPES) {
        expect(await runReplyJob(type, channel)).not.toHaveBeenCalled();
      }
    },
  );

  it("control: un lead contact sí sigue el flujo en los cuatro puntos", async () => {
    expect(await runLeadHook(LEAD_TYPE.CONTACT)).toHaveBeenCalledTimes(1);
    expect(await runChatHook(LEAD_TYPE.CONTACT)).toHaveBeenCalledTimes(1);
    for (const channel of Object.values(LEAD_ASSISTANT_REPLY_CHANNEL)) {
      expect(await runReplyJob(LEAD_TYPE.CONTACT, channel)).toHaveBeenCalledTimes(1);
    }
  });
});
