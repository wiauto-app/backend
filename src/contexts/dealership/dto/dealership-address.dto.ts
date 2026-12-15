/**
 * DTO de aplicación de `address_details` (entrada). Cada clave es opcional y
 * anulable; el servicio normaliza a las 8 claves con `null` en las ausentes.
 */
export class DealershipAddressDetailsDto {
  route?: string | null;
  street_number?: string | null;
  address_extra?: string | null;
  postal_code?: string | null;
  neighborhood?: string | null;
  district?: string | null;
  municipality?: string | null;
  province?: string | null;
}
