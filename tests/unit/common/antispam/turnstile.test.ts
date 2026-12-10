import { BadRequestException, type ExecutionContext } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { envs } from "@/src/common/envs";
import {
  TurnstileGuard,
  verifyTurnstileToken,
} from "@/src/common/antispam/turnstile";

const buildContext = (request: Record<string, unknown>): ExecutionContext =>
  ({
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

describe("verifyTurnstileToken", () => {
  it("devuelve booleano sin lanzar", async () => {
    const result = await verifyTurnstileToken("token-de-prueba");
    expect(typeof result).toBe("boolean");
  });
});

describe("TurnstileGuard", () => {
  const original_secret = envs.TURNSTILE_SECRET_KEY;

  afterEach(() => {
    (envs as { TURNSTILE_SECRET_KEY: string }).TURNSTILE_SECRET_KEY =
      original_secret;
    vi.unstubAllGlobals();
  });

  const enableTurnstile = () => {
    (envs as { TURNSTILE_SECRET_KEY: string }).TURNSTILE_SECRET_KEY =
      "secret-de-prueba";
  };

  it("deja pasar a usuarios autenticados sin token ni llamada a Cloudflare", async () => {
    enableTurnstile();
    const fetch_mock = vi.fn();
    vi.stubGlobal("fetch", fetch_mock);

    const guard = new TurnstileGuard();
    const result = await guard.canActivate(
      buildContext({ user: { id: "user-1" }, body: {} }),
    );

    expect(result).toBe(true);
    expect(fetch_mock).not.toHaveBeenCalled();
  });

  it("exige token a invitados", async () => {
    enableTurnstile();

    const guard = new TurnstileGuard();

    await expect(
      guard.canActivate(buildContext({ user: null, body: {} })),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
