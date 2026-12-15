import { Module } from "@nestjs/common";

import { ReverseGeocodingPort } from "@/src/contexts/vehicles/ports/reverse-geocoding.port";
import { GoogleReverseGeocodingService } from "@/src/contexts/vehicles/services/google-reverse-geocoding.service";
import { PostgisLocationResolver } from "@/src/contexts/vehicles/services/postgis-location.resolver";
import { ReverseGeocodingService } from "@/src/contexts/vehicles/services/reverse-geocoding.service";

import { ReverseGeocodeController } from "./api/v1/reverse-geocode/reverse-geocode.controller";
import { AddressLookupService } from "./services/address-lookup.service";

/**
 * Geocoding compartido (vehículos, tasaciones y concesionarios). No importa
 * ningún módulo de contexto: `PostgisLocationResolver` usa el DataSource
 * global, así que no puede formar ciclos con `VehiclesModule`/`DealershipModule`.
 */
@Module({
  controllers: [ReverseGeocodeController],
  providers: [
    GoogleReverseGeocodingService,
    PostgisLocationResolver,
    ReverseGeocodingService,
    {
      provide: ReverseGeocodingPort,
      useExisting: ReverseGeocodingService,
    },
    AddressLookupService,
  ],
  exports: [
    GoogleReverseGeocodingService,
    PostgisLocationResolver,
    ReverseGeocodingService,
    ReverseGeocodingPort,
    AddressLookupService,
  ],
})
export class GeocodingModule {}
