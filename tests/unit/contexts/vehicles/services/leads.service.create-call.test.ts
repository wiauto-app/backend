import { Logger } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";

// El repositorio de vehículos resuelve relaciones con `require` en tiempo de carga, algo que
// no funciona bajo vitest; aquí solo hace falta el token de inyección.
vi.mock("@/src/contexts/vehicles/repositories/typeorm.vehicle-repository", () => ({
  TypeOrmVehicleRepository: vi.fn(),
}));

import type { NotifyInput } from "@/src/contexts/alerts/types/notify-input";
import {
  type CreateCallLeadInput,
  LeadsService,
} from "@/src/contexts/vehicles/services/leads.service";
import type { Lead } from "@/src/contexts/vehicles/types/lead";

const buildVehicle = (overrides: Record<string, unknown> = {}) => ({
  id: "veh-1",
  status: "active",
  profile_id: "seller-1",
  show_phone: true,
  version: {
    name: "1.0 TSI",
    make: { name: "SEAT" },
    model: { name: "Ibiza" },
    year: { year: 2020 },
    fuel_type: { slug: "gasolina" },
  },
  year: { year: 2020 },
  price: 12_000,
  mileage: 50_000,
  images: [],
  transmission_type: "manual",
  address: null,
  publisher_type: "particular",
  ...overrides,
});

const guestInput = (
  overrides: Partial<CreateCallLeadInput> = {},
): CreateCallLeadInput => ({
  vehicle_id: "veh-1",
  email: "ana@example.com",
  name: "Ana Pérez",
  phone: "600000000",
  phone_code: "+34",
  ...overrides,
});

describe("LeadsService.createCall", () => {
  const vehicle_repository = { findOne: vi.fn() };
  const lead_repository = { save: vi.fn(), existsRecentCallLead: vi.fn() };
  const dispatcher = { notify: vi.fn() };
  const chat_service = { create: vi.fn() };
  const profile_repository = { findOne: vi.fn() };
  const member_repository = { findMembershipDetailByProfileId: vi.fn() };
  const scoring_service = { recalculateForLeadId: vi.fn() };
  const assistant_hook = { handleGuestLead: vi.fn() };
  const user_blocks_service = { areBlockedEitherDirection: vi.fn() };

  const service = new LeadsService(
    vehicle_repository as never,
    lead_repository as never,
    dispatcher as never,
    chat_service as never,
    {} as never,
    {} as never,
    profile_repository as never,
    member_repository as never,
    {} as never,
    scoring_service as never,
    assistant_hook as never,
    {} as never,
    user_blocks_service as never,
  );

  const savedLead = () => {
    expect(lead_repository.save).toHaveBeenCalledTimes(1);
    return (lead_repository.save.mock.calls[0] as [Lead])[0].toPrimitives();
  };
  const notified = () => {
    expect(dispatcher.notify).toHaveBeenCalledTimes(1);
    return (dispatcher.notify.mock.calls[0] as [NotifyInput])[0];
  };
  const expectNothingDone = () => {
    expect(lead_repository.save).not.toHaveBeenCalled();
    expect(dispatcher.notify).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vehicle_repository.findOne.mockResolvedValue(buildVehicle());
    lead_repository.existsRecentCallLead.mockResolvedValue(false);
    member_repository.findMembershipDetailByProfileId.mockResolvedValue(null);
    user_blocks_service.areBlockedEitherDirection.mockResolvedValue(false);
    profile_repository.findOne.mockResolvedValue({
      name: "Luis",
      last_name: "Gómez",
      user: { email: "luis@example.com" },
    });
  });

  it("invitado: guarda el lead y avisa a quien publicó", async () => {
    const result = await service.createCall(guestInput());

    expect(savedLead()).toMatchObject({
      vehicle_id: "veh-1",
      type: "call",
      name: "Ana Pérez",
      email: "ana@example.com",
      phone: "600000000",
      phone_code: "+34",
      message: null,
      profile_id: null,
      seller_profile_id: "seller-1",
      chat_id: null,
    });
    expect(notified()).toMatchObject({
      profile_id: "seller-1",
      category: "lead",
      title: "Un posible comprador te ha llamado",
      body: "Ana Pérez te ha llamado por tu anuncio SEAT Ibiza 1.0 TSI.",
      data: { type: "call", email: "ana@example.com", phone: "600000000" },
    });
    expect(scoring_service.recalculateForLeadId).toHaveBeenCalledWith(result.lead.id);
    expect(result.chat_id).toBeNull();
  });

  it("no crea chat ni activa el asistente de IA", async () => {
    await service.createCall(guestInput());

    expect(chat_service.create).not.toHaveBeenCalled();
    expect(assistant_hook.handleGuestLead).not.toHaveBeenCalled();
  });

  it("con sesión: nombre y correo del perfil ganan al formulario; el teléfono no", async () => {
    await service.createCall(guestInput({ buyer_profile_id: "buyer-1" }));

    expect(savedLead()).toMatchObject({
      name: "Luis Gómez",
      email: "luis@example.com",
      phone: "600000000",
      profile_id: "buyer-1",
    });
  });

  it("con sesión y perfil incompleto: usa los datos del formulario", async () => {
    profile_repository.findOne.mockResolvedValue({
      name: "",
      last_name: null,
      user: { email: "" },
    });

    await service.createCall(guestInput({ buyer_profile_id: "buyer-1" }));

    expect(savedLead()).toMatchObject({
      name: "Ana Pérez",
      email: "ana@example.com",
    });
  });

  it.each([undefined, "", "   "])(
    "sin nombre (%o): nombre anónimo y cuerpo que no repite el título",
    async (name) => {
      await service.createCall(guestInput({ name }));

      expect(savedLead().name).toBe("Un posible comprador");
      expect(notified().body).toBe(
        "Te ha llamado por tu anuncio SEAT Ibiza 1.0 TSI.",
      );
    },
  );

  it.each([
    { phone: undefined, phone_code: "+34" },
    { phone: "", phone_code: "+34" },
    { phone: undefined, phone_code: undefined },
  ])("prefijo sin número equivale a no dar teléfono (%o)", async (phone_data) => {
    await service.createCall(guestInput(phone_data));

    expect(savedLead()).toMatchObject({ phone: null, phone_code: null });
  });

  it("repetido: no guarda ni avisa y responde solo con los datos recibidos", async () => {
    lead_repository.existsRecentCallLead.mockResolvedValue(true);

    const result = await service.createCall(guestInput({ name: "Otro nombre" }));

    expectNothingDone();
    expect(result.lead).toMatchObject({
      type: "call",
      name: "Otro nombre",
      email: "ana@example.com",
    });
  });

  it("la búsqueda de repetidos usa vehículo, correo, teléfono y 60 min", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-23T12:00:00.000Z") });
    try {
      await service.createCall(guestInput({ phone: "611111111" }));
    } finally {
      vi.useRealTimers();
    }

    expect(lead_repository.existsRecentCallLead).toHaveBeenCalledWith({
      vehicle_id: "veh-1",
      email: "ana@example.com",
      phone: "611111111",
      phone_code: "+34",
      since: new Date("2026-12-23T11:00:00.000Z"),
    });
  });

  it("mismo correo con otro teléfono: se guarda y se avisa", async () => {
    lead_repository.existsRecentCallLead.mockImplementation(
      ({ phone }: { phone: string }) => Promise.resolve(phone === "600000000"),
    );

    await service.createCall(guestInput());
    expectNothingDone();

    await service.createCall(guestInput({ phone: "611111111" }));
    expect(savedLead().phone).toBe("611111111");
    expect(notified().data).toMatchObject({ phone: "611111111" });
  });

  it("bloqueado: no guarda ni avisa, con la misma forma de respuesta", async () => {
    const normal = await service.createCall(
      guestInput({ buyer_profile_id: "buyer-1" }),
    );
    lead_repository.save.mockClear();
    dispatcher.notify.mockClear();
    user_blocks_service.areBlockedEitherDirection.mockResolvedValue(true);

    const blocked = await service.createCall(
      guestInput({ buyer_profile_id: "buyer-1" }),
    );

    expectNothingDone();
    expect(user_blocks_service.areBlockedEitherDirection).toHaveBeenCalledWith(
      "buyer-1",
      "seller-1",
    );
    expect(Object.keys(blocked.lead)).toEqual(Object.keys(normal.lead));
    expect(blocked.chat_id).toBeNull();
  });

  it.each([
    [null, "no encontrado"],
    [buildVehicle({ status: "sold" }), "no está disponible para consultas"],
    [buildVehicle({ profile_id: null }), "no está disponible para consultas"],
    [buildVehicle({ profile_id: "buyer-1" }), "tu propio anuncio"],
    [buildVehicle({ show_phone: false }), "El teléfono no está disponible"],
  ])("rechaza anuncios no contactables (caso %#)", async (vehicle, message) => {
    vehicle_repository.findOne.mockResolvedValue(vehicle);

    await expect(
      service.createCall(guestInput({ buyer_profile_id: "buyer-1" })),
    ).rejects.toThrow(message);
    expectNothingDone();
  });

  it("si falla el aviso, el lead queda guardado y el log no lleva datos personales", async () => {
    const log = vi.spyOn(Logger.prototype, "error").mockReturnValue();
    dispatcher.notify.mockRejectedValue(new Error("smtp ana@example.com"));

    const result = await service.createCall(guestInput());

    expect(savedLead().id).toBe(result.lead.id);
    expect(scoring_service.recalculateForLeadId).toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain("ana@example.com");
  });

  it("si falla la puntuación, responde igual", async () => {
    vi.spyOn(Logger.prototype, "error").mockReturnValue();
    scoring_service.recalculateForLeadId.mockRejectedValue(new Error("db"));

    await expect(service.createCall(guestInput())).resolves.toMatchObject({
      chat_id: null,
    });
    expect(notified().category).toBe("lead");
  });
});
