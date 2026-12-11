import type { DealershipAdminWithPlan } from "../types/admin/dealership-admin-with-plan";

const CSV_SEPARATOR = ";";
const UTF8_BOM = "﻿";

const escape_cell = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Céntimos → "29,90" (formato es-ES para Excel). */
const format_euros = (cents: number | null): string =>
  cents === null ? "" : (cents / 100).toFixed(2).replace(".", ",");

const HEADERS = [
  "Concesionario",
  "Slug",
  "Email",
  "Owner",
  "Email owner",
  "Plan",
  "Origen",
  "Precio mensual (€)",
  "Alta del plan",
  "Vencimiento",
  "Renovación automática",
  "Estado",
  "Anuncios máx.",
  "Miembros",
] as const;

export const toDealershipAdminCsv = (rows: DealershipAdminWithPlan[]): string => {
  const lines = rows.map((row) =>
    [
      row.name,
      row.slug,
      row.email,
      row.owner ? [row.owner.name, row.owner.last_name].filter(Boolean).join(" ") : "",
      row.owner?.email ?? "",
      row.plan?.plan_name ?? "",
      row.plan ? (row.plan.source === "grant" ? "Gratuito" : "Suscripción") : "",
      format_euros(row.plan?.price_cents ?? null),
      row.plan?.starts_at ?? "",
      row.plan?.ends_at ?? "",
      row.plan?.auto_renew === null || row.plan === null
        ? ""
        : row.plan.auto_renew
          ? "Sí"
          : "No",
      row.plan_status,
      row.max_listings,
      row.members_count,
    ]
      .map(escape_cell)
      .join(CSV_SEPARATOR),
  );

  return UTF8_BOM + [HEADERS.join(CSV_SEPARATOR), ...lines].join("\r\n");
};
