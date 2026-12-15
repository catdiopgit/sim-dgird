import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { message } from '../../lib/notifications';
import { elementsDuVersement } from '../../services/ged/versementsAuto';
import {
  creerVersement,
  getVersement,
  listMesBrouillons,
  listVersements,
  modifierVersement,
  soumettreVersement,
  annulerVersement,
  archiverVersement,
  codeProposeVersement,
  historiqueVersement,
  renvoyerVersement,
  listDoublonsVersement,
  retirerDocumentVersement,
  type CreerVersementPayload,
  type ModifierVersementPayload,
  optionsCreationVersement,
} from '../../services/ged/versements';

export function useVersements(organisationId: string | undefined) {
  return useQuery({
    queryKey: ['ged-versements', organisationId],
    queryFn: () => listVersements(organisationId!),
    enabled: Boolean(organisationId),
  });
}

export function useMesBrouillons(organisationId: string | undefined) {
  return useQuery({
    queryKey: ['ged-brouillons', organisationId],
    queryFn: () => listMesBrouillons(organisationId!),
    enabled: Boolean(organisationId),
  });
}

export function useVersement(id: string | undefined) {
  return useQuery({
    queryKey: ['ged-versement', id],
    queryFn: () => getVersement(id!),
    enabled: Boolean(id),
  });
}

export function useCreerVersement(organisationId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreerVersementPayload) => creerVersement(payload),
    onSuccess: () => {
      message.success('Versement créé en brouillon.');
      void queryClient.invalidateQueries({ queryKey: ['ged-versements', organisationId] });
      void queryClient.invalidateQueries({ queryKey: ['ged-brouillons', organisationId] });
    },
    onError: (error: Error) => message.error(error.message),
  });
}

export function useModifierVersement(versementId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: ModifierVersementPayload) => modifierVersement(versementId!, payload),
    onSuccess: () => {
      message.success('Versement mis à jour.');
      void queryClient.invalidateQueries({ queryKey: ['ged-versement', versementId] });
      void queryClient.invalidateQueries({ queryKey: ['ged-versements'] });
    },
    onError: (error: Error) => message.error(error.message),
  });
}

export function useSoumettreVersement(versementId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => soumettreVersement(versementId!),
    onSuccess: () => {
      message.success('Versement soumis.');
      void queryClient.invalidateQueries({ queryKey: ['ged-versement', versementId] });
      void queryClient.invalidateQueries({ queryKey: ['ged-versements'] });
      void queryClient.invalidateQueries({ queryKey: ['ged-brouillons'] });
      void queryClient.invalidateQueries({ queryKey: ['ged-bannette'] });
      void queryClient.invalidateQueries({ queryKey: ['ged-versement-historique', versementId] });
    },
    onError: (error: Error) => message.error(error.message),
  });
}

// v8.6 : brouillons et doublons.
export function useRetirerDocumentVersement(versementId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (documentId: string) => retirerDocumentVersement(versementId!, documentId),
    onSuccess: () => {
      message.success('Document retiré du versement.');
      void queryClient.invalidateQueries({ queryKey: ['ged-documents-versement', versementId] });
      void queryClient.invalidateQueries({ queryKey: ['ged-doublons', versementId] });
    },
    onError: (error: Error) => message.error(error.message),
  });
}

export function useAnnulerVersement(versementId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => annulerVersement(versementId!),
    onSuccess: () => {
      message.success('Brouillon annulé.');
      void queryClient.invalidateQueries({ queryKey: ['ged-versements'] });
      void queryClient.invalidateQueries({ queryKey: ['ged-brouillons'] });
    },
    onError: (error: Error) => message.error(error.message),
  });
}

export function useDoublonsVersement(versementId: string | undefined, actif = true) {
  return useQuery({
    queryKey: ['ged-doublons', versementId],
    queryFn: () => listDoublonsVersement(versementId!),
    enabled: Boolean(versementId) && actif,
  });
}

// Refonte GED, lot 3 : traitement par l'archiviste.
function useApresTraitement(versementId: string | undefined) {
  const queryClient = useQueryClient();
  return () => {
    for (const cle of ['ged-versements', 'ged-brouillons', 'ged-bannette', 'ged-echeancier', 'ged-echeancier-indicateurs', 'ged-dossiers']) {
      void queryClient.invalidateQueries({ queryKey: [cle] });
    }
    void queryClient.invalidateQueries({ queryKey: ['ged-versement', versementId] });
    void queryClient.invalidateQueries({ queryKey: ['ged-documents-versement', versementId] });
    void queryClient.invalidateQueries({ queryKey: ['ged-versement-historique', versementId] });
  };
}

export function useArchiverVersement(versementId: string | undefined) {
  const apres = useApresTraitement(versementId);
  return useMutation({
    mutationFn: (payload: { rubriqueId: string; codeArchivage: string }) => archiverVersement(versementId!, payload),
    onSuccess: (v) => {
      message.success(`Versement archivé sous le code ${v.code_archivage}.`);
      apres();
    },
    onError: (error: Error) => message.error(error.message),
  });
}

export function useRenvoyerVersement(versementId: string | undefined) {
  const apres = useApresTraitement(versementId);
  return useMutation({
    mutationFn: (motif: string) => renvoyerVersement(versementId!, motif),
    onSuccess: () => {
      message.success('Versement renvoyé au déposant pour correction.');
      apres();
    },
    onError: (error: Error) => message.error(error.message),
  });
}

export function useCodeProposeVersement(versementId: string | undefined, rubriqueId: string | null, actif: boolean) {
  return useQuery({
    queryKey: ['ged-versement-code-propose', versementId, rubriqueId],
    queryFn: () => codeProposeVersement(versementId!, rubriqueId),
    enabled: Boolean(versementId) && Boolean(rubriqueId) && actif,
    staleTime: 0,
  });
}

export function useHistoriqueVersement(versementId: string | undefined) {
  return useQuery({
    queryKey: ['ged-versement-historique', versementId],
    queryFn: () => historiqueVersement(versementId!),
    enabled: Boolean(versementId),
  });
}

export function useOptionsCreationVersement(actif: boolean) {
  return useQuery({
    queryKey: ['ged-versements-options'],
    queryFn: optionsCreationVersement,
    enabled: actif,
    staleTime: 60_000,
  });
}

export function useElementsVersement(versementId: string | undefined, actif: boolean) {
  return useQuery({
    queryKey: ['ged-versement-elements', versementId],
    queryFn: () => elementsDuVersement(versementId as string),
    enabled: Boolean(versementId) && actif,
  });
}
