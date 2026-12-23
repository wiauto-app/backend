import { Transform } from "class-transformer";
import {
  Equals,
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from "class-validator";

import { HoneypotHttpDto } from "@/src/common/antispam/honeypot";

export class CreateCallLeadHttpDto extends HoneypotHttpDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  /** Obligatorio solo si hay número; un prefijo suelto equivale a no dar teléfono. */
  @ValidateIf(
    (dto: CreateCallLeadHttpDto) =>
      Boolean(dto.phone) || (dto.phone_code ?? "") !== "",
  )
  @IsString()
  @IsNotEmpty({ message: "El prefijo telefónico es obligatorio" })
  @MaxLength(10)
  phone_code?: string;

  /**
   * Se valida el valor original: la conversión implícita del ValidationPipe
   * global haría `Boolean("false") === true` y daría los términos por aceptados.
   */
  @Transform(({ obj }: { obj: Record<string, unknown> }) => obj.accepted_terms)
  @IsBoolean()
  @Equals(true, { message: "Debes aceptar los términos y condiciones" })
  accepted_terms: boolean;
}
