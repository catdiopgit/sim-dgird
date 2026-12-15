import dayjs from 'dayjs';
import type { SortFinal, StatutConservation } from '../../../services/ged/conservation';
import type { PointDepart } from '../../../services/ged/dossiers';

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

export function dateCourte(date: string | null | undefined): string {
  return date ? dayjs(date).format('DD/MM/YYYY') : '—';
}

export function aujourdhuiIso(): string {
  return dayjs().format('YYYY-MM-DD');
}

// Nombre de jours avant l'échéance (négatif = échue).
export function joursAvant(date: string | null | undefined): number | null {
  if (!date) return null;
  return dayjs(date).startOf('day').diff(dayjs().startOf('day'), 'day');
}

// Refonte GED, lot 2 : points de départ qui demandent une date saisie sur le
// document, et libellé de cette date.
export const POINTS_DEPART_SAISIS: PointDepart[] = ['cloture', 'fin_validite', 'depart_agent'];

export const LIBELLES_DATE_DEPART: Partial<Record<PointDepart, string>> = {
  cloture: 'Date de clôture',
  fin_validite: 'Date de fin de validité',
  depart_agent: "Date de départ de l'agent",
};

export function departASaisir(point: PointDepart | null | undefined): boolean {
  return Boolean(point && POINTS_DEPART_SAISIS.includes(point));
}

export function annees(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return `${n} an${n > 1 ? 's' : ''}`;
}
