import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from "@nestjs/common";

import { OptInThrottle } from "@/src/common/antispam/opt-in-throttle.decorator";
import { THROTTLER_NAME } from "@/src/common/antispam/throttler-names";
import { envs } from "@/src/common/envs";
import { JwtGuard } from "@/src/contexts/auth/guards/auth.guard";
import { V1_LOCATIONS_REVERSE_GEOCODE } from "@/src/contexts/locations/api/route.constants";

import { AddressLookupService } from "../../../services/address-lookup.service";
import { ReverseGeocodeHttpDto } from "./reverse-geocode.http-dto";

/**
 * Vista previa de dirección para un punto elegido en el mapa (web, mobile y
 * dashboard). Responde 200 aunque Google falle: lo que no se resuelva va a null.
 */
@Controller(V1_LOCATIONS_REVERSE_GEOCODE)
export class ReverseGeocodeController {
  constructor(private readonly address_lookup_service: AddressLookupService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtGuard)
  @OptInThrottle(THROTTLER_NAME.REVERSE_GEOCODE, {
    limit: envs.REVERSE_GEOCODE_THROTTLE_LIMIT,
    ttl: envs.REVERSE_GEOCODE_THROTTLE_TTL_MS,
  })
  run(@Body() body: ReverseGeocodeHttpDto) {
    return this.address_lookup_service.reverseGeocode(body.lat, body.lng);
  }
}
