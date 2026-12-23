import { beforeEach, describe, expect, it, vi } from "vitest";

import { MailService } from "@/src/contexts/shared/mail/mail.service";
import { MailTemplateRenderer } from "@/src/contexts/shared/mail/mail-template.renderer";

const TITLE = "Un posible comprador te ha llamado";
const CONTACTS_URL = "https://wiauto.es/usuario/contactos";

const buildLead = (overrides: Record<string, unknown> = {}) => ({
  type: "call",
  name: "Ana Pérez",
  email: "ana+coche@example.com" as string | null,
  phone: "600 00-00 00" as string | null,
  phone_code: "+34" as string | null,
  message: null,
  callback_scheduled_at: null,
  ...overrides,
});

const NO_PHONE = { phone: null, phone_code: null };

const ctaOf = (html: string) =>
  /<a href="([^"]*)"\s+style="display:inline-block;padding:14px 28px[^>]*>\s*([^<]*?)\s*<\/a>/.exec(
    html,
  );

describe("correo de un lead call", () => {
  const renderer = new MailTemplateRenderer();
  const mailer = { sendMail: vi.fn() };
  const mail_service = new MailService(mailer as never, renderer);

  const render = (overrides: Record<string, unknown> = {}) =>
    renderer.renderLeadNotification({
      vehicle_title: "SEAT Ibiza",
      contacts_url: CONTACTS_URL,
      lead: buildLead(overrides),
    });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("con teléfono: enlaces tel/mailto y botón para llamar", () => {
    const html = render();

    expect(html).toContain(TITLE);
    expect(html).toContain("Datos del comprador");
    expect(html).toContain("Ana Pérez te ha llamado por tu anuncio");
    expect(html).toContain('href="mailto:ana%2Bcoche@example.com"');
    expect(html).toContain(">+34 600 00-00 00</a>");
    expect(html).toContain(`href="${CONTACTS_URL}"`);
    expect(ctaOf(html)?.slice(1)).toEqual([
      "tel:+34600000000",
      "Llamar al comprador",
    ]);
  });

  it.each([NO_PHONE, { phone: "sin número" }])(
    "sin número marcable: botón para escribir (%o)",
    (phone_data) => {
      const html = render(phone_data);

      expect(html).not.toContain("tel:");
      expect(ctaOf(html)?.slice(1)).toEqual([
        "mailto:ana%2Bcoche@example.com",
        "Escribir al comprador",
      ]);
    },
  );

  it("sin nombre: no repite el título en el cuerpo", () => {
    const html = render({ name: "Un posible comprador", ...NO_PHONE });

    expect(html).toContain("Te ha llamado por tu anuncio");
    expect(html).toContain("No indicado");
    expect(html).not.toContain(`${TITLE} por tu anuncio`);
    // Solo <title> y <h1>.
    expect(html.split(TITLE)).toHaveLength(3);
  });

  it("escapa nombre, correo, teléfono y vehículo", () => {
    const payload = '"><script>alert(1)</script>';
    const html = renderer.renderLeadNotification({
      vehicle_title: payload,
      contacts_url: CONTACTS_URL,
      lead: buildLead({
        name: payload,
        email: `${payload}@example.com`,
        phone: `6${payload}`,
      }),
    });

    expect(html).not.toContain("<script>");
    expect(html).not.toContain('href="mailto:"');
  });

  it("envía el mismo título como asunto y replyTo del comprador", async () => {
    await mail_service.sendLeadNotificationEmail({
      to: "seller@example.com",
      vehicle_title: "SEAT Ibiza",
      contacts_url: CONTACTS_URL,
      lead: buildLead(),
    });

    expect(mailer.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "seller@example.com",
        subject: TITLE,
        replyTo: "ana+coche@example.com",
      }),
    );
  });

  it.each([
    ["contact", "Nueva consulta sobre SEAT Ibiza", "Nueva consulta recibida"],
    ["call_me", "Solicitud de llamada sobre SEAT Ibiza", "Nueva solicitud de llamada"],
    [
      "financing",
      "Solicitud de financiación sobre SEAT Ibiza",
      "Nueva solicitud de financiación",
    ],
  ])("los correos de %s no cambian", async (type, subject, heading) => {
    await mail_service.sendLeadNotificationEmail({
      to: "seller@example.com",
      vehicle_title: "SEAT Ibiza",
      contacts_url: CONTACTS_URL,
      lead: buildLead({ type }),
    });

    const [mail] = mailer.sendMail.mock.calls[0] as [Record<string, string>];
    expect(mail.subject).toBe(subject);
    expect(mail).not.toHaveProperty("replyTo");
    expect(mail.html).toContain(heading);
    expect(ctaOf(mail.html)?.slice(1)).toEqual([CONTACTS_URL, "Responder"]);
  });
});
