import { describe, expect, it, vi } from "vitest";
import type { Queue } from "bullmq";

import { ProactiveAlertsBootstrapService } from "@/src/contexts/proactive-alerts/queues/proactive-alerts-bootstrap.service";
import {
  PROACTIVE_ALERTS_JOB_DAILY,
  PROACTIVE_ALERTS_LEGACY_JOB_WEEKLY,
  PROACTIVE_ALERTS_LEGACY_JOB_WEEKLY_PATTERN,
} from "@/src/contexts/proactive-alerts/queues/proactive-alerts.queue.constants";

describe("ProactiveAlertsBootstrapService", () => {
  it("programa solo el batch diario y elimina el repeatable semanal retirado", async () => {
    const queue = {
      add: vi.fn().mockResolvedValue(null),
      removeRepeatable: vi.fn().mockResolvedValue(true),
    };
    const service = new ProactiveAlertsBootstrapService(queue as unknown as Queue);

    await service.onModuleInit();

    expect(queue.add).toHaveBeenCalledTimes(1);
    expect(queue.add).toHaveBeenCalledWith(
      PROACTIVE_ALERTS_JOB_DAILY,
      {},
      expect.objectContaining({ repeat: { pattern: "0 9 * * *" } }),
    );
    expect(queue.removeRepeatable).toHaveBeenCalledWith(
      PROACTIVE_ALERTS_LEGACY_JOB_WEEKLY,
      { pattern: PROACTIVE_ALERTS_LEGACY_JOB_WEEKLY_PATTERN },
      PROACTIVE_ALERTS_LEGACY_JOB_WEEKLY,
    );
  });
});
