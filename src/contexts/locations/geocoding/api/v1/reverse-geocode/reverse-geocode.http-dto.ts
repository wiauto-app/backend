import { IsLatitude, IsLongitude, IsNumber } from "class-validator";

export class ReverseGeocodeHttpDto {
  @IsNumber()
  @IsLatitude()
  lat: number;

  @IsNumber()
  @IsLongitude()
  lng: number;
}
