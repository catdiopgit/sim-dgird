import dayjs from 'dayjs';
import type { SortFinal, StatutConservation, TypeDua } from '../../../services/ged/conservation';

export const LIBELLES_SORT: Record<SortFinal, string> = {
  V: 'Versement',
  T: 'Tri',
  D: 'Destruction',
};

export const DESCRIPTIONS_SORT: Record<SortFinal, string> = {
  V: 'Versement aux Archives nationales',
  T: "Tri selon l'observation",
  D: "Destruction sur bordereau d'élimination visé par les Archives nationales",
};

export const LIBELLES_STATUT: Record<StatutConservation, string> = {
  actif: 'Actif',
  verse: 'Versé',
  trie: 'Trié',
  detruit: 'Détruit',
};

export function libelleDua(type: TypeDua | null | undefined, annees: number | null | undefined): string {
  if (!type) return '—';
  if (type === 'validite') return 'Validité';
  return `${annees} an${annees && annees > 1 ? 's' : ''}`;
}

export function dateCourte(date: string | null | undefined): string {
  return date ? dayjs(date).format('DD/MM/YYYY') : '—';
}

// Échéance prévisionnelle affichée avant enregistrement (même règle que la
// colonne générée documents.date_echeance_dua côté base).
export function echeancePrevue(dateDocument: string | null | undefined, type: TypeDua | null | undefined, annees: number | null | undefined): string | null {
  if (!dateDocument || type !== 'duree' || !annees) return null;
  return dayjs(dateDocument).add(annees, 'year').format('YYYY-MM-DD');
}

export function aujourdhuiIso(): string {
  return dayjs().format('YYYY-MM-DD');
}

// Nombre de jours avant l'échéance (négatif = échue).
export function joursAvant(date: string | null | undefined): number | null {
  if (!date) return null;
  return dayjs(date).startOf('day').diff(dayjs().startOf('day'), 'day');
}
