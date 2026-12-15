import {
  LIBELLES_POINT_DEPART,
  regleDe,
  type GedDossier,
  type RegleTroisAges,
} from '../../../services/ged/dossiers';

export interface RegleResolue {
  regle: RegleTroisAges | null;
  // Rubrique qui porte la règle (elle-même ou le plus proche parent).
  source: GedDossier | null;
  herite: boolean;
}

// Règle de chaque rubrique : la sienne ou celle du plus proche parent qui en
// porte une (même règle que le serveur).
export function construireResolveurRegles(dossiers: GedDossier[]): (id: string) => RegleResolue {
  const parId = new Map(dossiers.map((d) => [d.id, d]));
  const cache = new Map<string, RegleResolue>();
  const resoudre = (id: string, profondeur = 0): RegleResolue => {
    const enCache = cache.get(id);
    if (enCache) return enCache;
    const d = parId.get(id);
    let r: RegleResolue = { regle: null, source: null, herite: false };
    if (d) {
      const propre = regleDe(d);
      if (propre) r = { regle: propre, source: d, herite: false };
      else if (d.parent_dossier_id && profondeur < 50) {
        const p = resoudre(d.parent_dossier_id, profondeur + 1);
        r = { ...p, herite: p.regle !== null };
      }
    }
    cache.set(id, r);
    return r;
  };
  return (id) => resoudre(id);
}

export function annees(n: number): string {
  return `${n} an${n > 1 ? 's' : ''}`;
}

// « 3 + 7 ans · fin d'année » : résumé d'une règle sur une ligne.
export function resumeRegle(r: RegleTroisAges): string {
  return `${r.ageCourant} + ${annees(r.ageIntermediaire)} · ${LIBELLES_POINT_DEPART[r.pointDepart].toLowerCase()}`;
}
