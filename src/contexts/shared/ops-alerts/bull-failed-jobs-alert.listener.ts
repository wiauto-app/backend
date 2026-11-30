import { WorkerHost } from "@nestjs/bullmq";
import { Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { DiscoveryService } from "@nestjs/core";
import { Job, Worker } from "bullmq";

import { OpsAlertService } from "./ops-alert.service";

/**
 * Avisa cuando un job de BullMQ falla de forma definitiva (reintentos agotados
 * o `UnrecoverableError`). Los fallos intermedios que se van a reintentar no
 * se notifican.
 *
 * Se engancha a todos los processors (`WorkerHost`) del proceso en
 * `onApplicationBootstrap`: `@nestjs/bullmq` crea los workers en
 * `onModuleInit`, así que aquí ya existen. Los processors nuevos quedan
 * cubiertos sin tocar nada.
 */
@Injectable()
export class BullFailedJobsAlertListener implements OnApplicationBootstrap {
  private readonly logger = new Logger(BullFailedJobsAlertListener.name);

  constructor(
    private readonly discovery_service: DiscoveryService,
    private readonly ops_alert_service: OpsAlertService,
  ) {}

  onApplicationBootstrap(): void {
    let attached = 0;
    for (const wrapper of this.discovery_service.getProviders()) {
      const { instance } = wrapper;
      if (!(instance instanceof WorkerHost)) continue;

      try {
        const worker: Worker = instance.worker;
        worker.on("failed", (job: Job | undefined, error: Error) => {
          void this.handleFailed(worker.name, job, error);
        });
        attached += 1;
      } catch {
        // Processor sin worker en este proceso (p. ej. registro manual)
      }
    }
    this.logger.log(`Alertas de jobs fallidos activas en ${attached} colas`);
  }

  async handleFailed(queue_name: string, job: Job | undefined, error: Error): Promise<void> {
    try {
      // El estado es la fuente fiable: cubre reintentos agotados y también
      // `UnrecoverableError`, que falla sin consumir todos los intentos.
      if (job && (await job.getState()) !== "failed") return;

      this.ops_alert_service.notify({
        key: `bull:${queue_name}:${job?.name ?? "?"}:${error.message}`,
        subject: `Job fallido en cola ${queue_name}: ${job?.name ?? "desconocido"}`,
        details: {
          queue: queue_name,
          job_name: job?.name,
          job_id: job?.id,
          attempts_made: job?.attemptsMade,
          max_attempts: job?.opts.attempts ?? 1,
          // Solo las claves: el payload puede llevar datos sensibles (p. ej.
          // contraseñas temporales en la cola de correo). Buscar por job_id.
          data_keys:
            job?.data && typeof job.data === "object" ? Object.keys(job.data as object) : [],
        },
        error,
      });
    } catch (listener_error) {
      this.logger.error(
        `No se pudo evaluar el job fallido de la cola ${queue_name}`,
        listener_error instanceof Error ? listener_error.stack : String(listener_error),
      );
    }
  }
}
