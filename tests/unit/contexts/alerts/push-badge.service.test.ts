import { describe, expect, it, vi } from "vitest";

import { PushBadgeService } from "@/src/contexts/alerts/services/push-badge.service";

describe("PushBadgeService", () => {
  it("excluye los chats con usuarios bloqueados, igual que unread-total", async () => {
    const getUnreadTotal = vi.fn().mockResolvedValue(2);
    const service = new PushBadgeService(
      { getUnreadTotal } as never,
      { countUnreadExcludingCategories: vi.fn().mockResolvedValue(3) } as never,
      { findBlockedPairProfileIds: vi.fn().mockResolvedValue(["blocked-1"]) } as never,
    );

    expect(await service.compute_for_user("user-1")).toBe(5);
    expect(getUnreadTotal).toHaveBeenCalledWith("user-1", ["blocked-1"]);
  });
});
