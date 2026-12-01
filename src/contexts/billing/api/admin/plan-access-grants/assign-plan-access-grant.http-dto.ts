import { Type } from "class-transformer";
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from "class-validator";

import { AdminDealershipMinimalDto } from "@/src/contexts/dealership/dto/admin-dealership-minimal.dto";
import { PLAN_GRANT_NOTIFY_DAYS_BEFORE_OPTIONS } from "@/src/contexts/billing/types/plan-access-grant-reminder";

export class AssignPlanAccessGrantHttpDto {
  @IsUUID()
  plan_id!: string;

  @IsOptional()
  @IsDateString()
  expires_at?: string | null;

  /**
   * Días de antelación para avisar del vencimiento. Sin `expires_at` se ignora;
   * con `expires_at` y sin enviar el campo se usa 5; `null` desactiva el aviso.
   */
  @IsOptional()
  @IsInt()
  @IsIn([...PLAN_GRANT_NOTIFY_DAYS_BEFORE_OPTIONS])
  notify_days_before?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string | null;

  /** Solo se usa si el plan es de concesionario y el perfil aún no pertenece a uno. */
  @IsOptional()
  @ValidateNested()
  @Type(() => AdminDealershipMinimalDto)
  dealership?: AdminDealershipMinimalDto;
}
