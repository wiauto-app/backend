import {
  Controller,
  Get,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";

import { JwtGuard } from "@/src/contexts/auth/guards/auth.guard";
import { AdminGuard } from "@/src/contexts/auth/guards/admin.guard";
import { DealershipAdminService } from "../../../services/dealership-admin.service";
import { V1_ADMIN_DEALERSHIPS } from "../../route.constants";
import { AdminDealershipsHttpDto } from "./admin-dealerships.http-dto";
import type { DealershipAdminFilter } from "../../../types/admin/dealership-admin-with-plan";

const toFilter = (query: AdminDealershipsHttpDto): DealershipAdminFilter => ({
  page: query.page,
  limit: query.limit,
  id: query.id,
  query: query.query,
  name: query.name,
  slug: query.slug,
  email: query.email,
  is_featured: query.is_featured,
  plan_id: query.plan_id,
  plan_status: query.plan_status,
  auto_renew: query.auto_renew,
  order_by: query.order_by,
  order_direction: query.order_direction,
});

@Controller(V1_ADMIN_DEALERSHIPS)
@UseGuards(JwtGuard, AdminGuard)
export class AdminDealershipsController {
  constructor(private readonly dealership_admin_service: DealershipAdminService) {}

  @Get()
  findAll(@Query() query: AdminDealershipsHttpDto) {
    return this.dealership_admin_service.findAll(toFilter(query));
  }

  @Get("stats")
  stats() {
    return this.dealership_admin_service.getStats();
  }

  @Get("export")
  async exportCsv(
    @Query() query: AdminDealershipsHttpDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { page: _page, limit: _limit, ...filter } = toFilter(query);
    const csv = await this.dealership_admin_service.exportCsv(filter);
    reply.header("Content-Disposition", 'attachment; filename="concesionarios.csv"');
    return new StreamableFile(Buffer.from(csv, "utf-8"), { type: "text/csv; charset=utf-8" });
  }
}
