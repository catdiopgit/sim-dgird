import { Badge } from '../../../components/ui/badge';
import { DESCRIPTIONS_SORT_PLAN, LIBELLES_SORT_PLAN, type SortFinalPlan } from '../../../services/ged/dossiers';

const VARIANTES: Record<SortFinalPlan, 'success' | 'warning' | 'critical'> = { C: 'success', T: 'warning', D: 'critical' };

export function BadgeSortPlan({ sort, court }: { sort: SortFinalPlan; court?: boolean }) {
  return (
    <Badge variant={VARIANTES[sort]} shape="pill" title={`${LIBELLES_SORT_PLAN[sort]} : ${DESCRIPTIONS_SORT_PLAN[sort]}`}>
      {court ? sort : `${sort} — ${LIBELLES_SORT_PLAN[sort]}`}
    </Badge>
  );
}
