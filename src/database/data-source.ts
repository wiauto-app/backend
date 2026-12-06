import { DataSource, DataSourceOptions } from "typeorm"

import { config } from "dotenv"
// import { fileURLToPath } from 'node:url';
// import path from 'node:path';


config()

// const __filename = fileURLToPath(import.meta.url);
// const __dirname = path.dirname(__filename);

/**
 * Pool de `pg` por rol de proceso (lee `process.env` igual que el resto del
 * archivo). Sin esto el pool es de 10 conexiones compartidas entre HTTP y jobs,
 * y una petición espera indefinidamente si están todas ocupadas.
 *
 * - API: más conexiones y `statement_timeout` = timeout del cliente (30 s):
 *   pasado ese tiempo nadie espera la respuesta.
 * - Worker: menos conexiones y consultas largas permitidas (lotes de alertas).
 * Total ~30 conexiones, por debajo del `max_connections` (100) de Postgres.
 */
const isWorkerProcess = process.env.APP_ROLE === "worker"

const poolOptions = {
  max: isWorkerProcess ? 10 : 20,
  /** Falla rápido si no hay conexión libre en vez de colgar la petición. */
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30_000,
  statement_timeout: isWorkerProcess ? 120_000 : 30_000,
  /** Libera conexiones con una transacción abierta y abandonada. */
  idle_in_transaction_session_timeout: 60_000,
}

export const typeOrmConfig: DataSourceOptions = {
  type: "postgres",
  url: process.env.DATABASE_URL,
  entities: [__dirname + '/../**/*.entity{.ts,.js}'],
  migrations: [__dirname + '/../database/migrations/**/*{.ts,.js}'],
  synchronize: false,
  logging: false,
  extra: poolOptions,
}

export const AppDataSource = new DataSource(typeOrmConfig)
