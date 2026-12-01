import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { emitter_emit, emitter_to, emitter_of } = vi.hoisted(() => {
  const emitter_emit = vi.fn();
  const emitter_to = vi.fn(() => ({ emit: emitter_emit }));
  const emitter_of = vi.fn(() => ({ to: emitter_to }));
  return { emitter_emit, emitter_to, emitter_of };
});

vi.mock("@socket.io/redis-emitter", () => ({
  Emitter: vi.fn(() => ({ of: emitter_of })),
}));

vi.mock("ioredis", () => ({
  Redis: vi.fn(() => ({ on: vi.fn(), quit: vi.fn().mockResolvedValue("OK") })),
}));

import type { NotificationGateway as NotificationGatewayClass } from "@/src/contexts/alerts/gateways/notification.gateway";
import { NOTIFICATION_SOCKET_EVENTS } from "@/src/contexts/alerts/gateways/notification-socket.events";
import type { WsJwtGuard } from "@/src/contexts/auth/guards/ws-jwt.guard";
import type { PrimitiveNotification } from "@/src/contexts/alerts/types/notification";

const notification = {
  id: "notif-1",
  profile_id: "user-1",
} as PrimitiveNotification;

// La suite corre con `isolate: false`: otro archivo puede haber cargado ya el
// gateway con el Emitter/ioredis reales. Se recarga tras registrar los mocks.
let NotificationGateway: typeof NotificationGatewayClass;

const buildGateway = () => new NotificationGateway({} as WsJwtGuard);

describe("NotificationGateway.emitNew", () => {
  beforeAll(async () => {
    vi.resetModules();
    // eslint-disable-next-line node/no-unsupported-features/es-syntax -- Node 22 soporta import() dinámico
    ({ NotificationGateway } = await import(
      "@/src/contexts/alerts/gateways/notification.gateway"
    ));
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("emite directo cuando hay servidor Socket.IO (API)", () => {
    const gateway = buildGateway();
    const emit = vi.fn();
    const to = vi.fn(() => ({ emit }));
    gateway.server = { to } as never;

    gateway.emitNew(notification);

    expect(to).toHaveBeenCalledWith("user:user-1");
    expect(emit).toHaveBeenCalledWith(
      NOTIFICATION_SOCKET_EVENTS.NEW,
      notification,
    );
    expect(emitter_of).not.toHaveBeenCalled();
  });

  it("usa redis-emitter cuando no hay servidor (worker)", () => {
    const gateway = buildGateway();
  
    expect(gateway.server).toBeNull();
  
    gateway.emitNew(notification);
  
    expect(emitter_of).toHaveBeenCalledWith("/notifications");
    expect(emitter_to).toHaveBeenCalledWith("user:user-1");
    expect(emitter_emit).toHaveBeenCalledWith(
      NOTIFICATION_SOCKET_EVENTS.NEW,
      notification,
    );
  });

  it("no lanza si el emit falla", () => {
    const gateway = buildGateway();
    emitter_emit.mockImplementationOnce(() => {
      throw new Error("redis caído");
    });

    expect(() => {
      gateway.emitNew(notification);
    }).not.toThrow();
  });
});
