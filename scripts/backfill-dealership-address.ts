/**
 * Rellena SOLO `province` y `municipality` de concesionarios existentes con
 * PostGIS (polígonos propios de `provinces` y `municipalities`). No llama a Google.
 * Usa `DATABASE_URL_MIGRATION` del .env (igual que `seed-spain-demo-vehicles.ts`).
 *
 * Filas candidatas:
 * - con `lat` y `lng`;
 * - con las 8 columnas de `address_details` a null (idempotente: una fila ya
 *   rellenada no vuelve a entrar);
 * - fuera del punto por defecto de Madrid (40.4168, -3.7038, redondeado a 4
 *   decimales): quizá nadie lo eligió.
 *
 * Requiere la migración `DealershipAddressDetails1795300000000`.
 *
 * Uso:
 *   pnpm backfill:dealership-address -- --dry-run   (solo cuenta, no escribe)
 *   pnpm backfill:dealership-address
 */

/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call -- script CLI con driver pg */
/* eslint-disable unicorn/no-process-exit, @typescript-eslint/use-unknown-in-catch-callback-variable, unicorn/catch-error-name */

import { config } from "dotenv";
import { Client } from "pg";

config();

const dry_run = process.argv.includes("--dry-run");

const DEFAULT_LAT = 40.4168;
const DEFAULT_LNG = -3.7038;

interface candidate_row {
  id: string;
  name: string;
  lat: string;
  lng: string;
}

interface location_row {
  name: string;
}

const EMPTY_DETAILS_SQL = `
  d."route" IS NULL AND d."street_number" IS NULL AND d."address_extra" IS NULL
  AND d."postal_code" IS NULL AND d."neighborhood" IS NULL AND d."district" IS NULL
  AND d."municipality" IS NULL AND d."province" IS NULL
`;

const IS_DEFAULT_POINT_SQL = `
  ROUND(d."lat"::numeric, 4) = ROUND($1::numeric, 4)
  AND ROUND(d."lng"::numeric, 4) = ROUND($2::numeric, 4)
`;

/** Mismas consultas que `PostgisLocationResolver` (polígono más pequeño que contiene el punto). */
async function resolve_province(
  client: Client,
  lng: number,
  lat: number,
): Promise<string | null> {
  const result = await client.query<location_row>(
    `SELECT p.name
     FROM provinces p
     WHERE ST_Intersects(
       ST_SetSRID(ST_MakePoint(CAST($1 AS double precision), CAST($2 AS double precision)), 4326),
       p.geom
     )
     ORDER BY ST_Area(p.geom) ASC
     LIMIT 1`,
    [lng, lat],
  );
  return result.rows[0]?.name ?? null;
}

async function resolve_municipality(
  client: Client,
  lng: number,
  lat: number,
): Promise<string | null> {
  const result = await client.query<location_row>(
    `SELECT COALESCE(m.name, m.slug) AS name
     FROM municipalities m
     WHERE ST_Intersects(
       ST_SetSRID(ST_MakePoint(CAST($1 AS double precision), CAST($2 AS double precision)), 4326),
       m.geom
     )
     ORDER BY ST_Area(m.geom) ASC
     LIMIT 1`,
    [lng, lat],
  );
  return result.rows[0]?.name ?? null;
}

async function count(client: Client, sql: string, params: unknown[] = []): Promise<number> {
  const result = await client.query<{ count: string }>(sql, params);
  return Number(result.rows[0]?.count ?? 0);
}

async function main(): Promise<void> {
  const db_url = process.env.DATABASE_URL_MIGRATION;
  if (!db_url) {
    throw new Error("DATABASE_URL_MIGRATION no definida (revisa .env).");
  }

  const client = new Client({ connectionString: db_url });
  await client.connect();

  try {
    const total = await count(client, `SELECT COUNT(*) AS count FROM dealerships`);
    const without_point = await count(
      client,
      `SELECT COUNT(*) AS count FROM dealerships d WHERE d."lat" IS NULL OR d."lng" IS NULL`,
    );
    const default_point = await count(
      client,
      `SELECT COUNT(*) AS count FROM dealerships d
       WHERE d."lat" IS NOT NULL AND d."lng" IS NOT NULL AND ${IS_DEFAULT_POINT_SQL}`,
      [DEFAULT_LAT, DEFAULT_LNG],
    );
    const already_filled = await count(
      client,
      `SELECT COUNT(*) AS count FROM dealerships d WHERE NOT (${EMPTY_DETAILS_SQL})`,
    );

    const candidates = await client.query<candidate_row>(
      `SELECT d."id", d."name", d."lat", d."lng"
       FROM dealerships d
       WHERE d."lat" IS NOT NULL AND d."lng" IS NOT NULL
         AND (${EMPTY_DETAILS_SQL})
         AND NOT (${IS_DEFAULT_POINT_SQL})
       ORDER BY d."created_at" ASC`,
      [DEFAULT_LAT, DEFAULT_LNG],
    );

    console.log(`Concesionarios: ${total}`);
    console.log(`  sin coordenadas (omitidos): ${without_point}`);
    console.log(`  en el punto por defecto de Madrid (omitidos): ${default_point}`);
    console.log(`  con dirección detallada ya rellenada (omitidos): ${already_filled}`);
    console.log(`  candidatos: ${candidates.rows.length}`);

    let updated = 0;
    let unresolved = 0;

    for (const row of candidates.rows) {
      const lat = Number(row.lat);
      const lng = Number(row.lng);
      const [province, municipality] = await Promise.all([
        resolve_province(client, lng, lat),
        resolve_municipality(client, lng, lat),
      ]);

      if (!province && !municipality) {
        unresolved += 1;
        console.log(`sin resultado PostGIS [${row.id}] ${row.name} (${lat}, ${lng})`);
        continue;
      }

      console.log(
        `${dry_run ? "[dry-run] " : ""}[${row.id}] ${row.name} → ${municipality ?? "-"} (${province ?? "-"})`,
      );

      if (!dry_run) {
        // Se repite la condición de vacío para no pisar datos guardados entre medias.
        const result = await client.query(
          `UPDATE dealerships d
           SET "municipality" = $2, "province" = $3
           WHERE d."id" = $1 AND (${EMPTY_DETAILS_SQL})`,
          [row.id, municipality, province],
        );
        updated += result.rowCount ?? 0;
      } else {
        updated += 1;
      }
    }

    console.log(
      `${dry_run ? "Dry-run: se actualizarían" : "Actualizados"}: ${updated}; sin resultado PostGIS: ${unresolved}.`,
    );
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
