import type { LienDossierCategorie } from '../../../services/ged/conservation';

export interface ParametrageRubrique {
  // Dossier qui porte le paramétrage (la rubrique elle-même ou son plus proche ancêtre paramétré).
  sourceId: string | null;
  herite: boolean;
  categorieIds: string[];
  parDefautId: string | null;
}

// Même règle que GedConservationService.categoriesEffectives côté serveur :
// une rubrique sans paramétrage propre hérite du plus proche ancêtre paramétré.
export function construireResolveurRubriques(
  dossiers: { id: string; parent_dossier_id: string | null }[],
  liens: LienDossierCategorie[],
): (dossierId: string | null | undefined) => ParametrageRubrique {
  const parentDe = new Map(dossiers.map((d) => [d.id, d.parent_dossier_id]));
  const liensDe = new Map<string, LienDossierCategorie[]>();
  for (const l of liens) {
    const liste = liensDe.get(l.dossier_id) ?? [];
    liste.push(l);
    liensDe.set(l.dossier_id, liste);
  }
  return (dossierId) => {
    let courant = dossierId ?? null;
    let profondeur = 0;
    while (courant && profondeur < 50) {
      const propres = liensDe.get(courant);
      if (propres && propres.length > 0) {
        return {
          sourceId: courant,
          herite: courant !== dossierId,
          categorieIds: propres.map((l) => l.categorie_id),
          parDefautId: propres.find((l) => l.par_defaut)?.categorie_id ?? null,
        };
      }
      courant = parentDe.get(courant) ?? null;
      profondeur++;
    }
    return { sourceId: null, herite: false, categorieIds: [], parDefautId: null };
  };
}
