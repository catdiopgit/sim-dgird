import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { message } from '../../lib/notifications';
import {
  changerStatutConservation,
  creerCategorieConservation,
  declencherAlertesEcheancier,
  definirFinValidite,
  gelerDocument,
  getIndicateursEcheancier,
  lirePreavisAlerte,
  listCategoriesConservation,
  listEcheancier,
  listLiensDossierCategories,
  modifierCategorieConservation,
  modifierPreavisAlerte,
  parametrerDossier,
  supprimerCategorieConservation,
  type CategorieConservationPayload,
  type FiltresEcheancier,
  type ModifierCategoriePayload,
  type StatutConservation,
} from '../../services/ged/conservation';

const CLE_CATEGORIES = ['ged-categories-conservation'];
const CLE_LIENS = ['ged-liens-dossier-categories'];
const CLE_PREAVIS = ['ged-preavis-alerte-dua'];

export function useCategoriesConservation() {
  return useQuery({ queryKey: CLE_CATEGORIES, queryFn: listCategoriesConservation, staleTime: 60_000 });
}

export function useLiensDossierCategories() {
  return useQuery({ queryKey: CLE_LIENS, queryFn: listLiensDossierCategories, staleTime: 60_000 });
}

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

export function useCategorieConservationMutations() {
  const queryClient = useQueryClient();
  const invaliderEcheancier = useInvaliderEcheancier();
  const invalider = () => {
    void queryClient.invalidateQueries({ queryKey: CLE_CATEGORIES });
    invaliderEcheancier();
  };

  const create = useMutation({
    mutationFn: (payload: CategorieConservationPayload) => creerCategorieConservation(payload),
    onSuccess: () => {
      message.success('Catégorie ajoutée au tableau de gestion.');
      invalider();
    },
    onError: (error: Error) => message.error(error.message),
  });

  const update = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: ModifierCategoriePayload }) => modifierCategorieConservation(id, payload),
    onSuccess: () => {
      message.success('Catégorie mise à jour.');
      invalider();
    },
    onError: (error: Error) => message.error(error.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => supprimerCategorieConservation(id),
    onSuccess: () => {
      message.success('Catégorie supprimée.');
      invalider();
      void queryClient.invalidateQueries({ queryKey: CLE_LIENS });
    },
    onError: (error: Error) => message.error(error.message),
  });

  return { create, update, remove };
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

export function useParametrerDossier() {
  const queryClient = useQueryClient();
  const invaliderEcheancier = useInvaliderEcheancier();
  return useMutation({
    mutationFn: ({ dossierId, categorieIds, parDefautId }: { dossierId: string; categorieIds: string[]; parDefautId: string | null }) =>
      parametrerDossier(dossierId, categorieIds, parDefautId),
    onSuccess: (resultat) => {
      const n = resultat.documents_mis_a_jour;
      message.success(
        n > 0 ? `Rubrique paramétrée — ${n} document(s) existant(s) ont reçu la catégorie par défaut.` : 'Rubrique paramétrée.',
      );
      void queryClient.invalidateQueries({ queryKey: CLE_LIENS });
      invaliderEcheancier();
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

  const finValidite = useMutation({
    mutationFn: ({ id, date }: { id: string; date: string | null }) => definirFinValidite(id, date),
    onSuccess: (d) => {
      message.success('Date de fin de validité enregistrée.');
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

  return { geler, statut, finValidite, alertes };
}
