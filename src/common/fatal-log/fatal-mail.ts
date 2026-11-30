import { readFileSync, writeFileSync } from "fs";
import path from "path";
import { createTransport } from "nodemailer";

/**
 * Aviso por correo de errores fatales.
 *
 * Igual que `fatal-log.ts`, lee `process.env` directamente (no `envs`): si la
 * validación Zod falla al arrancar, también queremos el aviso.
 *
 * Nunca lanza: un fallo enviando el correo no debe tapar el error original.
 */

export interface FatalMailEntry {
  timestamp: string;
  kind: string;
  role: string;
  pid: number;
  node: string;
  environment?: string;
  uptimeSeconds: number;
  memoryRssMb: number;
  error: { name: string; message: string; stack?: string };
}

const SEND_TIMEOUT_MS = 8000;
const DEFAULT_COOLDOWN_MINUTES = 15;

function parseRecipients(): string[] {
  const raw = process.env.FATAL_ALERT_EMAILS ?? process.env.ADMIN_ALERTS_EMAILS ?? "";
  return raw
    .split(",")
    .map((email) => email.trim())
    .filter(Boolean);
}

function cooldownMs(): number {
  const minutes = Number(process.env.FATAL_MAIL_COOLDOWN_MINUTES);
  return (Number.isFinite(minutes) && minutes >= 0 ? minutes : DEFAULT_COOLDOWN_MINUTES) * 60_000;
}

/**
 * Evita una tormenta de correos en un bucle de reinicios (Docker reinicia el
 * contenedor y el mismo error vuelve a ocurrir): el mismo error del mismo rol
 * solo se envía una vez por ventana de enfriamiento. El estado se guarda en
 * disco porque cada reinicio es un proceso nuevo.
 */
function shouldSend(entry: FatalMailEntry, stateFile: string): boolean {
  const signature = `${entry.kind}|${entry.error.name}|${entry.error.message}`;
  const now = Date.now();
  try {
    const state = JSON.parse(readFileSync(stateFile, "utf8")) as {
      signature?: string;
      sentAt?: number;
    };
    if (
      state.signature === signature &&
      typeof state.sentAt === "number" &&
      now - state.sentAt < cooldownMs()
    ) {
      return false;
    }
  } catch {
    // Sin estado previo
  }
  try {
    writeFileSync(stateFile, JSON.stringify({ signature, sentAt: now }), "utf8");
  } catch {
    // Si no se puede guardar el estado, se envía igual
  }
  return true;
}

function buildText(entry: FatalMailEntry): string {
  return [
    `Tipo: ${entry.kind}`,
    `Rol: ${entry.role}`,
    `Entorno: ${entry.environment ?? "-"}`,
    `Fecha: ${entry.timestamp}`,
    `PID: ${entry.pid} · Node ${entry.node}`,
    `Uptime: ${entry.uptimeSeconds}s · RSS: ${entry.memoryRssMb} MB`,
    "",
    `${entry.error.name}: ${entry.error.message}`,
    "",
    entry.error.stack ?? "(sin stack)",
    "",
    "Detalle completo (JSON):",
    JSON.stringify(entry, null, 2),
  ].join("\n");
}

export async function sendFatalMail(entry: FatalMailEntry, logFile: string): Promise<void> {
  try {
    const recipients = parseRecipients();
    const { MAIL_HOST, MAIL_USER, MAIL_PASSWORD } = process.env;
    if (recipients.length === 0 || !MAIL_HOST || !MAIL_USER || !MAIL_PASSWORD) return;

    const stateFile = path.join(path.dirname(logFile), `fatal-mail-${entry.role}.json`);
    if (!shouldSend(entry, stateFile)) return;

    const port = Number(process.env.MAIL_PORT ?? 587);
    const transporter = createTransport({
      host: MAIL_HOST,
      port,
      secure: port === 465,
      auth: { user: MAIL_USER, pass: MAIL_PASSWORD },
      connectionTimeout: SEND_TIMEOUT_MS,
      greetingTimeout: SEND_TIMEOUT_MS,
      socketTimeout: SEND_TIMEOUT_MS,
    });

    const environment = entry.environment ?? "unknown";
    const send = transporter.sendMail({
      from: process.env.MAIL_FROM ?? MAIL_USER,
      to: recipients,
      subject: `[FATAL][${environment}][${entry.role}] ${entry.kind}: ${entry.error.message}`.slice(0, 250),
      text: buildText(entry),
    });

    // Tope duro: el proceso va a salir y no puede quedarse colgado esperando SMTP
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("Timeout enviando correo"));
      }, SEND_TIMEOUT_MS);
      timer.unref();
    });

    try {
      await Promise.race([send, timeout]);
    } finally {
      clearTimeout(timer);
      transporter.close();
    }
  } catch (mailError) {
    // eslint-disable-next-line no-console
    console.error("[FATAL] No se pudo enviar el correo de error fatal", mailError);
  }
}
