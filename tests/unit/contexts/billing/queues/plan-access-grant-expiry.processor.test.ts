import { vi } from "vitest";

vi.mock(
  "@/src/contexts/vehicles/repositories/typeorm.vehicle-repository",
  () => ({
    TypeOrmVehicleRepository: class TypeOrmVehicleRepository {
      readonly mocked = true;
    },
  }),
);

import {
  PlanAccessGrantExpiryBootstrapService,
  PlanAccessGrantExpiryProcessor,
} from "@/src/contexts/billing/queues/plan-access-grant-expiry.processor";
import {
  PLAN_ACCESS_GRANT_EXPIRY_JOB,
  PLAN_ACCESS_GRANT_EXPIRY_REMINDER_JOB,
} from "@/src/contexts/billing/queues/plan-access-grant-expiry.queue.constants";

const createProcessor = () => {
  const plan_access_grants_service = {
    processExpiredGrants: vi.fn().mockResolvedValue(2),
    processExpiryReminders: vi.fn().mockResolvedValue(3),
  };
  const processor = new PlanAccessGrantExpiryProcessor(
    plan_access_grants_service as never,
  );
  return { processor, plan_access_grants_service };
};

describe("PlanAccessGrantExpiryProcessor", () => {
  it("procesa los grants vencidos con el job de vencimiento", async () => {
    const { processor, plan_access_grants_service } = createProcessor();

    await processor.process({ name: PLAN_ACCESS_GRANT_EXPIRY_JOB } as never);

    expect(plan_access_grants_service.processExpiredGrants).toHaveBeenCalledTimes(1);
    expect(plan_access_grants_service.processExpiryReminders).not.toHaveBeenCalled();
  });

  it("envía los avisos con el job de recordatorios", async () => {
    const { processor, plan_access_grants_service } = createProcessor();

    await processor.process({ name: PLAN_ACCESS_GRANT_EXPIRY_REMINDER_JOB } as never);

    expect(plan_access_grants_service.processExpiryReminders).toHaveBeenCalledTimes(1);
    expect(plan_access_grants_service.processExpiredGrants).not.toHaveBeenCalled();
  });

  it("rechaza jobs desconocidos", async () => {
    const { processor } = createProcessor();

    await expect(processor.process({ name: "otro" } as never)).rejects.toThrow(
      "Trabajo de vencimiento de grants desconocido: otro",
    );
  });
});

describe("PlanAccessGrantExpiryBootstrapService", () => {
  it("registra ambos jobs repetibles en hora de Madrid", async () => {
    const queue = { add: vi.fn().mockResolvedValue(undefined) };
    const bootstrap = new PlanAccessGrantExpiryBootstrapService(queue as never);

    await bootstrap.onModuleInit();

    expect(queue.add).toHaveBeenCalledWith(
      PLAN_ACCESS_GRANT_EXPIRY_JOB,
      {},
      expect.objectContaining({
        jobId: PLAN_ACCESS_GRANT_EXPIRY_JOB,
        repeat: { pattern: "0 3 * * *", tz: "Europe/Madrid" },
      }),
    );
    expect(queue.add).toHaveBeenCalledWith(
      PLAN_ACCESS_GRANT_EXPIRY_REMINDER_JOB,
      {},
      expect.objectContaining({
        jobId: PLAN_ACCESS_GRANT_EXPIRY_REMINDER_JOB,
        repeat: { pattern: "0 9 * * *", tz: "Europe/Madrid" },
      }),
    );
  });
});
