/** Ventana de rotación del orden `featured`: empates de boost se reordenan cada hora. */
export const FEATURED_ROTATION_WINDOW_MS = 60 * 60 * 1000;

interface FeaturedListingAliasParams {
  is_seller_featured?: boolean;
  is_featured?: boolean;
}

/**
 * `is_featured` es alias público de `is_seller_featured`. El canónico tiene
 * precedencia; el alias se elimina para que listado, caché e historial solo
 * vean `is_seller_featured`. Muta y devuelve el mismo objeto.
 */
export const resolve_featured_listing_alias = <T extends FeaturedListingAliasParams>(
  params: T,
): T => {
  if (typeof params.is_seller_featured !== "boolean" && typeof params.is_featured === "boolean") {
    params.is_seller_featured = params.is_featured;
  }
  delete params.is_featured;
  return params;
};

/** Bucket determinista de rotación (entero, cambia cada `FEATURED_ROTATION_WINDOW_MS`). */
export const get_featured_rotation_bucket = (now: Date = new Date()): number =>
  Math.floor(now.getTime() / FEATURED_ROTATION_WINDOW_MS);
