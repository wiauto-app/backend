import { DEALERSHIP_ADDRESS_FIELDS } from "../constants/dealership-address";
import type {
  DealershipAddressDetails,
  DealershipAddressDetailsResponse,
} from "../types/dealership-address-details";

type DealershipAddressInput = Partial<
  Record<keyof DealershipAddressDetails, string | null | undefined>
>;

/** Recorta y convierte vacío o ausente en `null`. */
const clean = (value: string | null | undefined): string | null => {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
};

/** Compara sin acentos ni mayúsculas (p. ej. "Ávila" y "avila"). */
const normalizeForCompare = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

const joinNonEmpty = (
  parts: (string | null | undefined)[],
  separator: string,
): string =>
  parts.filter((part): part is string => typeof part === "string" && part !== "").join(separator);

/** Siempre devuelve las 8 claves, recortadas y con vacío → null. */
export const normalizeDealershipAddressDetails = (
  input: DealershipAddressInput | null | undefined,
): DealershipAddressDetails => ({
  route: clean(input?.route),
  street_number: clean(input?.street_number),
  address_extra: clean(input?.address_extra),
  postal_code: clean(input?.postal_code),
  neighborhood: clean(input?.neighborhood),
  district: clean(input?.district),
  municipality: clean(input?.municipality),
  province: clean(input?.province),
});

export const emptyDealershipAddressDetails = (): DealershipAddressDetails =>
  normalizeDealershipAddressDetails(null);

export const isDealershipAddressDetailsEmpty = (
  details: DealershipAddressInput | null | undefined,
): boolean =>
  !details || DEALERSHIP_ADDRESS_FIELDS.every((field) => clean(details[field]) === null);

/**
 * `address` de una línea:
 * "{route} {street_number}, {address_extra}, {postal_code} {municipality}",
 * omitiendo vacíos y separadores sobrantes. Cadena vacía si no hay nada.
 */
export const composeDealershipAddress = (
  details: DealershipAddressInput,
): string => {
  const d = normalizeDealershipAddressDetails(details);
  return joinNonEmpty(
    [
      joinNonEmpty([d.route, d.street_number], " "),
      d.address_extra,
      joinNonEmpty([d.postal_code, d.municipality], " "),
    ],
    ", ",
  );
};

/**
 * Líneas para mostrar (web, mobile y dashboard muestran lo mismo):
 * 1. "{route} {street_number}, {address_extra}"; sin `route`, el texto `address`.
 * 2. "{neighborhood}, {district}" (uno solo si coinciden).
 * 3. "{postal_code} {municipality}" + " ({province})" si la provincia difiere.
 * Se omiten las líneas vacías.
 */
export const buildDealershipAddressLines = (
  details: DealershipAddressInput,
  address: string | null | undefined,
): string[] => {
  const d = normalizeDealershipAddressDetails(details);
  const lines: string[] = [];

  const line_1 = d.route
    ? joinNonEmpty([joinNonEmpty([d.route, d.street_number], " "), d.address_extra], ", ")
    : clean(address);
  if (line_1) {
    lines.push(line_1);
  }

  const same_zone =
    d.neighborhood !== null &&
    d.district !== null &&
    normalizeForCompare(d.neighborhood) === normalizeForCompare(d.district);
  const line_2 = joinNonEmpty(
    [d.neighborhood, same_zone ? null : d.district],
    ", ",
  );
  if (line_2) {
    lines.push(line_2);
  }

  const base_3 = joinNonEmpty([d.postal_code, d.municipality], " ");
  const { province } = d;
  let line_3 = base_3;
  if (
    province !== null &&
    (d.municipality === null ||
      normalizeForCompare(province) !== normalizeForCompare(d.municipality))
  ) {
    // Sin código postal ni municipio la provincia va sola, sin paréntesis.
    line_3 = base_3 ? `${base_3} (${province})` : province;
  }
  if (line_3) {
    lines.push(line_3);
  }

  return lines;
};

/**
 * Forma de respuesta: `null` si las 8 columnas son null (incluido el embedded
 * que TypeORM hidrata como objeto con todo a null).
 */
export const toDealershipAddressDetailsResponse = (
  details: DealershipAddressInput | null | undefined,
  address: string | null | undefined,
): DealershipAddressDetailsResponse | null => {
  if (isDealershipAddressDetailsEmpty(details)) {
    return null;
  }
  const normalized = normalizeDealershipAddressDetails(details);
  return {
    ...normalized,
    formatted_lines: buildDealershipAddressLines(normalized, address),
  };
};
