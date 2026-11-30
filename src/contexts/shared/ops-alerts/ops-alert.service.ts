import { Injectable, Logger } from "@nestjs/common";
import { MailerService } from "@nestjs-modules/mailer";

import { envs } from "@/src/common/envs";

export interface OpsAlert {
  /**
   * Agrupa alertas equivalentes: la misma clave solo se envía una vez por
   * ventana de enfriamiento. Incluir el tipo de fallo y el mensaje de error,
   * no ids únicos (si no, cada repetición del mismo bug genera un correo).
   */
  key: string;
  subject: string;
  details: Record<string, unknown>;
  error?: unknown;
}

export const OPS_ALERT_COOLDOWN_MS = 15 * 60 * 1000;

/** Evita que el Map crezca sin límite si llegan muchas claves distintas. */
const MAX_TRACKED_KEYS = 500;

interface ThrottleState {
  last_sent_at: number;
  suppressed: number;
}

/**
 * Alertas operativas por correo para errores que requieren acción humana.
 *
 * Envía directo por SMTP (no por la cola de correo): si Redis o las colas son
 * lo que está fallando, la alerta tiene que salir igual.
 *
 * `notify` nunca lanza ni bloquea al llamador: un fallo avisando no debe
 * cambiar el resultado de la operación original.
 */
@Injectable()
export class OpsAlertService {
  private readonly logger = new Logger(OpsAlertService.name);
  private readonly throttle = new Map<string, ThrottleState>();

  constructor(private readonly mailer_service: MailerService) {}

  notify(alert: OpsAlert): void {
    void this.send(alert);
  }

  /** Expuesto para tests; en código de aplicación usar `notify`. */
  async send(alert: OpsAlert, now = Date.now()): Promise<boolean> {
    try {
      const recipients = envs.ERROR_ALERTS_EMAILS;
      if (recipients.length === 0) return false;

      const suppressed = this.consumeThrottle(alert.key, now);
      if (suppressed === null) return false;

      await this.mailer_service.sendMail({
        to: recipients,
        subject: `[ALERTA][${envs.ENVIRONMENT}] ${alert.subject}`.slice(0, 250),
        text: this.buildText(alert, suppressed),
      });
      return true;
    } catch (error) {
      this.logger.error(
        `No se pudo enviar la alerta operativa "${alert.subject}"`,
        error instanceof Error ? error.stack : String(error),
      );
      return false;
    }
  }

  /**
   * Devuelve cuántas alertas iguales se omitieron desde el último envío, o
   * `null` si esta también debe omitirse.
   */
  private consumeThrottle(key: string, now: number): number | null {
    const state = this.throttle.get(key);
    if (state && now - state.last_sent_at < OPS_ALERT_COOLDOWN_MS) {
      state.suppressed += 1;
      return null;
    }

    if (!state && this.throttle.size >= MAX_TRACKED_KEYS) {
      for (const [tracked_key, tracked] of this.throttle) {
        if (now - tracked.last_sent_at >= OPS_ALERT_COOLDOWN_MS) {
          this.throttle.delete(tracked_key);
        }
      }
    }

    this.throttle.set(key, { last_sent_at: now, suppressed: 0 });
    return state?.suppressed ?? 0;
  }

  private buildText(alert: OpsAlert, suppressed: number): string {
    const lines = [
      alert.subject,
      "",
      `Entorno: ${envs.ENVIRONMENT}`,
      `Rol: ${envs.APP_ROLE}`,
      `Fecha: ${new Date().toISOString()}`,
    ];

    if (suppressed > 0) {
      lines.push(
        `Repeticiones omitidas desde la alerta anterior: ${suppressed}`,
      );
    }

    lines.push("", "Detalle:");
    for (const [key, value] of Object.entries(alert.details)) {
      lines.push(`- ${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
    }

    if (alert.error !== undefined) {
      lines.push(
        "",
        "Error:",
        alert.error instanceof Error
          ? (alert.error.stack ?? `${alert.error.name}: ${alert.error.message}`)
          : String(alert.error),
      );
    }

    lines.push(
      "",
      `Las alertas iguales se agrupan: como máximo una cada ${OPS_ALERT_COOLDOWN_MS / 60_000} min por proceso.`,
    );
    return lines.join("\n");
  }
}
