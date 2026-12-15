import { Logger } from "@nestjs/common";

import { Injectable } from "@/src/contexts/shared/dependency-injectable/injectable";
import type {
  DealershipAddressDetailsResponse,
  DealershipAdministrativeArea,
} from "@/src/contexts/dealership/types/dealership-address-details";
import {
  buildDealershipAddressLines,
  composeDealershipAddress,
  normalizeDealershipAddressDetails,
} from "@/src/contexts/dealership/utils/format-dealership-address";
import { GoogleReverseGeocodingService } from "@/src/contexts/vehicles/services/google-reverse-geocoding.service";
import { PostgisLocationResolver } from "@/src/contexts/vehicles/services/postgis-location.resolver";

import { parseGoogleAddress } from "../utils/parse-google-address";

/** Sesgo de región para la vía de concesionarios (mercado España). */
const GOOGLE_REGION = "es";

export interface AddressLookupResult {
  address: string;
  address_details: DealershipAddressDetailsResponse;
}

const EMPTY_AREA: DealershipAdministrativeArea = {
  municipality: null,
  province: null,
};

/**
 * Vista previa de dirección para un punto: Google (calle, número, código
 * postal, distrito, barrio) + PostGIS (provincia y municipio, con prioridad).
 * Nunca lanza por fallo de Google ni de PostGIS: devuelve lo que haya.
 */
@Injectable()
export class AddressLookupService {
  private readonly logger = new Logger(AddressLookupService.name);

  constructor(
    private readonly google_reverse_geocoding_service: GoogleReverseGeocodingService,
    private readonly postgis_location_resolver: PostgisLocationResolver,
  ) {}

  async reverseGeocode(lat: number, lng: number): Promise<AddressLookupResult> {
    const [google_result, postgis_result] = await Promise.allSettled([
      this.google_reverse_geocoding_service.fetchResults(lat, lng, {
        region: GOOGLE_REGION,
      }),
      this.postgis_location_resolver.resolve(lng, lat),
    ]);

    if (google_result.status === "rejected") {
      this.logger.warn(
        `Google Geocoding failed for lat=${lat}, lng=${lng}: ${String(google_result.reason)}`,
      );
    }
    if (postgis_result.status === "rejected") {
      this.logger.warn(
        `PostGIS lookup failed for lat=${lat}, lng=${lng}: ${String(postgis_result.reason)}`,
      );
    }

    const google = parseGoogleAddress(
      google_result.status === "fulfilled" ? google_result.value : null,
    );
    const postgis =
      postgis_result.status === "fulfilled" ? postgis_result.value : EMPTY_AREA;

    const details = normalizeDealershipAddressDetails({
      route: google.route,
      street_number: google.street_number,
      address_extra: null,
      postal_code: google.postal_code,
      neighborhood: google.neighborhood,
      district: google.district,
      municipality: postgis.municipality ?? google.municipality,
      province: postgis.province ?? google.province,
    });
    const address = composeDealershipAddress(details);

    return {
      address,
      address_details: {
        ...details,
        formatted_lines: buildDealershipAddressLines(details, address),
      },
    };
  }

  /** Solo PostGIS (reglas de guardado); `null` en ambos campos si falla. */
  async resolveAdministrativeArea(
    lat: number,
    lng: number,
  ): Promise<DealershipAdministrativeArea> {
    try {
      return await this.postgis_location_resolver.resolve(lng, lat);
    } catch (error) {
      this.logger.warn(
        `PostGIS lookup failed for lat=${lat}, lng=${lng}: ${String(error)}`,
      );
      return { ...EMPTY_AREA };
    }
  }
}
