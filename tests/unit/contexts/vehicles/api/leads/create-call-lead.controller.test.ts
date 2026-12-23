import type { Server } from "node:http";

import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { ThrottlerModule } from "@nestjs/throttler";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/contexts/vehicles/repositories/typeorm.vehicle-repository", () => ({
  TypeOrmVehicleRepository: vi.fn(),
}));

import { OptionalJwtGuard } from "@/src/contexts/auth/guards/optional-jwt.guard";
import { CreateCallLeadController } from "@/src/contexts/vehicles/api/v1/leads/create-call-lead.controller";
import { LeadsService } from "@/src/contexts/vehicles/services/leads.service";

const VEHICLE_ID = "11111111-1111-4111-8111-111111111111";

describe("POST /v1/vehicles/:vehicle_id/leads/call", () => {
  const leads_service = { createCall: vi.fn() };
  let app: INestApplication<Server>;

  const post = (body: Record<string, unknown>, vehicle_id = VEHICLE_ID) =>
    request(app.getHttpServer())
      .post(`/v1/vehicles/${vehicle_id}/leads/call`)
      .send(body);

  beforeAll(async () => {
    const module_ref = await Test.createTestingModule({
      // Límite alto: aquí se prueba la validación, no el throttler.
      imports: [ThrottlerModule.forRoot([{ name: "other", ttl: 1000, limit: 1000 }])],
      controllers: [CreateCallLeadController],
      providers: [{ provide: LeadsService, useValue: leads_service }],
    })
      .overrideGuard(OptionalJwtGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = module_ref.createNestApplication({ logger: false });
    app.useGlobalPipes(
      // Misma configuración que `main.ts`: la conversión implícita cambia lo que se valida.
      new ValidationPipe({
        whitelist: true,
        forbidUnknownValues: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.resetAllMocks();
    leads_service.createCall.mockResolvedValue({ lead: {}, chat_id: null });
  });

  it.each([
    { email: "ana@example.com" },
    { email: "ana@example.com", name: "", phone: "", phone_code: "" },
    { email: "ana@example.com", phone_code: "+34" },
    { email: "ana@example.com", name: "Ana", phone: "600000000", phone_code: "+34" },
  ])("acepta %o", async (body) => {
    const response = await post({ ...body, accepted_terms: true });

    expect(response.status).toBe(201);
    expect(leads_service.createCall).toHaveBeenCalledWith(
      expect.objectContaining({ ...body, vehicle_id: VEHICLE_ID }),
    );
  });

  it.each([
    { accepted_terms: true },
    { email: "no-es-correo", accepted_terms: true },
    { email: "ana@example.com" },
    { email: "ana@example.com", accepted_terms: false },
    { email: "ana@example.com", accepted_terms: "false" },
    { email: "ana@example.com", accepted_terms: "true" },
    { email: "ana@example.com", accepted_terms: 1 },
    { email: "ana@example.com", accepted_terms: null },
    { email: "ana@example.com", accepted_terms: true, phone: "600000000" },
    { email: "ana@example.com", accepted_terms: true, phone: "600000000", phone_code: "" },
    { email: "ana@example.com", accepted_terms: true, name: "a".repeat(151) },
  ])("rechaza %o", async (body) => {
    const response = await post(body);

    expect(response.status).toBe(400);
    expect(leads_service.createCall).not.toHaveBeenCalled();
  });

  it("rechaza un vehicle_id que no es UUID", async () => {
    const response = await post(
      { email: "ana@example.com", accepted_terms: true },
      "no-uuid",
    );

    expect(response.status).toBe(400);
  });

  it("honeypot relleno: éxito falso de tipo call sin llegar al servicio", async () => {
    const response = await post({ email: "bot@example.com", hp_website: "x" });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      lead: { type: "call", name: "Un posible comprador", email: "bot@example.com" },
      chat_id: null,
    });
    expect(leads_service.createCall).not.toHaveBeenCalled();
  });
});
