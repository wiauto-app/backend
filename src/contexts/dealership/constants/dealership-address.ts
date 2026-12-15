/**
 * Longitudes máximas de las columnas de dirección detallada de `dealerships`.
 * Fuente única para la entidad, la validación HTTP y la migración
 * `DealershipAddressDetails1795300000000`.
 */
export const DEALERSHIP_ADDRESS_MAX_LENGTH = {
  route: 200,
  street_number: 20,
  address_extra: 120,
  postal_code: 10,
  neighborhood: 120,
  district: 120,
  municipality: 120,
  province: 120,
} as const;

export type DealershipAddressField = keyof typeof DEALERSHIP_ADDRESS_MAX_LENGTH;

/** Orden estable de las 8 claves de `address_details` (contrato compartido). */
export const DEALERSHIP_ADDRESS_FIELDS = Object.keys(
  DEALERSHIP_ADDRESS_MAX_LENGTH,
) as DealershipAddressField[];
