import { useEffect, useState } from 'react';
import { Champ } from '../../../components/form/champ';
import { FormDialog } from '../../../components/form/form-dialog';
import { Encart } from '../../../components/ui/encart';
import { Input, Textarea } from '../../../components/ui/input';
import { useActionsEcheancier } from '../../../hooks/ged/useConservation';
import type { LigneEcheancier, StatutConservation } from '../../../services/ged/conservation';
import { LIBELLES_POINT_DEPART } from '../../../services/ged/dossiers';
import { DESCRIPTIONS_SORT, LIBELLES_DATE_DEPART } from './format';

export type ActionConservation =
  | { type: 'statut'; statut: Exclude<StatutConservation, 'actif'> }
  | { type: 'reactiver' }
  | { type: 'geler' }
  | { type: 'degeler' }
  | { type: 'date-depart' };

const TITRES: Record<string, string> = {
  verse: 'Marquer comme versé',
  trie: 'Marquer comme trié',
  detruit: 'Marquer comme détruit',
  reactiver: 'Remettre le document en conservation active',
  geler: 'Geler le document',
  degeler: 'Lever le gel',
  'date-depart': 'Date de départ de la conservation',
};

interface Props {
  document: LigneEcheancier | null;
  action: ActionConservation | null;
  onClose: () => void;
}

// Enregistre une décision de l'archiviste sur un document de l'échéancier.
// Aucun circuit de visa : le SIM trace la décision prise (bordereau visé hors SIM).
export function ActionConservationDialog({ document, action, onClose }: Props) {
  const { geler, statut, dateDepart } = useActionsEcheancier();
  const [texte, setTexte] = useState('');
  const [date, setDate] = useState('');

  useEffect(() => {
    if (!action) return;
    setTexte('');
    setDate((action.type === 'date-depart' ? document?.date_depart_saisie : null) ?? '');
  }, [action, document]);

  if (!document || !action) return null;
  const cle = action.type === 'statut' ? action.statut : action.type;
  const enCours = geler.isPending || statut.isPending || dateDepart.isPending;
  const motifRequis = action.type === 'geler';

  const valider = () => {
    const opts = { onSuccess: onClose };
    switch (action.type) {
      case 'statut':
        statut.mutate({ id: document.id, statut: action.statut, commentaire: texte || null }, opts);
        break;
      case 'reactiver':
        statut.mutate({ id: document.id, statut: 'actif' }, opts);
        break;
      case 'geler':
        geler.mutate({ id: document.id, gel: true, motif: texte }, opts);
        break;
      case 'degeler':
        geler.mutate({ id: document.id, gel: false }, opts);
        break;
      case 'date-depart':
        dateDepart.mutate({ id: document.id, date: date || null }, opts);
        break;
    }
  };

  return (
    <FormDialog
      open
      onClose={onClose}
      titre={TITRES[cle]}
      description={document.titre}
      enCours={enCours}
      validerDesactive={(motifRequis && !texte.trim()) ||
        (action.type === 'date-depart' && !date && !document.date_depart_saisie)}
      variante={cle === 'detruit' ? 'destructive' : 'default'}
      libelleValider={cle === 'detruit' ? 'Confirmer la destruction' : 'Enregistrer'}
      onSubmit={(e) => {
        e.preventDefault();
        valider();
      }}
    >
      {action.type === 'statut' && document.sort_final && (
        <Encart variante={action.statut === 'detruit' ? 'attention' : 'info'}>
          Sort final prévu : <strong>{DESCRIPTIONS_SORT[document.sort_final]}</strong>.
          {document.regle_source_code && <> Règle de la rubrique {document.regle_source_code}.</>}
          {action.statut === 'detruit' && <> La destruction ne doit être enregistrée qu'une fois le bordereau d'élimination visé.</>}
        </Encart>
      )}
      {action.type === 'statut' && (
        <Champ label="Commentaire" htmlFor="conservation-commentaire" aide="Référence du bordereau, lieu de versement, précisions sur le tri…">
          <Textarea id="conservation-commentaire" rows={3} value={texte} onChange={(e) => setTexte(e.target.value)} autoFocus />
        </Champ>
      )}
      {action.type === 'geler' && (
        <>
          <Encart>Un document gelé n'est plus signalé dans les alertes et ne peut pas être marqué détruit.</Encart>
          <Champ label="Motif" htmlFor="conservation-motif" requis aide="Contrôle, audit ou contentieux en cours…">
            <Input id="conservation-motif" value={texte} onChange={(e) => setTexte(e.target.value)} autoFocus />
          </Champ>
        </>
      )}
      {action.type === 'degeler' && document.motif_gel && (
        <p className="text-[13px] text-muted-foreground">Motif du gel : {document.motif_gel}</p>
      )}
      {action.type === 'reactiver' && (
        <p className="text-[13px]">Le document redevient actif : il réapparaîtra dans l'échéancier selon sa date d'échéance.</p>
      )}
      {action.type === 'date-depart' && document.point_depart && (
        <Champ
          label={LIBELLES_DATE_DEPART[document.point_depart] ?? 'Date de départ'}
          htmlFor="conservation-date-depart"
          aide={`Point de départ de la règle${document.regle_source_code ? ` ${document.regle_source_code}` : ''} : ${LIBELLES_POINT_DEPART[document.point_depart].toLowerCase()}. La fin de l'âge courant et l'échéance du sort final en découlent.`}
        >
          <Input id="conservation-date-depart" type="date" value={date} onChange={(e) => setDate(e.target.value)} autoFocus />
        </Champ>
      )}
    </FormDialog>
  );
}
