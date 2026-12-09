import { api } from '../../config/apiClient';
import { toSnakeCase } from '../../utils/caseMapping';
import type { Document } from './documents';
import type { PointDepart } from './dossiers';

// Conservation des archives (server/ged/ged-conservation.controller.ts) :
// préavis des alertes, échéancier et actions de l'archiviste. Les règles des
// trois âges sont portées par le plan de classement (lot 4 : plus de tableau
// de gestion par catégories).

export type SortFinal = 'V' | 'T' | 'D';
export type StatutConservation = 'actif' | 'verse' | 'trie' | 'detruit';

export type OngletEcheancier = 'echus' | 'a_echoir' | 'intermediaire' | 'a_renseigner' | 'sans_regle' | 'geles' | 'traites' | 'tous';

export interface FiltresEcheancier {
  onglet: OngletEcheancier;
  horizon_mois?: number;
  sort_final?: SortFinal | '';
  dossier_id?: string;
  recherche?: string;
}

export interface LigneEcheancier {
  id: string;
  titre: string;
  date_document: string;
  date_echeance_dua: string | null;
  date_depart_saisie: string | null;
  date_fin_age_courant: string | null;
  point_depart: PointDepart | null;
  age_courant: number | null;
  age_intermediaire: number | null;
  regle_source_id: string | null;
  regle_source_code: string | null;
  regle_source_libelle: string | null;
  sort_final: SortFinal | null;
  statut_conservation: StatutConservation;
  statut_conservation_le: string | null;
  commentaire_conservation: string | null;
  gel: boolean;
  motif_gel: string | null;
  dossier_id: string | null;
  dossier_code: string | null;
  dossier_libelle: string | null;
}

export interface IndicateursEcheancier {
  echus: number;
  a_echoir_3: number;
  a_echoir_6: number;
  a_echoir_12: number;
  intermediaire: number;
  a_renseigner: number;
  sans_regle: number;
  geles: number;
  preavis_mois: number;
}

const BASE = '/ged/conservation';

export async function lirePreavisAlerte(): Promise<number> {
  return (await api.get<{ mois: number }>(`${BASE}/preavis`)).mois;
}

export async function modifierPreavisAlerte(mois: number): Promise<number> {
  return (await api.put<{ mois: number }>(`${BASE}/preavis`, { mois })).mois;
}

// --- Échéancier ---

export async function getIndicateursEcheancier(): Promise<IndicateursEcheancier> {
  return api.get<IndicateursEcheancier>(`${BASE}/echeancier/indicateurs`);
}

export async function listEcheancier(filtres: FiltresEcheancier): Promise<LigneEcheancier[]> {
  const params: Record<string, string> = { onglet: filtres.onglet };
  if (filtres.horizon_mois) params.horizonMois = String(filtres.horizon_mois);
  if (filtres.sort_final) params.sortFinal = filtres.sort_final;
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

// Refonte GED, lot 2 : date de l'événement qui sert de point de départ
// (clôture, fin de validité, départ de l'agent).
export async function definirDateDepart(id: string, date: string | null): Promise<Document> {
  return toSnakeCase<Document>(await api.post<unknown>(`${BASE}/documents/${id}/date-depart`, { date }));
}
