// Debe ir primero: captura también errores al cargar módulos (p. ej. `envs`)
import "./common/fatal-log/register";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

import { AppModule } from "@/app/app.module";
import { envs } from "./common/envs";
import { reportFatal } from "./common/fatal-log/fatal-log";
import { configureSharp } from "./common/sharp-config";

/**
 * Proceso worker: mismo AppModule sin servidor HTTP. Con `APP_ROLE=worker`
 * consume todas las colas BullMQ (imágenes, vídeos, alertas, correo...) fuera
 * del proceso de la API, que solo encola (ver `common/app-role.ts`).
 */
async function bootstrap() {
  const logger = new Logger("Worker");
  if (envs.APP_ROLE === "api") {
    throw new Error(
      "El worker se ha arrancado con APP_ROLE=api: usa APP_ROLE=worker",
    );
  }

  configureSharp();
  const app = await NestFactory.createApplicationContext(AppModule);
  app.enableShutdownHooks();
  logger.log(`Worker listo (APP_ROLE=${envs.APP_ROLE}) 🛠️`);
}

bootstrap().catch(async (error: unknown) => {
  new Logger("Worker").error(
    "No se pudo arrancar el worker",
    error instanceof Error ? error.stack : String(error),
  );
  await reportFatal("bootstrapFailure", error);
  // Salida explícita: conexiones a medio abrir (DB/Redis) mantendrían vivo el
  // proceso y Docker nunca lo reiniciaría.
  // eslint-disable-next-line unicorn/no-process-exit
  process.exit(1);
});
