import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.fn();
const close = vi.fn();

vi.mock("nodemailer", () => ({
  createTransport: vi.fn(() => ({ sendMail, close })),
}));

import { sendFatalMail, type FatalMailEntry } from "@/src/common/fatal-log/fatal-mail";

const ENV_KEYS = [
  "FATAL_ALERT_EMAILS",
  "ADMIN_ALERTS_EMAILS",
  "MAIL_HOST",
  "MAIL_USER",
  "MAIL_PASSWORD",
  "FATAL_MAIL_COOLDOWN_MINUTES",
] as const;

function buildEntry(message = "boom"): FatalMailEntry {
  return {
    timestamp: "2026-11-30T10:00:00.000Z",
    kind: "uncaughtException",
    role: "api",
    pid: 1,
    node: "v22.0.0",
    environment: "production",
    uptimeSeconds: 10,
    memoryRssMb: 100,
    error: { name: "Error", message, stack: "Error: boom\n    at x" },
  };
}

describe("sendFatalMail", () => {
  let dir: string;
  let logFile: string;
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "fatal-mail-"));
    logFile = path.join(dir, "fatal-api.log");
    for (const key of ENV_KEYS) saved[key] = process.env[key];
    process.env.ADMIN_ALERTS_EMAILS = "a@example.com, b@example.com";
    delete process.env.FATAL_ALERT_EMAILS;
    delete process.env.FATAL_MAIL_COOLDOWN_MINUTES;
    process.env.MAIL_HOST = "smtp.example.com";
    process.env.MAIL_USER = "user";
    process.env.MAIL_PASSWORD = "pass";
    sendMail.mockReset().mockResolvedValue({});
    close.mockReset();
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) Reflect.deleteProperty(process.env, key);
      else process.env[key] = saved[key];
    }
  });

  it("envía el error a los destinatarios de ADMIN_ALERTS_EMAILS", async () => {
    await sendFatalMail(buildEntry(), logFile);

    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toEqual(["a@example.com", "b@example.com"]);
    expect(mail.subject).toContain("[FATAL][production][api] uncaughtException: boom");
    expect(mail.text).toContain("Error: boom");
    expect(close).toHaveBeenCalled();
  });

  it("prioriza FATAL_ALERT_EMAILS", async () => {
    process.env.FATAL_ALERT_EMAILS = "ops@example.com";

    await sendFatalMail(buildEntry(), logFile);

    expect(sendMail.mock.calls[0][0].to).toEqual(["ops@example.com"]);
  });

  it("no envía sin configuración SMTP o sin destinatarios", async () => {
    delete process.env.MAIL_HOST;
    await sendFatalMail(buildEntry(), logFile);

    process.env.MAIL_HOST = "smtp.example.com";
    process.env.ADMIN_ALERTS_EMAILS = "";
    await sendFatalMail(buildEntry(), logFile);

    expect(sendMail).not.toHaveBeenCalled();
  });

  it("no repite el mismo error dentro del enfriamiento, pero sí uno distinto", async () => {
    await sendFatalMail(buildEntry("boom"), logFile);
    await sendFatalMail(buildEntry("boom"), logFile);
    await sendFatalMail(buildEntry("otro"), logFile);

    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it("no lanza si el envío falla", async () => {
    sendMail.mockRejectedValue(new Error("SMTP caído"));
    const consoleError = vi.spyOn(console, "error").mockReturnValue();

    await expect(sendFatalMail(buildEntry(), logFile)).resolves.toBeUndefined();

    consoleError.mockRestore();
  });
});
