import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export const POINTS_DEPART = ['date_document', 'fin_annee', 'cloture', 'fin_validite', 'depart_agent'] as const;
export type PointDepart = (typeof POINTS_DEPART)[number];
// C = conservation définitive, T = tri, D = destruction.
export const SORTS_FINAUX_PLAN = ['C', 'T', 'D'] as const;
export type SortFinalPlan = (typeof SORTS_FINAUX_PLAN)[number];

// `chemin` (ltree) volontairement pas mappé — trigger SQL app.set_ged_dossier_chemin
// (catégorie 1, même limitation connue que entites.chemin/set_entite_chemin : déplacer
// un sous-arbre ne recalcule pas récursivement le chemin des descendants). `niveau` est
// lui aussi maintenu par ce trigger, mappé en lecture seulement (jamais écrit par le service).
@Entity('ged_dossiers')
export class GedDossier {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'organisation_id' })
  organisationId: string;

  // null = dossier transverse (organisation entière).
  @Column({ type: 'uuid', name: 'entite_id', nullable: true })
  entiteId: string | null;

  @Column({ type: 'uuid', name: 'parent_dossier_id', nullable: true })
  parentDossierId: string | null;

  @Column({ type: 'text' })
  code: string;

  @Column({ type: 'text' })
  libelle: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  // Vestigial : plus aucune fonction ne le renseigne (fn_creer_categorie_ged/
  // fn_modifier_categorie_ged supprimées en 0062). Colonne conservée pour
  // fidélité de schéma, jamais écrite par GedDossiersService.
  @Column({ type: 'uuid', name: 'categorie_id', nullable: true })
  categorieId: string | null;

  @Column({ type: 'int', default: 0 })
  niveau: number;

  // v8.6 : ordre d'affichage (ordre officiel du plan) et activation.
  @Column({ type: 'int', default: 0 })
  ordre: number;

  @Column({ type: 'boolean', default: true })
  actif: boolean;

  @Column({ type: 'text', nullable: true })
  icone: string | null;

  @Column({ type: 'text', nullable: true })
  couleur: string | null;

  // Refonte GED, lot 1 : règle des trois âges portée par la rubrique (complète
  // ou absente ; absente = héritée du plus proche parent qui en a une).
  @Column({ type: 'text', nullable: true })
  exemples: string | null;

  @Column({ type: 'text', name: 'service_producteur', nullable: true })
  serviceProducteur: string | null;

  @Column({ type: 'int', name: 'age_courant', nullable: true })
  ageCourant: number | null;

  @Column({ type: 'int', name: 'age_intermediaire', nullable: true })
  ageIntermediaire: number | null;

  @Column({ type: 'text', name: 'point_depart', nullable: true })
  pointDepart: PointDepart | null;

  @Column({ type: 'text', name: 'sort_final', nullable: true })
  sortFinal: SortFinalPlan | null;

  @Column({ type: 'text', nullable: true })
  observations: string | null;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @Column({ type: 'timestamptz', name: 'supprime_le', nullable: true })
  supprimeLe: Date | null;
}
