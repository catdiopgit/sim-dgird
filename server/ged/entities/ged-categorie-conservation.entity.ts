import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type TypeDua = 'duree' | 'validite';
export type SortFinal = 'V' | 'T' | 'D';

// Catégorie du tableau de gestion des archives (DUA + sort final), paramétrable
// par organisation. Chargée par la migration GedTableauGestion avec les 42
// catégories agrégées de la DGIRD. point_depart est indicatif : la DUA court
// toujours à partir de documents.date_document (décision métier).
@Entity('ged_categories_conservation')
export class GedCategorieConservation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'organisation_id' })
  organisationId: string;

  @Column({ type: 'text' })
  code: string;

  @Column({ type: 'text', nullable: true })
  serie: string | null;

  @Column({ type: 'text' })
  libelle: string;

  @Column({ type: 'text', nullable: true })
  contenu: string | null;

  @Column({ type: 'text', name: 'sous_series', nullable: true })
  sousSeries: string | null;

  @Column({ type: 'text', name: 'type_dua' })
  typeDua: TypeDua;

  @Column({ type: 'int', name: 'dua_annees', nullable: true })
  duaAnnees: number | null;

  @Column({ type: 'text', name: 'point_depart', nullable: true })
  pointDepart: string | null;

  @Column({ type: 'text', name: 'sort_final' })
  sortFinal: SortFinal;

  @Column({ type: 'text', nullable: true })
  observations: string | null;

  @Column({ type: 'int', default: 0 })
  ordre: number;

  @Column({ type: 'boolean', default: true })
  actif: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
