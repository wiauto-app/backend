import { WorkerHost } from "@nestjs/bullmq";
import { Logger } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BullFailedJobsAlertListener } from "@/src/contexts/shared/ops-alerts/bull-failed-jobs-alert.listener";

class FakeProcessor extends WorkerHost {
  process(): Promise<void> {
    return Promise.resolve();
  }
}

describe("BullFailedJobsAlertListener", () => {
  const ops_alert_service = { notify: vi.fn() };

  const buildJob = (state: string) => ({
    id: "42",
    name: "send-mail",
    attemptsMade: 3,
    opts: { attempts: 3 },
    data: { to: "x@example.com" },
    getState: vi.fn().mockResolvedValue(state),
  });

  const createListener = (providers: unknown[] = []) =>
    new BullFailedJobsAlertListener(
      { getProviders: () => providers.map((instance) => ({ instance })) } as never,
      ops_alert_service as never,
    );

  beforeEach(() => {
    ops_alert_service.notify.mockReset();
    vi.spyOn(Logger.prototype, "log").mockReturnValue();
  });

  it("alerta cuando el job queda en failed (reintentos agotados)", async () => {
    await createListener().handleFailed("outbound-mail", buildJob("failed") as never, new Error("SMTP"));

    expect(ops_alert_service.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "bull:outbound-mail:send-mail:SMTP",
        details: expect.objectContaining({ queue: "outbound-mail", job_id: "42" }),
      }),
    );
  });

  it("no alerta si el job se va a reintentar", async () => {
    await createListener().handleFailed("outbound-mail", buildJob("delayed") as never, new Error("SMTP"));

    expect(ops_alert_service.notify).not.toHaveBeenCalled();
  });

  it("se engancha al evento failed de cada WorkerHost y omite el resto", () => {
    const processor = new FakeProcessor();
    const on = vi.fn();
    Object.assign(processor, { _worker: { name: "outbound-mail", on } });
    const without_worker = new FakeProcessor();

    createListener([processor, without_worker, { other: true }, undefined]).onApplicationBootstrap();

    expect(on).toHaveBeenCalledWith("failed", expect.any(Function));
  });
});
