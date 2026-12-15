import { Transform } from "class-transformer";
import { IsOptional, IsString, MaxLength, ValidateIf } from "class-validator";

import { DEALERSHIP_ADDRESS_MAX_LENGTH as MAX } from "../../../constants/dealership-address";

/** Recorta strings y convierte el vacío en `null`; el resto pasa tal cual. */
const trimToNull = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
};

/** `address_details` de entrada: cada clave opcional y anulable. */
export class DealershipAddressDetailsHttpDto {
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trimToNull)
  @IsString()
  @MaxLength(MAX.route)
  route?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trimToNull)
  @IsString()
  @MaxLength(MAX.street_number)
  street_number?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trimToNull)
  @IsString()
  @MaxLength(MAX.address_extra)
  address_extra?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trimToNull)
  @IsString()
  @MaxLength(MAX.postal_code)
  postal_code?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trimToNull)
  @IsString()
  @MaxLength(MAX.neighborhood)
  neighborhood?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trimToNull)
  @IsString()
  @MaxLength(MAX.district)
  district?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trimToNull)
  @IsString()
  @MaxLength(MAX.municipality)
  municipality?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trimToNull)
  @IsString()
  @MaxLength(MAX.province)
  province?: string | null;
}
