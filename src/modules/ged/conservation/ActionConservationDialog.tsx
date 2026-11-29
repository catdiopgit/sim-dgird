import { useEffect, useState } from 'react';
import { Champ } from '../../../components/form/champ';
import { FormDialog } from '../../../components/form/form-dialog';
import { Encart } from '../../../components/ui/encart';
import { Input, Textarea } from '../../../components/ui/input';
import { useActionsEcheancier } from '../../../hooks/ged/useConservation';
import type { LigneEcheancier, StatutConservation } from '../../../services/ged/conservation';
import { DESCRIPTIONS_SORT } from './format';

export type ActionConservation =
  | { type: 'statut'; statut: Exclude<StatutConservation, 'actif'> }
  | { type: 'reactiver' }
  | { type: 'geler' }
  | { type: 'degeler' }
  | { type: 'fin-validite' };

const TITRES: Record<string, string> = {
  verse: 'Marquer comme versé',
  trie: 'Marquer comme trié',
  detruit: 'Marquer comme détruit',
  reactiver: 'Remettre le document en conservation active',
  geler: 'Geler le document',
  degeler: 'Lever le gel',
  'fin-validite': 'Date de fin de validité',
};

interface Props {
  document: LigneEcheancier | null;
  action: ActionConservation | null;
  onClose: () => void;
}

// Enregistre une décision de l'archiviste sur un document de l'échéancier.
// Aucun circuit de visa : le SIM trace la décision prise (bordereau visé hors SIM).
export function ActionConservationDialog({ document, action, onClose }: Props) {
  const { geler, statut, finValidite } = useActionsEcheancier();
  const [texte, setTexte] = useState('');
  const [date, setDate] = useState('');

  useEffect(() => {
    if (!action) return;
    setTexte('');
    setDate(document?.date_fin_validite ?? '');
  }, [action, document]);

  if (!document || !action) return null;
  const cle = action.type === 'statut' ? action.statut : action.type;
  const enCours = geler.isPending || statut.isPending || finValidite.isPending;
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
      case 'fin-validite':
        finValidite.mutate({ id: document.id, date: date || null }, opts);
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
      validerDesactive={(motifRequis && !texte.trim()) || (action.type === 'fin-validite' && !date && !document.date_fin_validite)}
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
          {document.categorie_observations && <> Observation : {document.categorie_observations}</>}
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
      {action.type === 'fin-validite' && (
        <Champ
          label="Fin de validité"
          htmlFor="conservation-fin-validite"
          aide="Date à laquelle le document cesse d'être valide (abrogation, remplacement, mise hors service…). Elle devient son échéance."
        >
          <Input id="conservation-fin-validite" type="date" value={date} onChange={(e) => setDate(e.target.value)} autoFocus />
        </Champ>
      )}
    </FormDialog>
  );
}
