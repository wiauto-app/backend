import { Controller, Delete, HttpCode, HttpStatus, Param, UseGuards } from "@nestjs/common";

import { GetUser } from "@/src/contexts/auth/decorators/GetUser.decorator";
import { JwtGuard } from "@/src/contexts/auth/guards/auth.guard";
import { DealershipInvitationsService } from "@/src/contexts/dealership/services/dealership-invitations.service";
import { User } from "@/src/contexts/users/entities/user.entity";

import { DealershipScope } from "../../../decorators/dealership-scope.decorator";
import { DealershipTeamManagerGuard } from "../../../guards/dealership-team-manager.guard";
import { V1_DEALERSHIP_INVITATIONS } from "../../route.constants";
import { RevokeDealershipInvitationHttpDto } from "./revoke-dealership-invitation.http-dto";

@Controller(V1_DEALERSHIP_INVITATIONS)
export class RevokeDealershipInvitationController {
  constructor(
    private readonly dealership_invitations_service: DealershipInvitationsService,
  ) {}

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  // `:id` es la invitación: el servicio comprueba a qué concesionario pertenece.
  @DealershipScope("membership")
  @UseGuards(JwtGuard, DealershipTeamManagerGuard)
  run(
    @Param() params: RevokeDealershipInvitationHttpDto,
    @GetUser() user: User,
  ) {
    return this.dealership_invitations_service.revoke({
      id: params.id,
      profile_id: user.profile.id,
      is_platform_admin: user.is_admin,
    });
  }
}
