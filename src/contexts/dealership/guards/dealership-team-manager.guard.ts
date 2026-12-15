import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { isUUID } from "class-validator";

import { getGuardRequest } from "@/src/contexts/shared/guardRequest/getGuardRequest";
import { TypeOrmDealershipMemberRepository } from "@/src/contexts/dealership/repositories/typeorm.dealership-member-repository";

import {
  DEALERSHIP_SCOPE_KEY,
  DealershipScopeSource,
} from "../decorators/dealership-scope.decorator";

/**
 * Solo owner/admin del concesionario indicado en la petición (o un admin de la
 * plataforma) puede continuar. Por defecto el concesionario es `:id`; las rutas
 * que lo reciben de otra forma lo declaran con `@DealershipScope`.
 */
@Injectable()
export class DealershipTeamManagerGuard implements CanActivate {
  constructor(
    private readonly dealership_member_repository: TypeOrmDealershipMemberRepository,
    private readonly reflector: Reflector,
  ) { }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { request, user } = getGuardRequest(context);
    if (!user?.profile) {
      throw new UnauthorizedException("Usuario no autenticado");
    }

    if (user.is_admin) {
      return true;
    }

    const source =
      this.reflector.getAllAndOverride<DealershipScopeSource | undefined>(
        DEALERSHIP_SCOPE_KEY,
        [context.getHandler(), context.getClass()],
      ) ?? "param";

    const membership =
      source === "membership"
        ? await this.dealership_member_repository.findOneByProfileId(
            user.profile.id,
          )
        : await this.findMembershipInDealership(
            source === "query" ? request.query.dealership_id : request.params.id,
            user.profile.id,
          );

    if (!membership) {
      throw new ForbiddenException("No perteneces a este concesionario");
    }

    if (membership.role !== "owner" && membership.role !== "admin") {
      throw new ForbiddenException("No tienes permiso para gestionar el equipo");
    }

    return true;
  }

  /** Los guards corren antes que el ValidationPipe: el id puede no ser un UUID. */
  private async findMembershipInDealership(
    dealership_id: unknown,
    profile_id: string,
  ) {
    if (typeof dealership_id !== "string" || !isUUID(dealership_id)) {
      return null;
    }

    return this.dealership_member_repository.findOneByDealershipIdAndProfileId(
      dealership_id,
      profile_id,
    );
  }
}
