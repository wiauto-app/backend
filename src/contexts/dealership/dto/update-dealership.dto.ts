import { DealershipAddressDetailsDto } from "./dealership-address.dto";
import { DealershipMemberInputDto } from "./dealership-member-input.dto";

export class UpdateDealershipDto {
  id: string;
  name?: string;
  avatar_url?: string;
  banner_url?: string;
  description?: string;
  website_url?: string;
  email?: string;
  phone_code?: string;
  phone?: string;
  address?: string;
  /** Opcional: sin él se aplican las reglas de compatibilidad (apps antiguas). */
  address_details?: DealershipAddressDetailsDto | null;
  lat?: number;
  lng?: number;
  members?: DealershipMemberInputDto[];
  is_featured?: boolean;
  show_phone?: boolean;
  max_listings?: number;
  max_photos?: number;
  allow_videos?: boolean;
}
