import { SetMetadata } from "@nestjs/common";

export const DEALERSHIP_SCOPE_KEY = "dealership_scope";

/**
 * - `param`: el concesionario es `:id` de la ruta (valor por defecto).
 * - `query`: el concesionario es `?dealership_id=`.
 * - `membership`: la petición no indica concesionario. El servicio DEBE limitar
 *   la operación al concesionario de la membresía del usuario.
 */
export type DealershipScopeSource = "param" | "query" | "membership";

/** Indica a DealershipTeamManagerGuard de dónde sale el concesionario. */
export const DealershipScope = (
  source: DealershipScopeSource,
): MethodDecorator & ClassDecorator => SetMetadata(DEALERSHIP_SCOPE_KEY, source);
