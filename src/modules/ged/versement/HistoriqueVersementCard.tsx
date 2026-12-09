import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Skeleton } from '../../../components/ui/skeleton';
import { useHistoriqueVersement } from '../../../hooks/ged/useVersements';
import { etatVersement, type GedVersement } from '../../../services/ged/versements';
import { fr } from '../../../utils/dateFr';

const ETAPES = [
  { cle: 'brouillon', libelle: 'Brouillon' },
  { cle: 'soumis', libelle: 'Soumis' },
  { cle: 'archive', libelle: 'Archivé' },
] as const;

// Refonte GED, lot 3 : où en est le versement (trois états) et historique de
// chaque passage d'état, avec son auteur, sa date et le motif d'un renvoi.
export function HistoriqueVersementCard({ versement }: { versement: GedVersement }) {
  const { data: historique, isLoading } = useHistoriqueVersement(versement.id);
  const etat = etatVersement(versement);
  const rang = etat === 'archive' ? 2 : etat === 'soumis' ? 1 : 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Circuit</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="flex items-center gap-2 text-[12px]">
          {ETAPES.map((e, i) => (
            <li key={e.cle} className="flex items-center gap-2">
              <span
                className={`rounded-full px-2.5 py-1 font-medium ${
                  i === rang ? 'bg-primary text-primary-foreground' : i < rang ? 'bg-muted text-foreground' : 'bg-muted/50 text-muted-foreground'
                }`}
              >
                {e.cle === 'brouillon' && etat === 'renvoye' ? 'À corriger' : e.libelle}
              </span>
              {i < ETAPES.length - 1 && <span className="text-muted-foreground">→</span>}
            </li>
          ))}
        </ol>

        {isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : (historique ?? []).length === 0 ? (
          <p className="text-[13px] text-muted-foreground">Pas encore soumis.</p>
        ) : (
          <ol className="space-y-3 border-l border-border pl-4">
            {[...(historique ?? [])].reverse().map((h, i) => (
              <li key={`${h.date}-${i}`} className="text-[13px]">
                <span className="font-medium">{h.libelle}</span>
                <span className="block text-[12px] text-muted-foreground">
                  {fr(h.date).format('D MMM YYYY à HH:mm')}
                  {h.auteur ? ` · ${h.auteur}` : ''}
                </span>
                {h.commentaire && (
                  <span className={`mt-1 block whitespace-pre-line ${h.action === 'renvoi' ? 'rounded bg-muted/70 px-2 py-1' : 'font-mono text-[12px]'}`}>
                    {h.commentaire}
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
