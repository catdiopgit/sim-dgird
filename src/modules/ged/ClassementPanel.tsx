import { CheckCircle2, FolderInput } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Champ } from '../../components/form/champ';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { NativeSelect } from '../../components/ui/native-select';
import { useCategoriesConservation, useLiensDossierCategories } from '../../hooks/ged/useConservation';
import { useDossiers, useOptionsDossiersGed } from '../../hooks/ged/useDossiers';
import { useClasserVersement } from '../../hooks/ged/useVersements';
import type { Document } from '../../services/ged/documents';
import type { GedVersement } from '../../services/ged/versements';
import { BadgeSort } from './conservation/affichage';
import { dateCourte, echeancePrevue, libelleDua } from './conservation/format';
import { construireResolveurRubriques } from './conservation/heritage';

interface Props {
  organisationId: string;
  versement: GedVersement;
  nbDocuments: number;
  documents: Document[];
}

// v8.6.4 — Classement du versement par l'archiviste (étape « En classement ») :
// il saisit le code d'archivage et choisit l'emplacement dans le plan ; le SIM
// crée sous cet emplacement le dossier du versement (code d'archivage +
// objet) et y range tous ses documents d'un coup. Un nouveau classement avant
// l'archivage met simplement ce dossier à jour.
// Tableau de gestion : la catégorie (DUA, sort final) proposée est celle de
// l'emplacement choisi ; elle s'applique à tous les documents du versement.
export function ClassementPanel({ organisationId, versement, nbDocuments, documents }: Props) {
  const options = useOptionsDossiersGed(organisationId, versement.dossier_cible_id).filter(
    (o) => o.value !== versement.dossier_versement_id,
  );
  const classer = useClasserVersement(versement.id);
  const { data: dossiers } = useDossiers(organisationId);
  const { data: liens } = useLiensDossierCategories();
  const { data: categories } = useCategoriesConservation();
  const resoudre = useMemo(() => construireResolveurRubriques(dossiers ?? [], liens ?? []), [dossiers, liens]);
  const categorieParId = useMemo(() => new Map((categories ?? []).map((c) => [c.id, c])), [categories]);

  // Catégorie déjà portée par les documents du versement (si elle est commune).
  const categorieActuelle = useMemo(() => {
    const ids = [...new Set(documents.map((d) => d.categorie_conservation_id).filter((x): x is string => Boolean(x)))];
    return ids.length === 1 ? ids[0] : '';
  }, [documents]);

  const [code, setCode] = useState(versement.code_archivage ?? '');
  const [emplacement, setEmplacement] = useState(versement.dossier_cible_id ?? '');
  const [categorieId, setCategorieId] = useState(categorieActuelle);

  useEffect(() => {
    setCode(versement.code_archivage ?? '');
    setEmplacement(versement.dossier_cible_id ?? '');
  }, [versement.code_archivage, versement.dossier_cible_id]);
  useEffect(() => setCategorieId(categorieActuelle), [categorieActuelle]);

  // Catégories proposées : celles de l'emplacement (ou de son plus proche
  // parent paramétré), sinon tout le tableau de gestion.
  const parametrage = resoudre(emplacement || null);
  const rubriqueParametree = parametrage.categorieIds.length > 0;
  const choix = (categories ?? []).filter((c) => (rubriqueParametree ? parametrage.categorieIds.includes(c.id) : c.actif));
  const choisie = categorieId && choix.some((c) => c.id === categorieId) ? categorieId : '';
  const effective = categorieParId.get(choisie || parametrage.parDefautId || '') ?? null;
  const defaut = parametrage.parDefautId ? categorieParId.get(parametrage.parDefautId) : null;

  // Échéances prévues, de la plus proche à la plus lointaine, selon la date de chaque document.
  const echeances = effective
    ? documents
        .map((d) => echeancePrevue(d.date_document, effective.type_dua, effective.dua_annees))
        .filter((x): x is string => Boolean(x))
        .sort()
    : [];

  const classe = Boolean(versement.code_archivage && versement.dossier_versement_id);
  const valide = code.trim().length > 0 && emplacement.length > 0;

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Classement du versement</CardTitle>
          <CardDescription className="mt-1">
            Saisissez le code d'archivage et choisissez l'emplacement dans le plan de classement. Le SIM y crée le dossier
            du versement et y range ses {nbDocuments} document{nbDocuments > 1 ? 's' : ''}.
          </CardDescription>
        </div>
        {classe && (
          <Badge variant="success" shape="pill" className="shrink-0">
            <CheckCircle2 />
            Classé
          </Badge>
        )}
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valide) {
              classer.mutate({
                codeArchivage: code.trim(),
                dossierParentId: emplacement,
                categorieConservationId: choisie || parametrage.parDefautId || null,
              });
            }
          }}
        >
          <div className="grid gap-4 sm:grid-cols-[220px_1fr]">
            <Champ label="Code d'archivage" htmlFor="code-archivage" requis aide="Unique ; repris comme code du dossier.">
              <Input
                id="code-archivage"
                className="font-mono"
                maxLength={40}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Ex. DR/2026/015"
              />
            </Champ>
            <Champ label="Emplacement dans le plan" htmlFor="emplacement-plan" requis>
              <NativeSelect id="emplacement-plan" value={emplacement} onChange={(e) => setEmplacement(e.target.value)}>
                <option value="">Choisir…</option>
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
            </Champ>
          </div>

          <Champ label="Catégorie du tableau de gestion" htmlFor="categorie-conservation">
            <NativeSelect
              id="categorie-conservation"
              value={choisie}
              disabled={!emplacement}
              onChange={(e) => setCategorieId(e.target.value)}
            >
              <option value="">
                {defaut ? `Par défaut de l'emplacement — ${defaut.code} ${defaut.libelle}` : 'Aucune catégorie'}
              </option>
              {choix.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.libelle} ({libelleDua(c.type_dua, c.dua_annees)}, {c.sort_final})
                </option>
              ))}
            </NativeSelect>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
              {!emplacement ? (
                "Choisissez d'abord l'emplacement."
              ) : effective ? (
                <>
                  <span>
                    DUA : <strong className="text-foreground">{libelleDua(effective.type_dua, effective.dua_annees)}</strong>
                  </span>
                  <BadgeSort sort={effective.sort_final} />
                  <span>
                    Échéance :{' '}
                    <strong className="text-foreground">
                      {effective.type_dua === 'validite'
                        ? "fin de validité (saisie dans l'échéancier)"
                        : echeances.length === 0
                          ? '—'
                          : echeances[0] === echeances[echeances.length - 1]
                            ? dateCourte(echeances[0])
                            : `du ${dateCourte(echeances[0])} au ${dateCourte(echeances[echeances.length - 1])}`}
                    </strong>{' '}
                    (date de chaque document + DUA)
                  </span>
                </>
              ) : rubriqueParametree ? (
                'Choisissez la catégorie applicable aux documents de ce versement.'
              ) : (
                'Emplacement non paramétré dans le tableau de gestion : choisissez la catégorie applicable.'
              )}
            </p>
          </Champ>

          <div className="flex justify-end">
            <Button type="submit" disabled={!valide || classer.isPending}>
              <FolderInput />
              {classer.isPending ? 'Classement…' : classe ? 'Mettre à jour le classement' : 'Classer le versement'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
