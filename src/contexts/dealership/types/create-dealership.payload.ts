import type { DealershipAddressDetails } from "./dealership-address-details";

export class CreateDealershipPayload {
  name: string;
  slug: string;
  avatar_url?: string;
  banner_url?: string;
  description: string;
  website_url?: string;
  email: string;
  phone_code: string;
  phone: string;
  address: string;
  /** Ya normalizado (8 claves) o `null` si no hay datos. */
  address_details?: DealershipAddressDetails | null;
  lat?: number;
  lng?: number;
  show_phone?: boolean;
  max_listings?: number;
  max_photos?: number;
  allow_videos?: boolean;
}
