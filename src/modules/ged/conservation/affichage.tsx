import { Snowflake } from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import type { SortFinal, StatutConservation } from '../../../services/ged/conservation';
import { dateCourte, DESCRIPTIONS_SORT, joursAvant, LIBELLES_SORT, LIBELLES_STATUT } from './format';

const VARIANTES_SORT = { V: 'success', T: 'warning', D: 'critical' } as const;

export function BadgeSort({ sort, court }: { sort: SortFinal | null | undefined; court?: boolean }) {
  if (!sort) return <span className="text-muted-foreground">—</span>;
  return (
    <Badge variant={VARIANTES_SORT[sort]} shape="pill" title={DESCRIPTIONS_SORT[sort]}>
      {court ? sort : `${sort} — ${LIBELLES_SORT[sort]}`}
    </Badge>
  );
}

export function BadgeStatutConservation({ statut, gel }: { statut: StatutConservation; gel?: boolean }) {
  if (statut === 'actif' && gel) {
    return (
      <Badge variant="primary" shape="pill">
        <Snowflake />
        Gelé
      </Badge>
    );
  }
  return (
    <Badge variant={statut === 'actif' ? 'outline' : 'muted'} shape="pill">
      {LIBELLES_STATUT[statut]}
    </Badge>
  );
}

// Échéance avec son ton : échue (critique), dans les 90 jours (attention), sinon neutre.
export function Echeance({ date, actif = true }: { date: string | null | undefined; actif?: boolean }) {
  const jours = joursAvant(date);
  if (jours === null) return <span className="text-muted-foreground">—</span>;
  const ton = !actif ? 'text-muted-foreground' : jours <= 0 ? 'text-crit-text font-medium' : jours <= 90 ? 'text-warn-text font-medium' : '';
  const detail = !actif ? null : jours < 0 ? `échue depuis ${-jours} j` : jours === 0 ? "échue aujourd'hui" : jours <= 90 ? `dans ${jours} j` : null;
  return (
    <span className={`whitespace-nowrap tabular-nums ${ton}`}>
      {dateCourte(date)}
      {detail && <span className="block text-[11px] font-normal">{detail}</span>}
    </span>
  );
}
