import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { envs } from "@/src/common/envs";
import {
  OPS_ALERT_COOLDOWN_MS,
  OpsAlertService,
} from "@/src/contexts/shared/ops-alerts/ops-alert.service";

describe("OpsAlertService", () => {
  const mailer_service = { sendMail: vi.fn() };
  const original_recipients = envs.ERROR_ALERTS_EMAILS;
  const alert = {
    key: "stripe-webhook:invoice.paid:db down",
    subject: "Webhook de Stripe fallido: invoice.paid",
    details: { event_id: "evt_1" },
    error: new Error("db down"),
  };

  const createService = () => new OpsAlertService(mailer_service as never);

  beforeEach(() => {
    mailer_service.sendMail.mockReset().mockResolvedValue({});
    envs.ERROR_ALERTS_EMAILS = ["ops@example.com"];
  });

  afterEach(() => {
    envs.ERROR_ALERTS_EMAILS = original_recipients;
    vi.restoreAllMocks();
  });

  it("envía a ERROR_ALERTS_EMAILS con detalle y stack", async () => {
    await expect(createService().send(alert, 0)).resolves.toBe(true);

    const mail = mailer_service.sendMail.mock.calls[0][0];
    expect(mail.to).toEqual(["ops@example.com"]);
    expect(mail.subject).toContain("Webhook de Stripe fallido: invoice.paid");
    expect(mail.text).toContain("event_id: evt_1");
    expect(mail.text).toContain("Error: db down");
  });

  it("no envía sin destinatarios", async () => {
    envs.ERROR_ALERTS_EMAILS = [];

    await expect(createService().send(alert, 0)).resolves.toBe(false);
    expect(mailer_service.sendMail).not.toHaveBeenCalled();
  });

  it("agrupa la misma clave en la ventana y reporta las omitidas después", async () => {
    const service = createService();

    await service.send(alert, 0);
    await service.send(alert, 1000);
    await service.send(alert, 2000);
    await service.send({ ...alert, key: "otra" }, 3000);
    await service.send(alert, OPS_ALERT_COOLDOWN_MS + 1);

    expect(mailer_service.sendMail).toHaveBeenCalledTimes(3);
    expect(mailer_service.sendMail.mock.calls[2][0].text).toContain(
      "Repeticiones omitidas desde la alerta anterior: 2",
    );
  });

  it("no lanza si falla el SMTP", async () => {
    vi.spyOn(Logger.prototype, "error").mockReturnValue();
    mailer_service.sendMail.mockRejectedValue(new Error("SMTP caído"));

    await expect(createService().send(alert, 0)).resolves.toBe(false);
  });
});
