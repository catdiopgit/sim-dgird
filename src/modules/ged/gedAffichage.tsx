import { Badge } from '../../components/ui/badge';
import { etatVersement, type GedVersement } from '../../services/ged/versements';

// Refonte GED, lot 3 : trois états, plus « à corriger » (brouillon renvoyé).
export function StatutVersement({ versement }: { versement: Pick<GedVersement, 'brouillon' | 'etape_code' | 'renvoi_motif'> }) {
  switch (etatVersement(versement)) {
    case 'brouillon':
      return (
        <Badge variant="outline" shape="pill">
          Brouillon
        </Badge>
      );
    case 'renvoye':
      return (
        <Badge variant="warning" shape="pill" title="Renvoyé par l'archiviste pour correction">
          À corriger
        </Badge>
      );
    case 'soumis':
      return (
        <Badge variant="muted" shape="pill">
          Soumis
        </Badge>
      );
    case 'archive':
      return (
        <Badge variant="success" shape="pill">
          Archivé
        </Badge>
      );
  }
}
