import { Injectable } from "@/src/contexts/shared/dependency-injectable/injectable";

import { TypeOrmDealershipAdminRepository } from "../repositories/typeorm.dealership-admin-repository";
import type {
  DealershipAdminFilter,
  DealershipAdminStats,
  DealershipAdminWithPlan,
} from "../types/admin/dealership-admin-with-plan";
import { toDealershipAdminCsv } from "../utils/dealership-admin-csv";
import { PaginatedResult } from "@/src/contexts/shared/types/paginated-result.vo";

export const DEALERSHIP_EXPORT_MAX_ROWS = 10_000;

@Injectable()
export class DealershipAdminService {
  constructor(
    private readonly dealership_admin_repository: TypeOrmDealershipAdminRepository,
  ) {}

  async findAll(
    filter: DealershipAdminFilter,
  ): Promise<PaginatedResult<DealershipAdminWithPlan>> {
    return this.dealership_admin_repository.findAll(filter);
  }

  async getStats(): Promise<DealershipAdminStats> {
    return this.dealership_admin_repository.getStats();
  }

  /** CSV con los mismos filtros que el listado, sin paginar (tope en `DEALERSHIP_EXPORT_MAX_ROWS`). */
  async exportCsv(filter: Omit<DealershipAdminFilter, "page" | "limit">): Promise<string> {
    const result = await this.dealership_admin_repository.findAll({
      ...filter,
      page: 1,
      limit: DEALERSHIP_EXPORT_MAX_ROWS,
    });
    return toDealershipAdminCsv(result.data);
  }
}
