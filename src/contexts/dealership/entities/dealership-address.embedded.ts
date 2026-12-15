import { Column } from "typeorm";

import { DEALERSHIP_ADDRESS_MAX_LENGTH } from "../constants/dealership-address";

/**
 * Columnas reales de `dealerships` agrupadas (embedded sin prefijo).
 *
 * TypeORM 0.3 siempre hidrata el embedded como objeto, aunque todas las
 * columnas sean null: el mapper del repositorio convierte ese caso en `null`.
 */
export class DealershipAddressEmbedded {
  @Column({ type: "varchar", length: DEALERSHIP_ADDRESS_MAX_LENGTH.route, nullable: true })
  route: string | null;

  @Column({
    type: "varchar",
    length: DEALERSHIP_ADDRESS_MAX_LENGTH.street_number,
    nullable: true,
  })
  street_number: string | null;

  @Column({
    type: "varchar",
    length: DEALERSHIP_ADDRESS_MAX_LENGTH.address_extra,
    nullable: true,
  })
  address_extra: string | null;

  @Column({
    type: "varchar",
    length: DEALERSHIP_ADDRESS_MAX_LENGTH.postal_code,
    nullable: true,
  })
  postal_code: string | null;

  @Column({
    type: "varchar",
    length: DEALERSHIP_ADDRESS_MAX_LENGTH.neighborhood,
    nullable: true,
  })
  neighborhood: string | null;

  @Column({
    type: "varchar",
    length: DEALERSHIP_ADDRESS_MAX_LENGTH.district,
    nullable: true,
  })
  district: string | null;

  @Column({
    type: "varchar",
    length: DEALERSHIP_ADDRESS_MAX_LENGTH.municipality,
    nullable: true,
  })
  municipality: string | null;

  @Column({
    type: "varchar",
    length: DEALERSHIP_ADDRESS_MAX_LENGTH.province,
    nullable: true,
  })
  province: string | null;
}
