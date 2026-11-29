import { Pencil } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Champ } from '../../../components/form/champ';
import { FormDialog } from '../../../components/form/form-dialog';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Input } from '../../../components/ui/input';
import { useModifierDocument } from '../../../hooks/ged/useDocuments';
import { useCategoriesConservation } from '../../../hooks/ged/useConservation';
import type { Document } from '../../../services/ged/documents';
import { BadgeSort, BadgeStatutConservation, Echeance } from './affichage';
import { dateCourte, libelleDua } from './format';

function Ligne({ label, children, pleine }: { label: string; children: ReactNode; pleine?: boolean }) {
  return (
    <div className={pleine ? 'sm:col-span-2' : undefined}>
      <dt className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-[14px]">{children ?? '—'}</dd>
    </div>
  );
}

// Durée de conservation d'un document (tableau de gestion), en lecture.
export function DocumentConservationPanel({ document, peutArchiver }: { document: Document; peutArchiver: boolean }) {
  const { data: categories } = useCategoriesConservation();
  const categorie = (categories ?? []).find((c) => c.id === document.categorie_conservation_id) ?? null;
  const actif = document.statut_conservation === 'actif';
  const modifier = useModifierDocument(document.id);
  const [edition, setEdition] = useState<string | null>(null);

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
          <Ligne label="Catégorie" pleine>
            {categorie ? (
              <span>
                <span className="font-mono text-[12px] text-muted-foreground">{categorie.code}</span> {categorie.libelle}
              </span>
            ) : document.dossier_id ? (
              'Non définie'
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
                  onClick={() => setEdition(document.date_document)}
                >
                  <Pencil />
                </Button>
              )}
            </span>
          </Ligne>
          <Ligne label="DUA">{document.dua_type ? libelleDua(document.dua_type, document.dua_annees) : undefined}</Ligne>
          <Ligne label="Échéance">
            {document.dua_type === 'validite' && !document.date_fin_validite ? (
              <span className="text-muted-foreground">Fin de validité non saisie</span>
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
          {categorie?.observations && (
            <Ligne label="Observation du tableau de gestion" pleine>
              <span className="text-muted-foreground">{categorie.observations}</span>
            </Ligne>
          )}
        </dl>
      </CardContent>

      <FormDialog
        open={edition !== null}
        onClose={() => setEdition(null)}
        titre="Date du document"
        description="Point de départ de la durée de conservation : l'échéance est recalculée."
        enCours={modifier.isPending}
        validerDesactive={!edition}
        onSubmit={(e) => {
          e.preventDefault();
          if (edition) modifier.mutate({ date_document: edition }, { onSuccess: () => setEdition(null) });
        }}
      >
        <Champ label="Date du document" htmlFor="conservation-date-document" requis>
          <Input id="conservation-date-document" type="date" value={edition ?? ''} onChange={(e) => setEdition(e.target.value)} autoFocus />
        </Champ>
      </FormDialog>
    </Card>
  );
}
