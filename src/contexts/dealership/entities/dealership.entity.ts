import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  Relation,
  UpdateDateColumn,
} from "typeorm";
import { DealershipMembersEntity } from "./dealership-members.entity";
import { DealershipInvitationsEntity } from "./dealership-invitations.entity";
import { DealershipReviewEntity } from "./dealership-review.entity";
import { DealershipSchedule } from "./dealership-schedule.entity";
import { VehicleEntity } from "../../vehicles/entities/vehicle.entity";
import { DealershipAddressEmbedded } from "./dealership-address.embedded";

@Entity({ name: "dealerships" })
export class DealershipEntity {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column()
  name: string;

  @Column()
  slug: string;

  @Column({ nullable: true })
  avatar_url?: string;

  @Column({ nullable: true })
  banner_url?: string;

  @Column()
  description: string;

  @Column({ nullable: true })
  website_url?: string;

  @Column()
  email: string;

  @Column()
  phone_code: string;

  @Column()
  phone: string;

  /** Texto de una línea; con `address_details.route` lo recompone el backend. */
  @Column()
  address: string;

  /** Columnas `route`, `street_number`, … sin prefijo (ver embedded). */
  @Column(() => DealershipAddressEmbedded, { prefix: false })
  address_details: DealershipAddressEmbedded;

  @Column("decimal", { precision: 10, scale: 8, nullable: true })
  lat?: number;

  @Column("decimal", { precision: 11, scale: 8, nullable: true })
  lng?: number;

  @Column({ name: "is_featured", type: "boolean", default: false })
  is_featured: boolean;

  @Column({ name: "show_phone", type: "boolean", default: true })
  show_phone: boolean;

  @Column({ name: "rating", type: "decimal", precision: 3, scale: 2, nullable: true })
  rating?: number | null;

  /** Plan PRO activo del concesionario (compartido por todos los miembros). */
  @Column({ name: "billing_plan_id", type: "uuid", nullable: true })
  billing_plan_id?: string | null;

  @Column({ name: "max_listings", type: "int", default: 3 })
  max_listings: number;

  @Column({ name: "max_photos", type: "int", default: 6 })
  max_photos: number;

  @Column({ name: "allow_videos", type: "boolean", default: false })
  allow_videos: boolean;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;

  @OneToMany(() => DealershipMembersEntity, (dealership_members) => dealership_members.dealership)
  members: Relation<DealershipMembersEntity[]>;

  @OneToMany(() => DealershipInvitationsEntity, (dealership_invitations) => dealership_invitations.dealership)
  invitations: Relation<DealershipInvitationsEntity[]>;

  @OneToMany(() => DealershipReviewEntity, (review) => review.dealership)
  reviews: Relation<DealershipReviewEntity[]>;

  @OneToMany(() => DealershipSchedule, (schedule) => schedule.dealership)
  schedules: Relation<DealershipSchedule[]>;

  @OneToMany(() => VehicleEntity, (vehicle) => vehicle.dealership)
  vehicles: Relation<VehicleEntity[]>;
}