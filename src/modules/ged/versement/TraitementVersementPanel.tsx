import { Archive, CornerUpLeft } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Champ } from '../../../components/form/champ';
import { FormDialog } from '../../../components/form/form-dialog';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Encart } from '../../../components/ui/encart';
import { Input, Textarea } from '../../../components/ui/input';
import { NativeSelect } from '../../../components/ui/native-select';
import { useDossiers, useOptionsDossiersGed } from '../../../hooks/ged/useDossiers';
import { useArchiverVersement, useCodeProposeVersement, useRenvoyerVersement } from '../../../hooks/ged/useVersements';
import { LIBELLES_POINT_DEPART } from '../../../services/ged/dossiers';
import type { GedVersement } from '../../../services/ged/versements';
import { BadgeSortPlan } from '../plan/BadgeSortPlan';
import { annees, construireResolveurRegles } from '../plan/reglesPlan';

interface Props {
  organisationId: string;
  versement: GedVersement;
  nbDocuments: number;
  // Archivage direct d'un brouillon de l'archiviste : pas de renvoi possible.
  direct: boolean;
}

// Refonte GED, lot 3 : traitement d'un versement par l'archiviste sur un seul
// écran. Il confirme ou change la rubrique proposée (la règle de conservation
// s'affiche aussitôt), garde ou corrige le code d'archivage proposé, puis
// archive ou renvoie pour correction.
export function TraitementVersementPanel({ organisationId, versement, nbDocuments, direct }: Props) {
  const { data: dossiers } = useDossiers(organisationId);
  const options = useOptionsDossiersGed(organisationId);
  const resoudre = useMemo(() => construireResolveurRegles(dossiers ?? []), [dossiers]);

  const [rubriqueId, setRubriqueId] = useState(versement.dossier_cible_id ?? '');
  const [code, setCode] = useState('');
  const [codeModifie, setCodeModifie] = useState(false);
  const [renvoiOuvert, setRenvoiOuvert] = useState(false);
  const [motif, setMotif] = useState('');

  const { data: propose } = useCodeProposeVersement(versement.id, rubriqueId || null, true);
  const archiver = useArchiverVersement(versement.id);
  const renvoyer = useRenvoyerVersement(versement.id);

  // Le code suit la rubrique tant que l'archiviste ne l'a pas retouché.
  useEffect(() => {
    if (!codeModifie && propose?.code) setCode(propose.code);
  }, [propose?.code, codeModifie]);

  const { regle, source, herite } = rubriqueId ? resoudre(rubriqueId) : { regle: null, source: null, herite: false };
  const pret = Boolean(rubriqueId) && Boolean(code.trim()) && nbDocuments > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{direct ? 'Archiver ce versement' : 'Traitement du versement'}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Champ label="Rubrique du plan" htmlFor="traitement-rubrique" requis aide={direct ? undefined : "Proposée par le déposant : confirmez-la ou choisissez-en une autre."}>
          <NativeSelect
            id="traitement-rubrique"
            value={rubriqueId}
            onChange={(e) => {
              setRubriqueId(e.target.value);
              setCodeModifie(false);
            }}
          >
            <option value="">Choisir une rubrique…</option>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </NativeSelect>
        </Champ>

        {rubriqueId &&
          (regle ? (
            <div className="rounded-lg bg-muted/60 p-3 text-[13px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">
                  {annees(regle.ageCourant)} + {annees(regle.ageIntermediaire)}
                </span>
                <span className="text-muted-foreground">à partir de : {LIBELLES_POINT_DEPART[regle.pointDepart].toLowerCase()}</span>
                <BadgeSortPlan sort={regle.sortFinal} />
              </div>
              {herite && source && <p className="mt-1 text-[12px] text-muted-foreground">Règle héritée de {source.code}.</p>}
            </div>
          ) : (
            <Encart variante="attention">
              Cette rubrique n'a pas de règle de conservation : les documents apparaîtront dans l'échéancier, onglet « Sans règle ».
            </Encart>
          ))}

        <Champ
          label="Code d'archivage"
          htmlFor="traitement-code"
          requis
          aide={codeModifie && propose?.code ? `Code proposé : ${propose.code}` : 'Proposé par le SIM : vous pouvez le modifier, il doit rester unique.'}
        >
          <div className="flex gap-2">
            <Input
              id="traitement-code"
              className="font-mono"
              maxLength={40}
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setCodeModifie(true);
              }}
            />
            {codeModifie && propose?.code && (
              <Button type="button" variant="outline" onClick={() => setCodeModifie(false)}>
                Reprendre
              </Button>
            )}
          </div>
        </Champ>

        <div className="flex flex-wrap gap-2 pt-1">
          <Button disabled={!pret || archiver.isPending} onClick={() => archiver.mutate({ rubriqueId, codeArchivage: code.trim() })}>
            <Archive />
            {archiver.isPending ? 'Archivage…' : 'Archiver'}
          </Button>
          {!direct && (
            <Button variant="outline" onClick={() => setRenvoiOuvert(true)}>
              <CornerUpLeft className="text-muted-foreground" />
              Renvoyer pour correction
            </Button>
          )}
        </div>
        {nbDocuments === 0 && <p className="text-[12px] text-muted-foreground">Ajoutez au moins un document avant d'archiver.</p>}
      </CardContent>

      <FormDialog
        open={renvoiOuvert}
        onClose={() => setRenvoiOuvert(false)}
        titre="Renvoyer pour correction"
        description="Le versement redevient un brouillon du déposant, qui voit votre motif en tête de la fiche."
        enCours={renvoyer.isPending}
        validerDesactive={!motif.trim()}
        libelleValider="Renvoyer"
        onSubmit={(e) => {
          e.preventDefault();
          renvoyer.mutate(motif.trim(), {
            onSuccess: () => {
              setRenvoiOuvert(false);
              setMotif('');
            },
          });
        }}
      >
        <Champ label="Ce que le déposant doit corriger" htmlFor="renvoi-motif" requis>
          <Textarea id="renvoi-motif" rows={4} value={motif} onChange={(e) => setMotif(e.target.value)} autoFocus />
        </Champ>
      </FormDialog>
    </Card>
  );
}
