import type { Provider } from "@nestjs/common";

import { envs } from "./envs";

type AppRole = typeof envs.APP_ROLE;

/**
 * Los procesadores BullMQ y los bootstraps de jobs repetibles solo corren en
 * `worker` (producción) o `all` (desarrollo local). La API (`api`) únicamente
 * encola: así el trabajo pesado (sharp, FFmpeg, lotes de alertas) no compite
 * con las peticiones HTTP por CPU, event loop ni conexiones a la DB.
 *
 * Las colas (`BullModule.registerQueue`) se siguen registrando en todos los
 * roles para que la API pueda encolar.
 */
export function runsBackgroundJobs(role: AppRole = envs.APP_ROLE): boolean {
  return role !== "api";
}

/** Devuelve los providers solo en procesos que ejecutan jobs en segundo plano. */
export function backgroundJobProviders(
  providers: Provider[],
  role: AppRole = envs.APP_ROLE,
): Provider[] {
  return runsBackgroundJobs(role) ? providers : [];
}
