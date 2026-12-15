/** Dirección detallada del concesionario (8 claves, todas anulables). */
export interface DealershipAddressDetails {
  route: string | null;
  street_number: string | null;
  address_extra: string | null;
  postal_code: string | null;
  neighborhood: string | null;
  district: string | null;
  municipality: string | null;
  province: string | null;
}

/** Forma pública en las respuestas: añade las líneas calculadas en el backend. */
export interface DealershipAddressDetailsResponse extends DealershipAddressDetails {
  formatted_lines: string[];
}

/** Provincia y municipio resueltos por PostGIS (reglas de guardado 2 y create sin detalles). */
export interface DealershipAdministrativeArea {
  municipality: string | null;
  province: string | null;
}
