import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { message } from '../../lib/notifications';
import {
  changerStatutConservation,
  declencherAlertesEcheancier,
  definirDateDepart,
  gelerDocument,
  getIndicateursEcheancier,
  lirePreavisAlerte,
  listEcheancier,
  modifierPreavisAlerte,
  type FiltresEcheancier,
  type StatutConservation,
} from '../../services/ged/conservation';

const CLE_PREAVIS = ['ged-preavis-alerte-dua'];

export function usePreavisAlerte() {
  return useQuery({ queryKey: CLE_PREAVIS, queryFn: lirePreavisAlerte });
}

function useInvaliderEcheancier() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['ged-echeancier'] });
    void queryClient.invalidateQueries({ queryKey: ['ged-echeancier-indicateurs'] });
  };
}

export function useModifierPreavisAlerte() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (mois: number) => modifierPreavisAlerte(mois),
    onSuccess: () => {
      message.success("Préavis d'alerte enregistré.");
      void queryClient.invalidateQueries({ queryKey: CLE_PREAVIS });
      void queryClient.invalidateQueries({ queryKey: ['ged-echeancier-indicateurs'] });
    },
    onError: (error: Error) => message.error(error.message),
  });
}

export function useIndicateursEcheancier(actif = true) {
  return useQuery({ queryKey: ['ged-echeancier-indicateurs'], queryFn: getIndicateursEcheancier, enabled: actif });
}

export function useEcheancier(filtres: FiltresEcheancier, actif = true) {
  return useQuery({
    queryKey: ['ged-echeancier', filtres],
    queryFn: () => listEcheancier(filtres),
    enabled: actif,
    placeholderData: keepPreviousData,
  });
}

export function useActionsEcheancier() {
  const invalider = useInvaliderEcheancier();
  const queryClient = useQueryClient();
  const apresDocument = (id: string) => {
    invalider();
    void queryClient.invalidateQueries({ queryKey: ['ged-document', id] });
  };

  const geler = useMutation({
    mutationFn: ({ id, gel, motif }: { id: string; gel: boolean; motif?: string | null }) => gelerDocument(id, gel, motif),
    onSuccess: (d, v) => {
      message.success(v.gel ? 'Document gelé : aucune destruction possible.' : 'Gel levé.');
      apresDocument(d.id);
    },
    onError: (error: Error) => message.error(error.message),
  });

  const statut = useMutation({
    mutationFn: ({ id, statut, commentaire }: { id: string; statut: StatutConservation; commentaire?: string | null }) =>
      changerStatutConservation(id, statut, commentaire),
    onSuccess: (d) => {
      message.success('Statut de conservation enregistré.');
      apresDocument(d.id);
    },
    onError: (error: Error) => message.error(error.message),
  });

  const dateDepart = useMutation({
    mutationFn: ({ id, date }: { id: string; date: string | null }) => definirDateDepart(id, date),
    onSuccess: (d) => {
      message.success('Date de départ enregistrée : échéances recalculées.');
      apresDocument(d.id);
    },
    onError: (error: Error) => message.error(error.message),
  });

  const alertes = useMutation({
    mutationFn: declencherAlertesEcheancier,
    onSuccess: (r) => {
      const nouveaux = r.nouveauxEchus + r.nouveauxPreavis;
      if (nouveaux === 0) message.info('Aucun nouveau document à signaler : pas d’alerte envoyée.');
      else message.success(`${nouveaux} nouveau(x) document(s) signalé(s) à ${r.destinataires} archiviste(s).`);
      invalider();
    },
    onError: (error: Error) => message.error(error.message),
  });

  return { geler, statut, dateDepart, alertes };
}
