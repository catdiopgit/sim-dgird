import { BellRing, Plus, Search, TableProperties } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ActionsLigne, BoutonModifier, BoutonSuppression } from '../../../components/form/actions-ligne';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Encart } from '../../../components/ui/encart';
import { Input } from '../../../components/ui/input';
import { NativeSelect } from '../../../components/ui/native-select';
import { EnTeteSection } from '../../../components/ui/page-header';
import { Tableau } from '../../../components/ui/tableau';
import {
  useCategorieConservationMutations,
  useCategoriesConservation,
  useModifierPreavisAlerte,
  usePreavisAlerte,
} from '../../../hooks/ged/useConservation';
import type { CategorieConservation } from '../../../services/ged/conservation';
import { BadgeSort } from './affichage';
import { CategorieConservationFormModal } from './CategorieConservationFormModal';
import { libelleDua } from './format';

interface Props {
  peutModifier: boolean;
}

function PreavisAlerte({ peutModifier }: { peutModifier: boolean }) {
  const { data: mois } = usePreavisAlerte();
  const modifier = useModifierPreavisAlerte();
  const [saisie, setSaisie] = useState('');
  useEffect(() => {
    if (mois !== undefined) setSaisie(String(mois));
  }, [mois]);
  const valeur = Number(saisie);
  const valide = Number.isInteger(valeur) && valeur >= 1 && valeur <= 60;

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border p-4">
      <BellRing className="mb-2.5 size-4 text-muted-foreground" aria-hidden />
      <div className="min-w-[220px] flex-1">
        <label htmlFor="preavis-alerte" className="mb-1.5 block text-[13px] font-medium">
          Préavis des alertes à l'archiviste
        </label>
        <p className="text-[12px] text-muted-foreground">
          L'archiviste est prévenu (SIM et e-mail) quand un document entre dans ce délai avant son échéance, puis quand sa
          DUA est échue.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Input
          id="preavis-alerte"
          type="number"
          min={1}
          max={60}
          className="w-20"
          value={saisie}
          disabled={!peutModifier}
          onChange={(e) => setSaisie(e.target.value)}
        />
        <span className="text-[13px] text-muted-foreground">mois</span>
        {peutModifier && (
          <Button variant="outline" disabled={!valide || valeur === mois || modifier.isPending} onClick={() => modifier.mutate(valeur)}>
            Enregistrer
          </Button>
        )}
      </div>
    </div>
  );
}

// Paramétrage > Tableau de gestion : référentiel des catégories (DUA, sort
// final) proposées au classement, et préavis des alertes. Les catégories sont
// rattachées aux rubriques depuis l'onglet Plan de classement.
export function TableauGestionManager({ peutModifier }: Props) {
  const { data: categories, isLoading } = useCategoriesConservation();
  const { remove } = useCategorieConservationMutations();
  const [edition, setEdition] = useState<CategorieConservation | 'nouvelle' | null>(null);
  const [serie, setSerie] = useState('');
  const [recherche, setRecherche] = useState('');

  const series = useMemo(
    () => [...new Set((categories ?? []).map((c) => c.serie).filter((s): s is string => Boolean(s)))],
    [categories],
  );

  const lignes = useMemo(() => {
    const terme = recherche.trim().toLowerCase();
    return (categories ?? []).filter(
      (c) =>
        (!serie || c.serie === serie) &&
        (!terme || [c.code, c.libelle, c.contenu, c.sous_series].some((v) => v?.toLowerCase().includes(terme))),
    );
  }, [categories, serie, recherche]);

  return (
    <div className="space-y-4">
      <EnTeteSection
        titre="Tableau de gestion des archives"
        description="Durée d'utilité administrative (DUA) et sort final de chaque catégorie de documents."
        actions={
          peutModifier && (
            <Button variant="outline" onClick={() => setEdition('nouvelle')}>
              <Plus />
              Nouvelle catégorie
            </Button>
          )
        }
      />
      <Encart className="max-w-4xl">
        La DUA court à partir de la <strong>date du document</strong>. Sort final : <strong>V</strong> = versement aux Archives
        nationales, <strong>T</strong> = tri selon l'observation, <strong>D</strong> = destruction sur bordereau d'élimination
        visé par les Archives nationales. Aucune destruction n'est possible pour un document gelé (contrôle, audit ou contentieux
        en cours). Rattachez les catégories aux rubriques dans l'onglet <em>Plan de classement</em>.
      </Encart>

      <PreavisAlerte peutModifier={peutModifier} />

      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Rechercher un code, une catégorie, un contenu…"
            aria-label="Rechercher dans le tableau de gestion"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
          />
        </div>
        <NativeSelect className="w-64" aria-label="Filtrer par série" value={serie} onChange={(e) => setSerie(e.target.value)}>
          <option value="">Toutes les séries</option>
          {series.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </NativeSelect>
      </div>

      <Tableau<CategorieConservation>
        libelle="Catégories du tableau de gestion"
        lignes={lignes}
        cleLigne={(c) => c.id}
        chargement={isLoading}
        minLargeur={960}
        vide={{ icone: TableProperties, titre: 'Aucune catégorie', description: 'Aucune catégorie ne correspond à ces critères.' }}
        colonnes={[
          { cle: 'code', titre: 'Code', className: 'w-24 font-mono text-[12px] font-medium', rendu: (c) => c.code },
          {
            cle: 'libelle',
            titre: 'Catégorie',
            className: 'min-w-[280px]',
            rendu: (c) => (
              <div className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {c.libelle}
                  {!c.actif && (
                    <Badge variant="muted" shape="pill">
                      Inactive
                    </Badge>
                  )}
                </span>
                {c.contenu && <span className="block text-[12px] text-muted-foreground">{c.contenu}</span>}
              </div>
            ),
          },
          {
            cle: 'dua',
            titre: 'DUA',
            className: 'w-36',
            rendu: (c) => (
              <div>
                <span className="font-medium tabular-nums">{libelleDua(c.type_dua, c.dua_annees)}</span>
                {c.point_depart && <span className="block text-[11px] text-muted-foreground">{c.point_depart}</span>}
              </div>
            ),
          },
          { cle: 'sort', titre: 'Sort', className: 'w-36', rendu: (c) => <BadgeSort sort={c.sort_final} /> },
          {
            cle: 'observations',
            titre: 'Observations',
            className: 'min-w-[200px] text-[12px] text-muted-foreground',
            rendu: (c) => c.observations ?? '—',
          },
          ...(peutModifier
            ? [
                {
                  cle: 'actions',
                  titre: <span className="sr-only">Actions</span>,
                  className: 'w-20',
                  rendu: (c: CategorieConservation) => (
                    <ActionsLigne>
                      <BoutonModifier libelle={`Modifier la catégorie ${c.code}`} onClick={() => setEdition(c)} />
                      <BoutonSuppression
                        libelle={`Supprimer la catégorie ${c.code}`}
                        titre="Supprimer cette catégorie ?"
                        enCours={remove.isPending}
                        onConfirmer={(fermer) => remove.mutate(c.id, { onSuccess: fermer })}
                      >
                        <p>
                          La catégorie <strong>{c.code} — {c.libelle}</strong> sera retirée du tableau de gestion et des
                          rubriques auxquelles elle est rattachée. Si des documents l'utilisent déjà, la suppression est refusée :
                          désactivez-la plutôt.
                        </p>
                      </BoutonSuppression>
                    </ActionsLigne>
                  ),
                },
              ]
            : []),
        ]}
      />

      <CategorieConservationFormModal
        open={edition !== null}
        categorie={edition === 'nouvelle' ? null : edition}
        series={series}
        onClose={() => setEdition(null)}
      />
    </div>
  );
}
