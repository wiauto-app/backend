import { PaginationHttpDto } from "@/src/contexts/shared/dto/pagination.http-dto";
import {
  CONDITION_VEHICLE,
  ConditionVehicle,
  PublisherType,
  PUBLISHER_TYPE,
  TransmissionType,
  TRANSMISSION_TYPE,
} from "@/src/contexts/vehicles/types/vehicle";
import {
  OptionalPositiveInt,
  OptionalQueryBoolean,
  OptionalQueryStringArray,
} from "@/src/contexts/vehicles/validators/filter.validator";
import {
  PUBLIC_LISTING_ORDER_BY_VALUES,
  type PublicListingOrderBy,
} from "@/src/contexts/vehicles/validators/vehicle-listing-order.utils";
import {
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from "class-validator";
import { Transform } from "class-transformer";

export class FindAllVehiclesHttpDto extends PaginationHttpDto {
  @IsOptional()
  @IsIn([...PUBLIC_LISTING_ORDER_BY_VALUES])
  override order_by: PublicListingOrderBy = "created_at";

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === "string" ? value.toUpperCase() : value,
  )
  @IsEnum(["ASC", "DESC"])
  override order_direction: "ASC" | "DESC" = "DESC";

  @IsOptional()
  @IsString()
  type_slug: string;

  @OptionalQueryStringArray()
  makes_slugs: string[] = [];

  @OptionalQueryStringArray()
  models_slugs: string[] = [];

  @OptionalQueryStringArray()
  categories_slugs: string[] = [];

  @IsOptional()
  @IsNumber()
  @Min(0)
  since_price: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  until_price: number;

  @OptionalQueryBoolean()
  price_offer: boolean;

  @OptionalQueryStringArray()
  provinces_slugs: string[] = [];

  @OptionalQueryStringArray()
  comunities_slugs: string[] = [];

  @OptionalQueryStringArray()
  municipalities_slugs: string[] = [];

  @OptionalQueryStringArray()
  service_slugs: string[] = [];

  @IsOptional()
  @IsNumber()
  lat: number;

  @IsOptional()
  @IsNumber()
  lng: number;

  @OptionalPositiveInt()
  radius: number;

  @OptionalQueryStringArray()
  @IsIn(Object.values(PUBLISHER_TYPE), { each: true })
  publisher_types: PublisherType[] = [];

  @OptionalQueryBoolean()
  is_seller_featured: boolean;

  /**
   * Alias de `is_seller_featured`; el controller lo resuelve con
   * `resolve_featured_listing_alias` y lo elimina antes de usar el DTO.
   */
  @OptionalQueryBoolean()
  is_featured?: boolean;

  @OptionalQueryStringArray()
  warranty_slugs: string[] = [];

  @OptionalPositiveInt()
  since_year: number;

  @OptionalPositiveInt()
  until_year: number;

  @OptionalPositiveInt()
  since_mileage: number;

  @OptionalPositiveInt()
  until_mileage: number;

  @OptionalQueryStringArray()
  @IsIn(Object.values(TRANSMISSION_TYPE), { each: true })
  transmission_types: TransmissionType[] = [];

  @OptionalQueryStringArray()
  fuel_type_slugs: string[] = [];

  @OptionalQueryStringArray()
  traction_slugs: string[] = [];

  @OptionalPositiveInt()
  power_since: number;

  @OptionalPositiveInt()
  power_until: number;

  @OptionalPositiveInt()
  displacement_since: number;

  @OptionalPositiveInt()
  displacement_until: number;

  @OptionalQueryStringArray()
  dgt_label_ids: string[] = [];

  @OptionalQueryStringArray()
  dgt_label_slugs: string[] = [];

  @OptionalPositiveInt()
  autonomy_since: number;

  @OptionalPositiveInt()
  battery_capacity_since: number;

  @OptionalPositiveInt()
  battery_capacity_until: number;

  @OptionalPositiveInt()
  time_to_charge: number;

  @OptionalQueryStringArray()
  features_slugs: string[] = [];

  @OptionalQueryStringArray()
  color_slugs: string[] = [];

  @OptionalQueryStringArray()
  cuota_slugs: string[] = [];

  @OptionalQueryStringArray()
  exclude_vehicle_ids: string[] = [];

  @OptionalQueryStringArray()
  dealership_ids: string[] = [];

  @OptionalQueryStringArray()
  @IsUUID("4", { each: true })
  profile_ids: string[] = [];

  @IsOptional()
  @IsIn(Object.values(CONDITION_VEHICLE))
  condition: ConditionVehicle;
}
