import { PaginationHttpDto } from "@/src/contexts/shared/dto/pagination.http-dto";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID } from "class-validator";
import {
  DEALERSHIP_PLAN_STATUS,
  type DealershipPlanStatus,
} from "@/src/contexts/dealership/repositories/dealership-plan-summary.sql";

const PLAN_STATUS_VALUES = Object.values(DEALERSHIP_PLAN_STATUS) as DealershipPlanStatus[];

export class AdminDealershipsHttpDto extends PaginationHttpDto {
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  slug?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @Transform(({ value }) => value === "true" || value === true)
  @IsBoolean()
  is_featured?: boolean;

  @IsOptional()
  @IsUUID()
  plan_id?: string;

  @IsOptional()
  @IsIn(PLAN_STATUS_VALUES)
  plan_status?: DealershipPlanStatus;

  @IsOptional()
  @Transform(({ value }) => (value === "true" ? true : value === "false" ? false : value))
  @IsBoolean()
  auto_renew?: boolean;
}
