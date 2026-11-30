import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { parse } from "dotenv";

/** Servicios de docker-compose (dev.yml) que solo resuelven dentro de la red de Docker. */
const DOCKER_ONLY_HOSTS = new Set(["postgres", "wiauto-postgres"]);

/** Puerto publicado en el host por `dev.yml` (`5433:5432`). */
const DEFAULT_DEV_DB_HOST_PORT = "5433";

const readDotEnvDatabaseUrl = (): string | undefined => {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!existsSync(envPath)) {
    return undefined;
  }
  return parse(readFileSync(envPath)).DATABASE_URL;
};

const isInsideDocker = (): boolean => existsSync("/.dockerenv");

/**
 * URL de la BD de desarrollo para los E2E: la MISMA que usa la app (`DATABASE_URL` de `.env`).
 *
 * - `E2E_DATABASE_URL` sigue sirviendo como override explícito.
 * - Se lee `.env` directamente para no heredar el `DATABASE_URL` de `.env.test` (unitarios).
 * - Si los tests corren en el host y `.env` apunta al servicio Docker (`postgres:5432`),
 *   se traduce a `localhost:<puerto publicado>` (`E2E_DB_HOST_PORT`, por defecto 5433).
 */
export const resolveDevDatabaseUrl = (): string | undefined => {
  const raw =
    process.env.E2E_DATABASE_URL ??
    readDotEnvDatabaseUrl() ??
    process.env.DATABASE_URL;

  if (!raw) {
    return undefined;
  }

  const url = new URL(raw);
  if (!isInsideDocker() && DOCKER_ONLY_HOSTS.has(url.hostname)) {
    url.hostname = "localhost";
    url.port = process.env.E2E_DB_HOST_PORT ?? DEFAULT_DEV_DB_HOST_PORT;
  }

  return url.toString();
};
