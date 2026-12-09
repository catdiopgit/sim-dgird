import { Pencil } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Champ } from '../../../components/form/champ';
import { FormDialog } from '../../../components/form/form-dialog';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Input } from '../../../components/ui/input';
import { useModifierDocument } from '../../../hooks/ged/useDocuments';
import { useActionsEcheancier } from '../../../hooks/ged/useConservation';
import { useDossiers } from '../../../hooks/ged/useDossiers';
import { useProfile } from '../../../hooks/useProfile';
import { LIBELLES_POINT_DEPART } from '../../../services/ged/dossiers';
import type { Document } from '../../../services/ged/documents';
import { BadgeSort, BadgeStatutConservation, Echeance } from './affichage';
import { annees, dateCourte, departASaisir, LIBELLES_DATE_DEPART } from './format';

function Ligne({ label, children, pleine }: { label: string; children: ReactNode; pleine?: boolean }) {
  return (
    <div className={pleine ? 'sm:col-span-2' : undefined}>
      <dt className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-[14px]">{children ?? '—'}</dd>
    </div>
  );
}

// Conservation d'un document : règle des trois âges du plan lue en direct
// (refonte GED, lot 2), date de départ, fin de l'âge courant et échéance du
// sort final. L'archiviste corrige la date du document et saisit la date de
// l'événement de départ quand la règle en demande une.
export function DocumentConservationPanel({ document, peutArchiver }: { document: Document; peutArchiver: boolean }) {
  const actif = document.statut_conservation === 'actif';
  const modifier = useModifierDocument(document.id);
  const { dateDepart } = useActionsEcheancier();
  const { profile } = useProfile();
  const { data: dossiers } = useDossiers(document.regle_source_id ? profile?.organisation_id : undefined);
  const source = document.regle_source_id ? (dossiers ?? []).find((d) => d.id === document.regle_source_id) : undefined;
  const [edition, setEdition] = useState<{ champ: 'document' | 'depart'; valeur: string } | null>(null);
  const aSaisir = departASaisir(document.point_depart);
  const enCours = modifier.isPending || dateDepart.isPending;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Conservation</CardTitle>
        {peutArchiver && (
          <Link to="/ged/echeancier" className="text-[13px] text-primary hover:underline">
            Échéancier
          </Link>
        )}
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
          <Ligne label="Règle du plan" pleine>
            {document.regle_source_id && document.point_depart ? (
              <span>
                {source && (
                  <>
                    <span className="font-mono text-[12px] text-muted-foreground">{source.code}</span> {source.libelle}
                    <br />
                  </>
                )}
                <span className="text-[13px] text-muted-foreground">
                  Âge courant {annees(document.age_courant)} · âge intermédiaire {annees(document.age_intermediaire)} · à partir de :{' '}
                  {LIBELLES_POINT_DEPART[document.point_depart].toLowerCase()}
                  {!actif && ' (figée au sort final)'}
                </span>
              </span>
            ) : document.dossier_id ? (
              <span className="text-muted-foreground">La rubrique n'a pas de règle de conservation : à compléter dans le plan.</span>
            ) : (
              'Document non classé'
            )}
          </Ligne>
          <Ligne label="Date du document">
            <span className="inline-flex items-center gap-1.5">
              {dateCourte(document.date_document)}
              {peutArchiver && actif && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground"
                  aria-label="Modifier la date du document"
                  onClick={() => setEdition({ champ: 'document', valeur: document.date_document })}
                >
                  <Pencil />
                </Button>
              )}
            </span>
          </Ligne>
          {aSaisir && document.point_depart && (
            <Ligne label={LIBELLES_DATE_DEPART[document.point_depart] ?? 'Date de départ'}>
              <span className="inline-flex items-center gap-1.5">
                {document.date_depart_saisie ? dateCourte(document.date_depart_saisie) : <span className="text-muted-foreground">À renseigner</span>}
                {peutArchiver && actif && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground"
                    aria-label="Saisir la date de départ"
                    onClick={() => setEdition({ champ: 'depart', valeur: document.date_depart_saisie ?? '' })}
                  >
                    <Pencil />
                  </Button>
                )}
              </span>
            </Ligne>
          )}
          {document.regle_source_id && (
            <Ligne label="Durée totale">{annees((document.age_courant ?? 0) + (document.age_intermediaire ?? 0))}</Ligne>
          )}
          {document.regle_source_id && (
            <Ligne label="Fin de l'âge courant">
              {document.date_fin_age_courant ? dateCourte(document.date_fin_age_courant) : aSaisir ? <span className="text-muted-foreground">En attente de la date de départ</span> : undefined}
            </Ligne>
          )}
          <Ligne label="Échéance du sort final">
            {aSaisir && !document.date_depart_saisie ? (
              <span className="text-muted-foreground">En attente de la date de départ</span>
            ) : document.date_echeance_dua ? (
              <Echeance date={document.date_echeance_dua} actif={actif && !document.gel} />
            ) : undefined}
          </Ligne>
          <Ligne label="Sort final">{document.sort_final ? <BadgeSort sort={document.sort_final} /> : undefined}</Ligne>
          <Ligne label="Statut">
            <BadgeStatutConservation statut={document.statut_conservation} gel={document.gel} />
          </Ligne>
          {document.gel && <Ligne label="Motif du gel">{document.motif_gel}</Ligne>}
          {!actif && document.commentaire_conservation && (
            <Ligne label="Commentaire" pleine>
              {document.commentaire_conservation}
            </Ligne>
          )}
        </dl>
      </CardContent>

      <FormDialog
        open={edition !== null}
        onClose={() => setEdition(null)}
        titre={edition?.champ === 'depart' ? (document.point_depart && LIBELLES_DATE_DEPART[document.point_depart]) || 'Date de départ' : 'Date du document'}
        description="Les échéances du document sont recalculées selon la règle du plan."
        enCours={enCours}
        validerDesactive={edition?.champ === 'document' ? !edition.valeur : !edition?.valeur && !document.date_depart_saisie}
        onSubmit={(e) => {
          e.preventDefault();
          if (!edition) return;
          const fermer = { onSuccess: () => setEdition(null) };
          if (edition.champ === 'document') modifier.mutate({ date_document: edition.valeur }, fermer);
          else dateDepart.mutate({ id: document.id, date: edition.valeur || null }, fermer);
        }}
      >
        <Champ
          label={edition?.champ === 'depart' ? (document.point_depart && LIBELLES_DATE_DEPART[document.point_depart]) || 'Date de départ' : 'Date du document'}
          htmlFor="conservation-date-edition"
          requis={edition?.champ === 'document'}
        >
          <Input
            id="conservation-date-edition"
            type="date"
            value={edition?.valeur ?? ''}
            onChange={(e) => setEdition((ed) => (ed ? { ...ed, valeur: e.target.value } : ed))}
            autoFocus
          />
        </Champ>
      </FormDialog>
    </Card>
  );
}
