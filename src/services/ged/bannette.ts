import { api } from '../../config/apiClient';
import { toSnakeCase } from '../../utils/caseMapping';
import type { GedVersement } from './versements';

// À traiter (refonte GED, lot 3) : versements soumis pour l'archiviste, et
// versements renvoyés pour correction pour leur déposant.
export async function listVersementsATraiter(): Promise<GedVersement[]> {
  const data = await api.get<unknown[]>('/ged/versements/bannette/a-traiter');
  return toSnakeCase<GedVersement[]>(data);
}
