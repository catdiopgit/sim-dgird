import { FolderTree, Pencil } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { NativeSelect } from '../../../components/ui/native-select';
import { EtatVide } from '../../../components/ui/page-header';
import { comparerDossiers, LIBELLES_POINT_DEPART, type GedDossier, type SortFinalPlan } from '../../../services/ged/dossiers';
import { BadgeSortPlan } from './BadgeSortPlan';
import { annees, construireResolveurRegles } from './reglesPlan';

interface Props {
  dossiers: GedDossier[];
  peutModifier: boolean;
  onModifier: (d: GedDossier) => void;
}

// Refonte GED, lot 1 : le tableau de gestion est une vue du plan. Une ligne par
// rubrique, dans l'ordre du plan ; une règle héritée est affichée en grisé avec
// la rubrique qui la porte.
export function TableauGestionPlan({ dossiers, peutModifier, onModifier }: Props) {
  const [recherche, setRecherche] = useState('');
  const [filtreSort, setFiltreSort] = useState<'' | SortFinalPlan | 'aucune'>('');
  const resoudre = useMemo(() => construireResolveurRegles(dossiers), [dossiers]);

  const lignes = useMemo(() => {
    const plan = dossiers;
    const enfants = new Map<string | null, GedDossier[]>();
    for (const d of plan) {
      const l = enfants.get(d.parent_dossier_id) ?? [];
      l.push(d);
      enfants.set(d.parent_dossier_id, l);
    }
    for (const l of enfants.values()) l.sort(comparerDossiers);
    const ordonnes: Array<{ d: GedDossier; profondeur: number }> = [];
    const parcourir = (parentId: string | null, profondeur: number) => {
      for (const d of enfants.get(parentId) ?? []) {
        ordonnes.push({ d, profondeur });
        parcourir(d.id, profondeur + 1);
      }
    };
    parcourir(null, 0);
    const q = recherche.trim().toLowerCase();
    return ordonnes.filter(({ d }) => {
      if (q && !`${d.code} ${d.libelle} ${d.exemples ?? ''}`.toLowerCase().includes(q)) return false;
      if (filtreSort) {
        const r = resoudre(d.id).regle;
        if (filtreSort === 'aucune' ? r !== null : r?.sortFinal !== filtreSort) return false;
      }
      return true;
    });
  }, [dossiers, recherche, filtreSort, resoudre]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input
          type="search"
          placeholder="Rechercher un code, un intitulé, un exemple…"
          aria-label="Rechercher dans le tableau de gestion"
          className="max-w-xs"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
        />
        <NativeSelect
          aria-label="Filtrer par sort final"
          className="w-auto"
          value={filtreSort}
          onChange={(e) => setFiltreSort(e.target.value as typeof filtreSort)}
        >
          <option value="">Tous les sorts finaux</option>
          <option value="C">C — Conservation définitive</option>
          <option value="T">T — Tri</option>
          <option value="D">D — Destruction</option>
          <option value="aucune">Sans règle</option>
        </NativeSelect>
        <span className="text-[12px] text-muted-foreground">{lignes.length} ligne(s)</span>
      </div>

      {lignes.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border">
          <EtatVide icone={FolderTree} titre="Aucune rubrique" description="Aucune rubrique ne correspond." />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[920px] text-[13px]">
            <thead className="bg-muted/60 text-left text-[12px] text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Code</th>
                <th className="px-3 py-2 font-medium">Intitulé</th>
                <th className="px-3 py-2 text-center font-medium">Âge courant</th>
                <th className="px-3 py-2 text-center font-medium">Âge intermédiaire</th>
                <th className="px-3 py-2 text-center font-medium">Durée totale</th>
                <th className="px-3 py-2 font-medium">Point de départ</th>
                <th className="px-3 py-2 font-medium">Sort final</th>
                <th className="px-3 py-2 font-medium">Observations</th>
                {peutModifier && <th className="w-10 px-2 py-2" aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {lignes.map(({ d, profondeur }) => {
                const { regle, source, herite } = resoudre(d.id);
                const ton = herite ? 'text-muted-foreground' : '';
                return (
                  <tr key={d.id} className={`border-t border-border align-top ${profondeur === 0 ? 'bg-muted/30 font-medium' : ''} ${d.actif === false ? 'opacity-55' : ''}`}>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[12px]">{d.code}</td>
                    <td className="px-3 py-2" style={{ paddingLeft: `${12 + profondeur * 16}px` }}>
                      {d.libelle}
                      {d.exemples && <span className="mt-0.5 block text-[12px] font-normal text-muted-foreground">{d.exemples}</span>}
                    </td>
                    {regle ? (
                      <>
                        <td className={`whitespace-nowrap px-3 py-2 text-center tabular-nums ${ton}`}>{annees(regle.ageCourant)}</td>
                        <td className={`whitespace-nowrap px-3 py-2 text-center tabular-nums ${ton}`}>{annees(regle.ageIntermediaire)}</td>
                        <td className={`whitespace-nowrap px-3 py-2 text-center font-medium tabular-nums ${ton}`}>
                          {annees(regle.ageCourant + regle.ageIntermediaire)}
                        </td>
                        <td className={`px-3 py-2 ${ton}`}>
                          {LIBELLES_POINT_DEPART[regle.pointDepart]}
                          {herite && source && <span className="block text-[11px]">hérité de {source.code}</span>}
                        </td>
                        <td className={`px-3 py-2 ${herite ? 'opacity-70' : ''}`}>
                          <BadgeSortPlan sort={regle.sortFinal} court />
                        </td>
                      </>
                    ) : (
                      <td colSpan={5} className="px-3 py-2 text-muted-foreground">
                        {profondeur === 0 ? '' : 'Pas de règle'}
                      </td>
                    )}
                    <td className="px-3 py-2 text-[12px] font-normal text-muted-foreground">{d.observations}</td>
                    {peutModifier && (
                      <td className="px-2 py-1.5">
                        <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label={`Modifier ${d.code}`} onClick={() => onModifier(d)}>
                          <Pencil />
                        </Button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
