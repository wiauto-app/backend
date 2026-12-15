import type {
  GoogleAddressComponent,
  GoogleGeocodeResult,
} from "@/src/contexts/vehicles/services/google-reverse-geocoding.service";

/** Campos que aporta Google a la dirección de concesionario. */
export interface ParsedGoogleAddress {
  route: string | null;
  street_number: string | null;
  postal_code: string | null;
  neighborhood: string | null;
  district: string | null;
  municipality: string | null;
  province: string | null;
}

/** Niveles de sublocality que son "barrio" y no deben acabar en distrito. */
const SUBLOCALITY_SUB_LEVELS = new Set([
  "sublocality_level_2",
  "sublocality_level_3",
  "sublocality_level_4",
  "sublocality_level_5",
]);

type ComponentPicker = (components: GoogleAddressComponent[]) => string | null;

const pickByType =
  (type: string): ComponentPicker =>
  (components) =>
    components.find((component) => component.types.includes(type))?.long_name ?? null;

const pickFirst =
  (...pickers: ComponentPicker[]): ComponentPicker =>
  (components) => {
    for (const picker of pickers) {
      const value = picker(components);
      if (value) {
        return value;
      }
    }
    return null;
  };

/**
 * `sublocality` genérico, excluyendo componentes que también son
 * `sublocality_level_2+` (Google los etiqueta con ambos tipos): así el barrio
 * nunca se copia como distrito.
 */
const pickGenericSublocality: ComponentPicker = (components) =>
  components.find(
    (component) =>
      component.types.includes("sublocality") &&
      !component.types.some((type) => SUBLOCALITY_SUB_LEVELS.has(type)),
  )?.long_name ?? null;

const pickRoute = pickByType("route");
const pickStreetNumber = pickByType("street_number");
const pickPostalCode = pickByType("postal_code");
/** Distrito: `sublocality_level_1`, luego `sublocality` (sin niveles inferiores). */
const pickDistrict = pickFirst(pickByType("sublocality_level_1"), pickGenericSublocality);
/** Barrio: `neighborhood`, luego `sublocality_level_2`. */
const pickNeighborhood = pickFirst(pickByType("neighborhood"), pickByType("sublocality_level_2"));
/** Municipio: `locality`, luego `administrative_area_level_3`. */
const pickMunicipality = pickFirst(
  pickByType("locality"),
  pickByType("administrative_area_level_3"),
);
/** Provincia: `administrative_area_level_2`. */
const pickProvince = pickByType("administrative_area_level_2");

/** Valor del resultado base o, si falta, del primer resultado posterior que lo tenga. */
const pickFromBaseOrLater = (
  results: GoogleGeocodeResult[],
  base_index: number,
  picker: ComponentPicker,
): string | null => {
  for (let index = base_index; index < results.length; index += 1) {
    const value = picker(results[index].address_components);
    if (value) {
      return value;
    }
  }
  return null;
};

/** Primer valor encontrado empezando por el resultado base y luego el resto en orden. */
const pickFromBaseOrAny = (
  results: GoogleGeocodeResult[],
  base_index: number,
  picker: ComponentPicker,
): string | null => {
  const ordered = [results[base_index], ...results.filter((_, index) => index !== base_index)];
  for (const result of ordered) {
    const value = picker(result.address_components);
    if (value) {
      return value;
    }
  }
  return null;
};

const EMPTY: ParsedGoogleAddress = {
  route: null,
  street_number: null,
  postal_code: null,
  neighborhood: null,
  district: null,
  municipality: null,
  province: null,
};

/**
 * Interpreta los `results` de Google Reverse Geocoding (función pura).
 *
 * Reglas:
 * - Se descartan los resultados `plus_code`.
 * - Calle y número salen del mismo resultado: el primero con `route`.
 * - Código postal, distrito y barrio salen de ese resultado (o del primero si
 *   ninguno tiene `route`); si faltan, del primer resultado posterior que los tenga.
 * - Distrito y barrio nunca se copian uno al otro.
 * - Municipio y provincia: se priorizan después los de PostGIS.
 * - Nunca se interpreta `formatted_address`.
 */
export const parseGoogleAddress = (
  results: GoogleGeocodeResult[] | null | undefined,
): ParsedGoogleAddress => {
  const usable = (results ?? []).filter(
    (result) => !(result.types ?? []).includes("plus_code"),
  );
  if (usable.length === 0) {
    return { ...EMPTY };
  }

  const route_index = usable.findIndex((result) =>
    Boolean(pickRoute(result.address_components)),
  );
  const base_index = route_index === -1 ? 0 : route_index;
  const route_components =
    route_index === -1 ? [] : usable[route_index].address_components;

  return {
    route: pickRoute(route_components),
    street_number: pickStreetNumber(route_components),
    postal_code: pickFromBaseOrLater(usable, base_index, pickPostalCode),
    district: pickFromBaseOrLater(usable, base_index, pickDistrict),
    neighborhood: pickFromBaseOrLater(usable, base_index, pickNeighborhood),
    municipality: pickFromBaseOrAny(usable, base_index, pickMunicipality),
    province: pickFromBaseOrAny(usable, base_index, pickProvince),
  };
};
