import { api } from '../../config/apiClient';
import { toCamelCase, toSnakeCase } from '../../utils/caseMapping';
import type { Document } from './documents';

// Tableau de gestion des archives (server/ged/ged-conservation.controller.ts) :
// référentiel des catégories (DUA, sort final), paramétrage des rubriques du
// plan de classement, échéancier et actions de l'archiviste.

export type TypeDua = 'duree' | 'validite';
export type SortFinal = 'V' | 'T' | 'D';
export type StatutConservation = 'actif' | 'verse' | 'trie' | 'detruit';

export interface CategorieConservation {
  id: string;
  organisation_id: string;
  code: string;
  serie: string | null;
  libelle: string;
  contenu: string | null;
  sous_series: string | null;
  type_dua: TypeDua;
  dua_annees: number | null;
  point_depart: string | null;
  sort_final: SortFinal;
  observations: string | null;
  ordre: number;
  actif: boolean;
  created_at: string;
  updated_at: string;
}

export interface CategorieConservationPayload {
  code: string;
  libelle: string;
  serie?: string | null;
  contenu?: string | null;
  sous_series?: string | null;
  type_dua: TypeDua;
  dua_annees?: number | null;
  point_depart?: string | null;
  sort_final: SortFinal;
  observations?: string | null;
  ordre?: number;
}

export interface ModifierCategoriePayload extends Partial<CategorieConservationPayload> {
  actif?: boolean;
  appliquer_aux_documents?: boolean;
}

export interface LienDossierCategorie {
  dossier_id: string;
  categorie_id: string;
  par_defaut: boolean;
}

export interface CategoriesEffectives {
  dossier_source_id: string | null;
  categorie_ids: string[];
  categorie_par_defaut_id: string | null;
}

export type OngletEcheancier = 'echus' | 'a_echoir' | 'validite' | 'sans_categorie' | 'geles' | 'traites' | 'tous';

export interface FiltresEcheancier {
  onglet: OngletEcheancier;
  horizon_mois?: number;
  sort_final?: SortFinal | '';
  categorie_id?: string;
  dossier_id?: string;
  recherche?: string;
}

export interface LigneEcheancier {
  id: string;
  titre: string;
  date_document: string;
  date_echeance_dua: string | null;
  date_fin_validite: string | null;
  dua_type: TypeDua | null;
  dua_annees: number | null;
  sort_final: SortFinal | null;
  statut_conservation: StatutConservation;
  statut_conservation_le: string | null;
  commentaire_conservation: string | null;
  gel: boolean;
  motif_gel: string | null;
  categorie_id: string | null;
  categorie_code: string | null;
  categorie_libelle: string | null;
  categorie_observations: string | null;
  dossier_id: string | null;
  dossier_code: string | null;
  dossier_libelle: string | null;
}

export interface IndicateursEcheancier {
  echus: number;
  a_echoir_3: number;
  a_echoir_6: number;
  a_echoir_12: number;
  validite: number;
  sans_categorie: number;
  geles: number;
  preavis_mois: number;
}

const BASE = '/ged/conservation';

// --- Référentiel ---

export async function listCategoriesConservation(): Promise<CategorieConservation[]> {
  return toSnakeCase<CategorieConservation[]>(await api.get<unknown[]>(`${BASE}/categories`));
}

export async function creerCategorieConservation(payload: CategorieConservationPayload): Promise<CategorieConservation> {
  return toSnakeCase<CategorieConservation>(await api.post<unknown>(`${BASE}/categories`, toCamelCase(payload)));
}

export async function modifierCategorieConservation(id: string, payload: ModifierCategoriePayload): Promise<CategorieConservation> {
  return toSnakeCase<CategorieConservation>(await api.patch<unknown>(`${BASE}/categories/${id}`, toCamelCase(payload)));
}

export async function supprimerCategorieConservation(id: string): Promise<void> {
  await api.delete(`${BASE}/categories/${id}`);
}

export async function lirePreavisAlerte(): Promise<number> {
  return (await api.get<{ mois: number }>(`${BASE}/preavis`)).mois;
}

export async function modifierPreavisAlerte(mois: number): Promise<number> {
  return (await api.put<{ mois: number }>(`${BASE}/preavis`, { mois })).mois;
}

// --- Rubriques du plan de classement ---

export async function listLiensDossierCategories(): Promise<LienDossierCategorie[]> {
  return toSnakeCase<LienDossierCategorie[]>(await api.get<unknown[]>(`${BASE}/dossiers`));
}

export async function parametrerDossier(
  dossierId: string,
  categorieIds: string[],
  categorieParDefautId: string | null,
): Promise<{ categories_effectives: CategoriesEffectives; documents_mis_a_jour: number }> {
  const data = await api.put<unknown>(`${BASE}/dossiers/${dossierId}`, { categorieIds, categorieParDefautId });
  return toSnakeCase<{ categories_effectives: CategoriesEffectives; documents_mis_a_jour: number }>(data);
}

// --- Échéancier ---

export async function getIndicateursEcheancier(): Promise<IndicateursEcheancier> {
  return api.get<IndicateursEcheancier>(`${BASE}/echeancier/indicateurs`);
}

export async function listEcheancier(filtres: FiltresEcheancier): Promise<LigneEcheancier[]> {
  const params: Record<string, string> = { onglet: filtres.onglet };
  if (filtres.horizon_mois) params.horizonMois = String(filtres.horizon_mois);
  if (filtres.sort_final) params.sortFinal = filtres.sort_final;
  if (filtres.categorie_id) params.categorieId = filtres.categorie_id;
  if (filtres.dossier_id) params.dossierId = filtres.dossier_id;
  if (filtres.recherche?.trim()) params.recherche = filtres.recherche.trim();
  return api.get<LigneEcheancier[]>(`${BASE}/echeancier`, params);
}

export async function declencherAlertesEcheancier(): Promise<{
  nouveauxEchus: number;
  nouveauxPreavis: number;
  destinataires: number;
  notifications: number;
}> {
  return api.post(`${BASE}/echeancier/alertes`, {});
}

export async function gelerDocument(id: string, gel: boolean, motif?: string | null): Promise<Document> {
  return toSnakeCase<Document>(await api.post<unknown>(`${BASE}/documents/${id}/gel`, { gel, motif: motif ?? null }));
}

export async function changerStatutConservation(id: string, statut: StatutConservation, commentaire?: string | null): Promise<Document> {
  return toSnakeCase<Document>(
    await api.post<unknown>(`${BASE}/documents/${id}/statut`, { statut, commentaire: commentaire ?? null }),
  );
}

export async function definirFinValidite(id: string, date: string | null): Promise<Document> {
  return toSnakeCase<Document>(await api.post<unknown>(`${BASE}/documents/${id}/fin-validite`, { date }));
}
