import { describe, expect, it, vi } from "vitest";

// El repositorio de vehículos resuelve relaciones con `require` en tiempo de carga, algo que
// no funciona bajo vitest; aquí solo hace falta el token de inyección.
vi.mock("@/src/contexts/vehicles/repositories/typeorm.vehicle-repository", () => ({
  TypeOrmVehicleRepository: vi.fn(),
}));

import { LeadScoringService } from "@/src/contexts/vehicles/services/lead-scoring.service";
import { LEAD_TYPE } from "@/src/contexts/vehicles/types/lead";

const recalculateHotLead = async (type: string) => {
  const lead = {
    id: "lead-1",
    type,
    tier: "cold",
    message: "Quiero reservar, financiación y visita para verlo",
    chat_id: null,
    profile_id: "buyer-1",
    seller_profile_id: "seller-1",
    phone: "600000000",
    phone_code: "+34",
    score_signals: [],
  };
  const entity_repository = {
    preload: vi.fn((row: Record<string, unknown>) => Promise.resolve(row)),
    save: vi.fn(),
  };
  const proactive_service = { scheduleHotLeadUnansweredCheck: vi.fn() };

  await new LeadScoringService(
    entity_repository as never,
    {
      findEntityById: vi.fn().mockResolvedValue(lead),
      countOtherRecentLeadsByBuyer: vi.fn().mockResolvedValue(1),
    } as never,
    {} as never,
    {} as never,
    proactive_service as never,
  ).recalculateForLeadId("lead-1");

  expect(entity_repository.save).toHaveBeenCalledWith(
    expect.objectContaining({ tier: "hot" }),
  );
  return proactive_service.scheduleHotLeadUnansweredCheck;
};

describe("LeadScoringService: aviso de lead caliente sin responder", () => {
  it.each([LEAD_TYPE.CALL_ME, LEAD_TYPE.CALL])(
    "no se programa para %s",
    async (type) => {
      expect(await recalculateHotLead(type)).not.toHaveBeenCalled();
    },
  );

  it("se sigue programando para contact", async () => {
    expect(await recalculateHotLead(LEAD_TYPE.CONTACT)).toHaveBeenCalledTimes(1);
  });
});
