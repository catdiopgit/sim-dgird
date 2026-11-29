import { Archive, BellRing, CalendarClock, Ellipsis, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { StatTile, StatTiles } from '../../../components/stats/stats';
import { Button } from '../../../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu';
import { Encart } from '../../../components/ui/encart';
import { Input } from '../../../components/ui/input';
import { NativeSelect } from '../../../components/ui/native-select';
import { PageHeader } from '../../../components/ui/page-header';
import { Skeleton } from '../../../components/ui/skeleton';
import { TabBar } from '../../../components/ui/tab-bar';
import { Tableau } from '../../../components/ui/tableau';
import { useActionsEcheancier, useCategoriesConservation, useEcheancier, useIndicateursEcheancier } from '../../../hooks/ged/useConservation';
import { useOptionsDossiersGed } from '../../../hooks/ged/useDossiers';
import { useProfile } from '../../../hooks/useProfile';
import type { LigneEcheancier, OngletEcheancier, SortFinal } from '../../../services/ged/conservation';
import { ActionConservationDialog, type ActionConservation } from './ActionConservationDialog';
import { BadgeSort, BadgeStatutConservation, Echeance } from './affichage';
import { aujourdhuiIso, dateCourte, libelleDua, LIBELLES_STATUT } from './format';

const HORIZONS = [3, 6, 12, 24];

// Échéancier des durées d'utilité administrative (tableau de gestion) :
// documents échus ou bientôt échus, catégories « Validité » sans date de fin,
// documents classés sans catégorie, gels. Réservé à l'archiviste (ged/archiver).
export function EcheancierPage() {
  const { profile, can } = useProfile();
  const navigate = useNavigate();
  const peutArchiver = can('ged', 'archiver');
  const organisationId = profile?.organisation_id;

  const [onglet, setOnglet] = useState<OngletEcheancier>('echus');
  const [horizon, setHorizon] = useState(3);
  const [sortFinal, setSortFinal] = useState<SortFinal | ''>('');
  const [categorieId, setCategorieId] = useState('');
  const [dossierId, setDossierId] = useState('');
  const [saisie, setSaisie] = useState('');
  const [recherche, setRecherche] = useState('');
  const [action, setAction] = useState<{ document: LigneEcheancier; action: ActionConservation } | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setRecherche(saisie), 300);
    return () => clearTimeout(t);
  }, [saisie]);

  const { data: indicateurs, isLoading: chargementIndicateurs } = useIndicateursEcheancier(peutArchiver);
  const { data: categories } = useCategoriesConservation();
  const optionsDossiers = useOptionsDossiersGed(organisationId);
  const filtres = useMemo(
    () => ({ onglet, horizon_mois: onglet === 'a_echoir' ? horizon : undefined, sort_final: sortFinal, categorie_id: categorieId, dossier_id: dossierId, recherche }),
    [onglet, horizon, sortFinal, categorieId, dossierId, recherche],
  );
  const { data: lignes, isLoading, isFetching } = useEcheancier(filtres, peutArchiver);
  const { alertes } = useActionsEcheancier();

  if (!profile) return <Skeleton className="h-96 w-full" />;
  if (!peutArchiver) {
    return (
      <div className="space-y-5">
        <PageHeader retour={{ vers: '/ged/archives', libelle: 'Archives' }} titre="Échéancier des archives" />
        <Encart variante="attention">L'échéancier est réservé à l'archiviste (permission GED « Archiver »).</Encart>
      </div>
    );
  }

  const aEchoir = indicateurs ? { 3: indicateurs.a_echoir_3, 6: indicateurs.a_echoir_6, 12: indicateurs.a_echoir_12 } : null;
  const aujourdhui = aujourdhuiIso();

  const actionsPour = (l: LigneEcheancier) => {
    const items: { libelle: string; action: ActionConservation; desactive?: string }[] = [];
    if (l.statut_conservation === 'actif') {
      const echu = Boolean(l.date_echeance_dua && l.date_echeance_dua <= aujourdhui);
      items.push({ libelle: 'Marquer versé', action: { type: 'statut', statut: 'verse' } });
      items.push({ libelle: 'Marquer trié', action: { type: 'statut', statut: 'trie' } });
      items.push({
        libelle: 'Marquer détruit',
        action: { type: 'statut', statut: 'detruit' },
        desactive: l.gel ? 'Document gelé' : l.sort_final === 'V' ? 'Sort final : versement' : !echu ? 'DUA non échue' : undefined,
      });
      if (l.dua_type === 'validite') items.push({ libelle: 'Saisir la fin de validité', action: { type: 'fin-validite' } });
      items.push(l.gel ? { libelle: 'Lever le gel', action: { type: 'degeler' } } : { libelle: 'Geler (contrôle, audit, contentieux)', action: { type: 'geler' } });
    } else {
      items.push({ libelle: 'Remettre en conservation active', action: { type: 'reactiver' } });
    }
    return items;
  };

  return (
    <div className="space-y-5">
      <PageHeader
        retour={{ vers: '/ged/archives', libelle: 'Archives' }}
        titre="Échéancier des archives"
        description="Durées d'utilité administrative arrivant à échéance, selon le tableau de gestion"
        actions={
          <>
            <Button variant="outline" onClick={() => navigate('/ged/archives')}>
              <Archive className="text-muted-foreground" />
              Archives
            </Button>
            <Button variant="outline" disabled={alertes.isPending} onClick={() => alertes.mutate()}>
              <BellRing className="text-muted-foreground" />
              {alertes.isPending ? 'Envoi…' : 'Envoyer les alertes maintenant'}
            </Button>
          </>
        }
      />

      <StatTiles>
        <StatTile titre="DUA échues à traiter" valeur={indicateurs?.echus ?? 0} ton={indicateurs?.echus ? 'critique' : undefined} chargement={chargementIndicateurs} onClick={() => setOnglet('echus')} />
        <StatTile
          titre={`À échoir sous ${indicateurs?.preavis_mois ?? 3} mois`}
          valeur={aEchoir ? (aEchoir[(indicateurs?.preavis_mois ?? 3) as 3 | 6 | 12] ?? aEchoir[3]) : 0}
          detail={aEchoir ? `${aEchoir[6]} sous 6 mois · ${aEchoir[12]} sous 12 mois` : undefined}
          chargement={chargementIndicateurs}
          onClick={() => {
            setOnglet('a_echoir');
            setHorizon(HORIZONS.includes(indicateurs?.preavis_mois ?? 3) ? (indicateurs?.preavis_mois ?? 3) : 3);
          }}
        />
        <StatTile titre="Validité sans date de fin" valeur={indicateurs?.validite ?? 0} chargement={chargementIndicateurs} onClick={() => setOnglet('validite')} />
        <StatTile titre="Classés sans catégorie" valeur={indicateurs?.sans_categorie ?? 0} chargement={chargementIndicateurs} onClick={() => setOnglet('sans_categorie')} />
      </StatTiles>

      <TabBar<OngletEcheancier>
        label="Vues de l'échéancier"
        actif={onglet}
        onChange={setOnglet}
        onglets={[
          { cle: 'echus', libelle: 'Échus', compteur: indicateurs?.echus, ton: 'critique' },
          { cle: 'a_echoir', libelle: 'À échoir' },
          { cle: 'validite', libelle: 'Validité à revoir', compteur: indicateurs?.validite },
          { cle: 'sans_categorie', libelle: 'Sans catégorie', compteur: indicateurs?.sans_categorie },
          { cle: 'geles', libelle: 'Gelés', compteur: indicateurs?.geles },
          { cle: 'traites', libelle: 'Traités' },
          { cle: 'tous', libelle: 'Tous' },
        ]}
      />

      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Rechercher un document…" aria-label="Rechercher un document" value={saisie} onChange={(e) => setSaisie(e.target.value)} />
        </div>
        {onglet === 'a_echoir' && (
          <NativeSelect className="w-44" aria-label="Horizon" value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}>
            {HORIZONS.map((h) => (
              <option key={h} value={h}>
                Sous {h} mois
              </option>
            ))}
          </NativeSelect>
        )}
        <NativeSelect className="w-44" aria-label="Sort final" value={sortFinal} onChange={(e) => setSortFinal(e.target.value as SortFinal | '')}>
          <option value="">Tous les sorts</option>
          <option value="V">V — Versement</option>
          <option value="T">T — Tri</option>
          <option value="D">D — Destruction</option>
        </NativeSelect>
        <NativeSelect className="w-60" aria-label="Catégorie" value={categorieId} onChange={(e) => setCategorieId(e.target.value)}>
          <option value="">Toutes les catégories</option>
          {(categories ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} — {c.libelle}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect className="w-60" aria-label="Rubrique" value={dossierId} onChange={(e) => setDossierId(e.target.value)}>
          <option value="">Toutes les rubriques</option>
          {optionsDossiers.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      </div>

      {onglet === 'sans_categorie' && (
        <Encart>
          Ces documents sont classés dans une rubrique qui n'a pas de catégorie par défaut. Paramétrez la rubrique (Administration
          › Paramétrage › Plan de classement) : ses documents sans catégorie recevront automatiquement la catégorie par défaut.
          Vous pouvez aussi reclasser un document depuis son versement.
        </Encart>
      )}

      <div className={isFetching && !isLoading ? 'opacity-70 transition-opacity' : undefined}>
        <Tableau<LigneEcheancier>
          libelle="Échéancier des documents"
          lignes={lignes}
          cleLigne={(l) => l.id}
          chargement={isLoading}
          minLargeur={1000}
          vide={{ icone: CalendarClock, titre: 'Aucun document', description: 'Aucun document ne correspond à cette vue.' }}
          colonnes={[
            {
              cle: 'document',
              titre: 'Document',
              rendu: (l) => (
                <div className="min-w-0">
                  <Link to={`/ged/documents/${l.id}`} className="font-medium hover:underline">
                    {l.titre}
                  </Link>
                  <span className="block truncate text-[12px] text-muted-foreground">{l.dossier_libelle ?? '—'}</span>
                </div>
              ),
            },
            {
              cle: 'categorie',
              titre: 'Catégorie',
              className: 'w-56',
              rendu: (l) =>
                l.categorie_code ? (
                  <span>
                    <span className="font-mono text-[12px] text-muted-foreground">{l.categorie_code}</span> {l.categorie_libelle}
                  </span>
                ) : (
                  <span className="text-muted-foreground">Non définie</span>
                ),
            },
            { cle: 'date', titre: 'Date du document', className: 'w-28 tabular-nums', rendu: (l) => dateCourte(l.date_document) },
            { cle: 'dua', titre: 'DUA', className: 'w-20 whitespace-nowrap', rendu: (l) => libelleDua(l.dua_type, l.dua_annees) },
            {
              cle: 'echeance',
              titre: 'Échéance',
              className: 'w-32',
              rendu: (l) =>
                l.dua_type === 'validite' && !l.date_fin_validite ? (
                  <span className="text-[12px] text-muted-foreground">Fin de validité à saisir</span>
                ) : (
                  <Echeance date={l.date_echeance_dua} actif={l.statut_conservation === 'actif' && !l.gel} />
                ),
            },
            { cle: 'sort', titre: 'Sort', className: 'w-32', rendu: (l) => <BadgeSort sort={l.sort_final} /> },
            {
              cle: 'statut',
              titre: 'Statut',
              className: 'w-36',
              rendu: (l) => (
                <div>
                  <BadgeStatutConservation statut={l.statut_conservation} gel={l.gel} />
                  {l.statut_conservation !== 'actif' && l.statut_conservation_le && (
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      {LIBELLES_STATUT[l.statut_conservation]} le {dateCourte(l.statut_conservation_le)}
                    </span>
                  )}
                  {l.gel && l.motif_gel && <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{l.motif_gel}</span>}
                </div>
              ),
            },
            {
              cle: 'actions',
              titre: <span className="sr-only">Actions</span>,
              className: 'w-12',
              rendu: (l) => (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label={`Actions pour ${l.titre}`}>
                      <Ellipsis />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {actionsPour(l).map((item) => (
                      <DropdownMenuItem
                        key={item.libelle}
                        disabled={Boolean(item.desactive)}
                        onSelect={() => setAction({ document: l, action: item.action })}
                      >
                        {item.libelle}
                        {item.desactive && <span className="ml-auto pl-3 text-[11px] text-muted-foreground">{item.desactive}</span>}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ),
            },
          ]}
        />
        {lignes && lignes.length >= 1000 && (
          <p className="mt-2 text-[12px] text-muted-foreground">Affichage limité aux 1 000 premiers documents : affinez les filtres.</p>
        )}
      </div>

      <ActionConservationDialog document={action?.document ?? null} action={action?.action ?? null} onClose={() => setAction(null)} />
    </div>
  );
}
