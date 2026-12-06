import { EventEmitter } from "events";

import { Logger } from "@nestjs/common";
import type { NextFunction, Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  formatRequestLog,
  requestIdMiddleware,
  resolveRequestId,
  shouldLogRequest,
  type RequestLogEntry,
  type RequestWithId,
} from "@/src/common/request-id/request-id.middleware";

const noop = vi.fn();

const CLIENT_ID = "3f2b8c1e-9a4d-4e7b-8c2f-1a2b3c4d5e6f";

function buildEntry(overrides: Partial<RequestLogEntry> = {}): RequestLogEntry {
  return {
    requestId: CLIENT_ID,
    method: "GET",
    path: "/vehicles",
    status: 200,
    durationMs: 40,
    outcome: "completed",
    userId: null,
    ...overrides,
  };
}

function buildResponse() {
  // Express Response es un EventEmitter de Node; EventTarget no tiene `emit`.
  // eslint-disable-next-line unicorn/prefer-event-target
  const emitter = new EventEmitter();
  const headers: Record<string, string> = {};
  const response = Object.assign(emitter, {
    statusCode: 200,
    writableFinished: false,
    setHeader: (name: string, value: string) => {
      headers[name] = value;
    },
  });
  return { response, headers };
}

describe("resolveRequestId", () => {
  it("reutiliza un id válido enviado por el cliente", () => {
    expect(resolveRequestId(CLIENT_ID)).toEqual({
      requestId: CLIENT_ID,
      fromClient: true,
    });
  });

  it("genera uno nuevo si falta o trae caracteres no permitidos", () => {
    for (const value of [undefined, "", "abc\ninjected-line", "x".repeat(65)]) {
      const result = resolveRequestId(value);
      expect(result.fromClient).toBe(false);
      expect(result.requestId).toMatch(/^[\da-f-]{36}$/);
    }
  });
});

describe("shouldLogRequest", () => {
  it("registra siempre las peticiones con id de cliente", () => {
    expect(shouldLogRequest(buildEntry(), true)).toBe(true);
  });

  it("sin id de cliente solo registra 5xx, abortadas o lentas", () => {
    expect(shouldLogRequest(buildEntry(), false)).toBe(false);
    expect(shouldLogRequest(buildEntry({ status: 404 }), false)).toBe(false);
    expect(shouldLogRequest(buildEntry({ status: 502 }), false)).toBe(true);
    expect(
      shouldLogRequest(buildEntry({ outcome: "aborted", status: null }), false),
    ).toBe(true);
    expect(shouldLogRequest(buildEntry({ durationMs: 6000 }), false)).toBe(true);
  });
});

describe("requestIdMiddleware", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("propaga el id y registra la petición completada sin query string", () => {
    const logSpy = vi.spyOn(Logger.prototype, "log").mockImplementation(noop);
    const { response, headers } = buildResponse();
    const request = {
      method: "POST",
      originalUrl: "/auth/login?email=user@example.com",
      url: "/auth/login",
      headers: { "x-request-id": CLIENT_ID },
      user: { id: 42 },
    } as unknown as RequestWithId;
    const next = vi.fn() as NextFunction;

    requestIdMiddleware(request, response as unknown as Response, next);
    response.writableFinished = true;
    response.emit("finish");
    response.emit("close");

    expect(next).toHaveBeenCalledOnce();
    expect(request.requestId).toBe(CLIENT_ID);
    expect(headers["X-Request-Id"]).toBe(CLIENT_ID);
    expect(logSpy).toHaveBeenCalledOnce();

    const logged = JSON.parse(String(logSpy.mock.calls[0][0])) as RequestLogEntry;
    expect(logged).toMatchObject({
      requestId: CLIENT_ID,
      method: "POST",
      path: "/auth/login",
      status: 200,
      outcome: "completed",
      userId: "42",
    });
  });

  it("marca como abortada la conexión cerrada antes de responder", () => {
    const warnSpy = vi.spyOn(Logger.prototype, "warn").mockImplementation(noop);
    const { response } = buildResponse();
    const request = {
      method: "GET",
      originalUrl: "/vehicles",
      url: "/vehicles",
      headers: { "x-request-id": CLIENT_ID },
    } as unknown as RequestWithId;

    requestIdMiddleware(request, response as unknown as Response, vi.fn());
    response.emit("close");

    expect(warnSpy).toHaveBeenCalledOnce();
    const logged = JSON.parse(String(warnSpy.mock.calls[0][0])) as RequestLogEntry;
    expect(logged).toMatchObject({ outcome: "aborted", status: null });
  });
});

describe("formatRequestLog", () => {
  it("emite una línea JSON con el tipo de evento", () => {
    expect(JSON.parse(formatRequestLog(buildEntry()))).toMatchObject({
      event: "http_request",
      requestId: CLIENT_ID,
    });
  });
});
