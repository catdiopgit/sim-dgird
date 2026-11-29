import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { SortFinal, TypeDua } from './ged-categorie-conservation.entity';

export type StatutConservation = 'actif' | 'verse' | 'trie' | 'detruit';

// projet_id/livrable_id/avenant_id/decaissement_id/mission_id/type_projet_valeur_id :
// colonnes ajoutées par les migrations Projets v3/Missions (0072+/0077), hors périmètre
// tant que ces modules n'existent pas côté NestJS (Phases 5/6) — mappées mais toujours
// nulles pour tout document créé par ce module.
@Entity('documents')
export class Document {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'organisation_id' })
  organisationId: string;

  // Nullable depuis 0068 (Projets/Missions peuvent attacher un document sans
  // versement) ; toujours renseigné pour un document créé via GedDocumentsService.
  @Column({ type: 'uuid', name: 'versement_id', nullable: true })
  versementId: string | null;

  @Column({ type: 'uuid', name: 'dossier_id', nullable: true })
  dossierId: string | null;

  // Vestigial (voir GedDossier.categorieId).
  @Column({ type: 'uuid', name: 'categorie_id', nullable: true })
  categorieId: string | null;

  @Column({ type: 'uuid', name: 'entite_id', nullable: true })
  entiteId: string | null;

  @Column({ type: 'uuid', name: 'projet_id', nullable: true })
  projetId: string | null;

  @Column({ type: 'uuid', name: 'livrable_id', nullable: true })
  livrableId: string | null;

  @Column({ type: 'uuid', name: 'avenant_id', nullable: true })
  avenantId: string | null;

  @Column({ type: 'uuid', name: 'decaissement_id', nullable: true })
  decaissementId: string | null;

  @Column({ type: 'uuid', name: 'mission_id', nullable: true })
  missionId: string | null;

  @Column({ type: 'uuid', name: 'type_projet_valeur_id', nullable: true })
  typeProjetValeurId: string | null;

  @Column({ type: 'uuid', name: 'marche_id', nullable: true })
  marcheId: string | null;

  @Column({ type: 'uuid', name: 'phase_marche_id', nullable: true })
  phaseMarcheId: string | null;

  @Column({ type: 'uuid', name: 'marche_candidat_id', nullable: true })
  marcheCandidatId: string | null;

  @Column({ type: 'uuid', name: 'type_marche_valeur_id', nullable: true })
  typeMarcheValeurId: string | null;

  @Column({ type: 'text' })
  titre: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  // jamais lu/écrit par aucune des fonctions portées — mappé pour fidélité de
  // schéma seulement.
  @Column({ type: 'jsonb', default: {} })
  metadata: Record<string, unknown>;

  @Column({ type: 'text', array: true, name: 'mots_cles', default: '{}' })
  motsCles: string[];

  @Column({ type: 'uuid', name: 'version_courante_id', nullable: true })
  versionCouranteId: string | null;

  // Code de liste 'courrier_confidentialite' — partagée avec Courrier, pas une
  // liste GED dédiée.
  @Column({ type: 'uuid', name: 'confidentialite_valeur_id', nullable: true })
  confidentialiteValeurId: string | null;

  // --- Tableau de gestion (migration GedTableauGestion) ---

  // Point de départ de la DUA (décision métier : la date du document, quelle
  // que soit la mention « point de départ » de la catégorie).
  @Column({ type: 'date', name: 'date_document' })
  dateDocument: string;

  @Column({ type: 'uuid', name: 'categorie_conservation_id', nullable: true })
  categorieConservationId: string | null;

  // Copie de la DUA et du sort final de la catégorie au moment où elle est
  // appliquée (une modification ultérieure du référentiel ne se propage que si
  // l'administrateur le demande explicitement).
  @Column({ type: 'text', name: 'dua_type', nullable: true })
  duaType: TypeDua | null;

  @Column({ type: 'int', name: 'dua_annees', nullable: true })
  duaAnnees: number | null;

  @Column({ type: 'text', name: 'sort_final', nullable: true })
  sortFinal: SortFinal | null;

  // Catégories « Validité » seulement : date saisie par l'archiviste.
  @Column({ type: 'date', name: 'date_fin_validite', nullable: true })
  dateFinValidite: string | null;

  // Colonne générée (date_document + DUA, ou date_fin_validite) — lecture seule.
  @Column({ type: 'date', name: 'date_echeance_dua', nullable: true, insert: false, update: false })
  dateEcheanceDua: string | null;

  @Column({ type: 'text', name: 'statut_conservation', default: 'actif' })
  statutConservation: StatutConservation;

  @Column({ type: 'timestamptz', name: 'statut_conservation_le', nullable: true })
  statutConservationLe: Date | null;

  @Column({ type: 'uuid', name: 'statut_conservation_par', nullable: true })
  statutConservationPar: string | null;

  @Column({ type: 'text', name: 'commentaire_conservation', nullable: true })
  commentaireConservation: string | null;

  // Contrôle, audit ou contentieux en cours : aucune destruction possible.
  @Column({ type: 'boolean', default: false })
  gel: boolean;

  @Column({ type: 'text', name: 'motif_gel', nullable: true })
  motifGel: string | null;

  @Column({ type: 'timestamptz', name: 'gel_le', nullable: true })
  gelLe: Date | null;

  @Column({ type: 'uuid', name: 'gel_par', nullable: true })
  gelPar: string | null;

  // Idempotence du cron d'alerte (remis à null quand l'échéance change).
  @Column({ type: 'timestamptz', name: 'alerte_preavis_le', nullable: true })
  alertePreavisLe: Date | null;

  @Column({ type: 'timestamptz', name: 'alerte_echue_le', nullable: true })
  alerteEchueLe: Date | null;

  @Column({ type: 'timestamptz', name: 'date_versement' })
  dateVersement: Date;

  // Maintenu par le trigger SQL app.sync_etape_cache (catégorie 1) — posé une
  // seule fois quand le versement porteur atteint une étape type_etape='finale'.
  @Column({ type: 'timestamptz', name: 'date_archivage', nullable: true })
  dateArchivage: Date | null;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @Column({ type: 'timestamptz', name: 'supprime_le', nullable: true })
  supprimeLe: Date | null;
}
