import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { FormDialog } from '../../../components/form/form-dialog';
import { Encart } from '../../../components/ui/encart';
import { Input } from '../../../components/ui/input';
import { useCategoriesConservation, useParametrerDossier } from '../../../hooks/ged/useConservation';
import type { CategorieConservation } from '../../../services/ged/conservation';
import type { GedDossier } from '../../../services/ged/dossiers';
import { BadgeSort } from './affichage';
import { libelleDua } from './format';
import type { ParametrageRubrique } from './heritage';

interface Props {
  dossier: GedDossier | null;
  parametrage: ParametrageRubrique | null;
  libelleSource: string | null;
  onClose: () => void;
}

// Catégories du tableau de gestion autorisées sur une rubrique du plan de
// classement, et celle proposée par défaut au classement. Laisser la liste
// vide fait hériter la rubrique de son parent.
export function DossierCategoriesModal({ dossier, parametrage, libelleSource, onClose }: Props) {
  const { data: categories } = useCategoriesConservation();
  const parametrer = useParametrerDossier();
  const [cochees, setCochees] = useState<string[]>([]);
  const [parDefaut, setParDefaut] = useState<string | null>(null);
  const [recherche, setRecherche] = useState('');

  useEffect(() => {
    if (!dossier) return;
    const propre = parametrage && !parametrage.herite;
    setCochees(propre ? parametrage.categorieIds : []);
    setParDefaut(propre ? parametrage.parDefautId : null);
    setRecherche('');
  }, [dossier, parametrage]);

  const parSerie = useMemo(() => {
    const terme = recherche.trim().toLowerCase();
    const groupes = new Map<string, CategorieConservation[]>();
    for (const c of categories ?? []) {
      if (!c.actif && !cochees.includes(c.id)) continue;
      if (terme && ![c.code, c.libelle, c.contenu, c.sous_series].some((v) => v?.toLowerCase().includes(terme))) continue;
      const cle = c.serie ?? 'Sans série';
      groupes.set(cle, [...(groupes.get(cle) ?? []), c]);
    }
    return [...groupes.entries()];
  }, [categories, recherche, cochees]);

  const basculer = (id: string, coche: boolean) => {
    const suivant = coche ? [...cochees, id] : cochees.filter((x) => x !== id);
    setCochees(suivant);
    if (!coche && parDefaut === id) setParDefaut(suivant.length === 1 ? suivant[0] : null);
    if (coche && suivant.length === 1) setParDefaut(id);
  };

  const defautManquant = cochees.length > 1 && !parDefaut;

  return (
    <FormDialog
      open={dossier !== null}
      onClose={onClose}
      titre={dossier ? `Tableau de gestion — ${dossier.libelle}` : ''}
      description="Cochez les catégories applicables aux documents de cette rubrique et choisissez celle proposée par défaut."
      largeur="xl"
      enCours={parametrer.isPending}
      validerDesactive={defautManquant}
      libelleValider="Enregistrer"
      onSubmit={(e) => {
        e.preventDefault();
        if (!dossier) return;
        parametrer.mutate(
          { dossierId: dossier.id, categorieIds: cochees, parDefautId: cochees.length > 0 ? parDefaut : null },
          { onSuccess: onClose },
        );
      }}
    >
      {parametrage?.herite && cochees.length === 0 && (
        <Encart>
          Cette rubrique hérite actuellement du paramétrage de <strong>{libelleSource ?? 'son parent'}</strong>. Cochez des
          catégories pour lui donner un paramétrage propre.
        </Encart>
      )}
      {!parametrage?.herite && parametrage?.sourceId && cochees.length === 0 && (
        <Encart variante="attention">
          Sans catégorie cochée, la rubrique héritera du paramétrage de son dossier parent (s'il en a un).
        </Encart>
      )}
      {defautManquant && <Encart variante="attention">Choisissez la catégorie proposée par défaut.</Encart>}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          placeholder="Rechercher une catégorie…"
          aria-label="Rechercher une catégorie"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
        />
      </div>
      <p className="text-[12px] text-muted-foreground">
        {cochees.length} catégorie{cochees.length > 1 ? 's' : ''} sélectionnée{cochees.length > 1 ? 's' : ''}
      </p>

      <div className="max-h-[50vh] space-y-4 overflow-y-auto pr-1">
        {parSerie.map(([serie, liste]) => (
          <fieldset key={serie}>
            <legend className="mb-1.5 text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{serie}</legend>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {liste.map((c) => {
                const coche = cochees.includes(c.id);
                return (
                  <li key={c.id} className="flex items-start gap-3 px-3 py-2.5">
                    <input
                      id={`cat-${c.id}`}
                      type="checkbox"
                      className="mt-1 size-4 shrink-0 cursor-pointer accent-[var(--primary)]"
                      checked={coche}
                      onChange={(e) => basculer(c.id, e.target.checked)}
                    />
                    <label htmlFor={`cat-${c.id}`} className="min-w-0 flex-1 cursor-pointer">
                      <span className="flex flex-wrap items-center gap-2 text-[13px] font-medium">
                        <span className="font-mono text-[12px] text-muted-foreground">{c.code}</span>
                        {c.libelle}
                        <span className="text-[12px] font-normal text-muted-foreground">· {libelleDua(c.type_dua, c.dua_annees)}</span>
                        <BadgeSort sort={c.sort_final} court />
                      </span>
                      {c.contenu && <span className="block text-[12px] text-muted-foreground">{c.contenu}</span>}
                    </label>
                    {coche && (
                      <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[12px]">
                        <input
                          type="radio"
                          name="categorie-par-defaut"
                          className="size-3.5 accent-[var(--primary)]"
                          checked={parDefaut === c.id}
                          onChange={() => setParDefaut(c.id)}
                        />
                        Par défaut
                      </label>
                    )}
                  </li>
                );
              })}
            </ul>
          </fieldset>
        ))}
      </div>
    </FormDialog>
  );
}
