import { api } from '../../config/apiClient';
import { toSnakeCase } from '../../utils/caseMapping';
import type { Database } from '../../types/database';

// v8.6 : le serveur ajoute à chaque dossier son nombre de documents, l'état
// « verrouillé » (des documents sont classés dans le dossier ou dans un de ses
// sous-dossiers : code figé, déplacement et suppression impossibles) et ses
// entités productrices.
export type GedDossier = Database['public']['Tables']['ged_dossiers']['Row'] & {
  nb_documents?: number;
  verrouille?: boolean;
  entites_productrices?: string[];
} & ChampsTableauGestion;

// Refonte GED, lot 1 : la rubrique porte sa règle des trois âges (complète ou
// absente ; absente = héritée du plus proche parent qui en a une).
export type PointDepart = 'date_document' | 'fin_annee' | 'cloture' | 'fin_validite' | 'depart_agent';
export type SortFinalPlan = 'C' | 'T' | 'D';

export interface ChampsTableauGestion {
  exemples?: string | null;
  service_producteur?: string | null;
  age_courant?: number | null;
  age_intermediaire?: number | null;
  point_depart?: PointDepart | null;
  sort_final?: SortFinalPlan | null;
  observations?: string | null;
}

export interface RegleTroisAges {
  ageCourant: number;
  ageIntermediaire: number;
  pointDepart: PointDepart;
  sortFinal: SortFinalPlan;
}

export const POINTS_DEPART: PointDepart[] = ['date_document', 'fin_annee', 'cloture', 'fin_validite', 'depart_agent'];

export const LIBELLES_POINT_DEPART: Record<PointDepart, string> = {
  date_document: 'Date du document',
  fin_annee: "Fin d'année",
  cloture: 'Clôture du dossier',
  fin_validite: 'Fin de validité',
  depart_agent: "Départ de l'agent",
};

export const DESCRIPTIONS_POINT_DEPART: Record<PointDepart, string> = {
  date_document: 'Date portée par le document (signature, émission).',
  fin_annee: "31 décembre de l'année du document : regroupe les documents d'une même année.",
  cloture: "Date à laquelle l'affaire est terminée (apurement, décision définitive, réception…).",
  fin_validite: "Fin d'effet du document (abrogation d'un texte, expiration d'un agrément, mainlevée d'une caution…).",
  depart_agent: "Départ définitif de l'agent (retraite, démission, décès…).",
};

export const LIBELLES_SORT_PLAN: Record<SortFinalPlan, string> = {
  C: 'Conservation définitive',
  T: 'Tri',
  D: 'Destruction',
};

export const DESCRIPTIONS_SORT_PLAN: Record<SortFinalPlan, string> = {
  C: 'Le document est conservé sans limite de durée, pour sa valeur historique ou de preuve.',
  T: 'Une partie est conservée (échantillon, documents de principe), le reste est détruit.',
  D: "Le document est détruit à l'échéance, après visa de l'archiviste.",
};

export function regleDe(d: ChampsTableauGestion): RegleTroisAges | null {
  if (d.age_courant == null || d.age_intermediaire == null || !d.point_depart || !d.sort_final) return null;
  return { ageCourant: d.age_courant, ageIntermediaire: d.age_intermediaire, pointDepart: d.point_depart, sortFinal: d.sort_final };
}

export interface DonneesTableauGestionPayload {
  p_exemples?: string | null;
  p_service_producteur?: string | null;
  p_observations?: string | null;
  // null = pas de règle propre ; absent = inchangé.
  p_regle?: RegleTroisAges | null;
}

function champsTableauGestion(payload: DonneesTableauGestionPayload) {
  return {
    exemples: payload.p_exemples,
    serviceProducteur: payload.p_service_producteur,
    observations: payload.p_observations,
    regle: payload.p_regle,
  };
}

// Le plan de classement EST l'arbre des dossiers (parent_dossier_id).
export async function listDossiers(organisationId: string): Promise<GedDossier[]> {
  const data = await api.get<unknown[]>('/ged/dossiers', { organisationId });
  return toSnakeCase<GedDossier[]>(data);
}

export interface CreerDossierPayload extends DonneesTableauGestionPayload {
  p_libelle: string;
  p_code: string;
  p_entite_id?: string | null;
  p_parent_dossier_id?: string | null;
  p_description?: string | null;
  p_ordre?: number | null;
}

export async function creerDossierGed(payload: CreerDossierPayload): Promise<GedDossier> {
  const data = await api.post<unknown>('/ged/dossiers', {
    code: payload.p_code,
    libelle: payload.p_libelle,
    entiteId: payload.p_entite_id ?? null,
    parentDossierId: payload.p_parent_dossier_id ?? null,
    description: payload.p_description ?? null,
    ordre: payload.p_ordre ?? undefined,
    ...champsTableauGestion(payload),
  });
  return toSnakeCase<GedDossier>(data);
}

export interface ModifierDossierPayload extends DonneesTableauGestionPayload {
  p_dossier_id: string;
  p_code?: string | null;
  p_libelle?: string | null;
  p_description?: string | null;
  p_ordre?: number | null;
  p_actif?: boolean;
  p_parent_dossier_id?: string | null;
  p_deplacer?: boolean;
}

export async function modifierDossierGed(payload: ModifierDossierPayload): Promise<GedDossier> {
  const data = await api.patch<unknown>(`/ged/dossiers/${payload.p_dossier_id}`, {
    code: payload.p_code ?? undefined,
    libelle: payload.p_libelle ?? undefined,
    description: payload.p_description ?? undefined,
    ordre: payload.p_ordre ?? undefined,
    actif: payload.p_actif ?? undefined,
    parentDossierId: payload.p_deplacer ? (payload.p_parent_dossier_id ?? null) : undefined,
    deplacer: payload.p_deplacer ?? undefined,
    ...champsTableauGestion(payload),
  });
  return toSnakeCase<GedDossier>(data);
}

export async function supprimerDossierGed(id: string): Promise<void> {
  await api.delete(`/ged/dossiers/${id}`);
}

export async function definirEntitesProductrices(id: string, entiteIds: string[]): Promise<string[]> {
  return api.put<string[]>(`/ged/dossiers/${id}/entites-productrices`, { entiteIds });
}

// --- Import du plan depuis le classeur Excel (administrateur) ---

export interface LignePlanImport {
  ligne: number;
  code: unknown;
  niveau: unknown;
  intitule: unknown;
  exemples: unknown;
  serviceProducteur: unknown;
  ageCourant: unknown;
  ageIntermediaire: unknown;
  pointDepart: unknown;
  sortFinal: unknown;
  observations: unknown;
}

export interface ResultatImportPlan {
  anomalies: Array<{ ligne: number | null; message: string }>;
  resume: { nbLignes: number; nbCrees: number; nbModifies: number; nbSupprimes: number };
}

export interface ImportPlanHistorique {
  id: string;
  importeLe: string;
  importePar: string | null;
  nomFichier: string;
  nbLignes: number;
  nbCrees: number;
  nbModifies: number;
  nbSupprimes: number;
}

export function verifierImportPlan(lignes: LignePlanImport[]): Promise<ResultatImportPlan> {
  return api.post<ResultatImportPlan>('/ged/dossiers/import/verifier', { lignes });
}

export function importerPlan(nomFichier: string, lignes: LignePlanImport[]): Promise<ResultatImportPlan> {
  return api.post<ResultatImportPlan>('/ged/dossiers/import', { nomFichier, lignes });
}

export function historiqueImportsPlan(): Promise<ImportPlanHistorique[]> {
  return api.get<ImportPlanHistorique[]>('/ged/dossiers/imports');
}

// Refonte GED, lot 2 : documents dont les échéances suivent la règle de la
// rubrique (actifs recalculés, figés au sort final inchangés).
export function impactRegleDossier(id: string): Promise<{ actifs: number; figes: number }> {
  return api.get<{ actifs: number; figes: number }>(`/ged/dossiers/${id}/impact-regle`);
}

export interface CompteurDossier {
  dossier_id: string | null;
  nb: number;
}

// Nombre de documents archivés par dossier (dossier_id null = "Non classés")
// — alimente les badges de comptage de l'explorateur Archives.
export async function compterDocumentsParDossier(versementId?: string | null): Promise<CompteurDossier[]> {
  return api.get<CompteurDossier[]>('/ged/recherche/comptage-par-dossier', versementId ? { versementId } : undefined);
}

// Tri officiel du plan : ordre d'affichage, puis code.
export function comparerDossiers(a: GedDossier, b: GedDossier): number {
  return (a.ordre ?? 0) - (b.ordre ?? 0) || a.code.localeCompare(b.code, 'fr', { numeric: true });
}

// Libellé affiché partout : « CODE — Intitulé ».
export function libelleDossier(d: Pick<GedDossier, 'code' | 'libelle'>): string {
  return `${d.code} — ${d.libelle}`;
}
