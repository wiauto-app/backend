import { randomUUID } from "crypto";

import { Logger } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";

/**
 * Correlación de peticiones cliente ↔ servidor.
 *
 * La app móvil envía `X-Request-Id` (UUID) y lo adjunta en Sentry cuando una
 * petición falla con "Network request failed". Este middleware:
 * - reutiliza ese id (o genera uno si falta o no es válido),
 * - lo devuelve en la respuesta (`X-Request-Id`),
 * - registra la petición al terminar, incluido el caso en que la conexión se
 *   cierra antes de enviar la respuesta (cliente sin red, app suspendida, LB).
 */

export const REQUEST_ID_HEADER = "x-request-id";

/** Peticiones más lentas que esto se registran aunque no traigan id de cliente. */
const SLOW_REQUEST_MS = 5000;

/** Solo ids "seguros" para logs: evita inyección de saltos de línea o ids enormes. */
const VALID_REQUEST_ID = /^[\w-]{8,64}$/;

const logger = new Logger("HTTP");

export type RequestWithId = Request & { requestId?: string };

export function resolveRequestId(headerValue: unknown): {
  requestId: string;
  fromClient: boolean;
} {
  const candidate = Array.isArray(headerValue) ? headerValue[0] : headerValue;

  if (typeof candidate === "string" && VALID_REQUEST_ID.test(candidate)) {
    return { requestId: candidate, fromClient: true };
  }

  return { requestId: randomUUID(), fromClient: false };
}

export type RequestLogOutcome = "completed" | "aborted";

export interface RequestLogEntry {
  requestId: string;
  method: string;
  path: string;
  status: number | null;
  durationMs: number;
  outcome: RequestLogOutcome;
  userId: string | null;
}

/**
 * Decide si se registra la petición: siempre las que traen id de cliente (para
 * poder cruzarlas con Sentry) y, del resto, solo errores 5xx, abortadas o lentas.
 */
export function shouldLogRequest(
  entry: RequestLogEntry,
  fromClient: boolean,
): boolean {
  return (
    fromClient ||
    entry.outcome === "aborted" ||
    (entry.status ?? 0) >= 500 ||
    entry.durationMs >= SLOW_REQUEST_MS
  );
}

export function formatRequestLog(entry: RequestLogEntry): string {
  return JSON.stringify({ event: "http_request", ...entry });
}

function readUserId(request: Request): string | null {
  const user = request.user as { id?: unknown } | undefined;
  return user?.id == null ? null : String(user.id);
}

export function requestIdMiddleware(
  request: RequestWithId,
  response: Response,
  next: NextFunction,
): void {
  const startedAt = process.hrtime.bigint();
  const { requestId, fromClient } = resolveRequestId(
    request.headers[REQUEST_ID_HEADER],
  );

  request.requestId = requestId;
  response.setHeader("X-Request-Id", requestId);

  let logged = false;

  const log = (outcome: RequestLogOutcome) => {
    if (logged) return;
    logged = true;

    const entry: RequestLogEntry = {
      requestId,
      method: request.method,
      // Sin query string: puede contener datos personales (búsquedas, emails).
      path: (request.originalUrl || request.url).split("?")[0],
      status: outcome === "completed" ? response.statusCode : null,
      durationMs: Number((process.hrtime.bigint() - startedAt) / 1_000_000n),
      outcome,
      userId: readUserId(request),
    };

    if (!shouldLogRequest(entry, fromClient)) return;

    const line = formatRequestLog(entry);
    if (outcome === "aborted" || (entry.status ?? 0) >= 500) {
      logger.warn(line);
    } else {
      logger.log(line);
    }
  };

  response.on("finish", () => {
    log("completed");
  });
  // `close` sin `finish`: el socket se cerró antes de enviar la respuesta.
  response.on("close", () => {
    if (!response.writableFinished) log("aborted");
  });

  next();
}
