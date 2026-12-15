import { BellRing } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { useModifierPreavisAlerte, usePreavisAlerte } from '../../../hooks/ged/useConservation';

// Préavis des alertes d'échéance envoyées à l'archiviste (refonte GED, lot 4 :
// déplacé de l'ancien tableau de gestion vers l'échéancier).
export function PreavisAlerte({ peutModifier }: { peutModifier: boolean }) {
  const { data: mois } = usePreavisAlerte();
  const modifier = useModifierPreavisAlerte();
  const [saisie, setSaisie] = useState('');
  useEffect(() => {
    if (mois !== undefined) setSaisie(String(mois));
  }, [mois]);
  const valeur = Number(saisie);
  const valide = Number.isInteger(valeur) && valeur >= 1 && valeur <= 60;

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border p-4">
      <BellRing className="mb-2.5 size-4 text-muted-foreground" aria-hidden />
      <div className="min-w-[220px] flex-1">
        <label htmlFor="preavis-alerte" className="mb-1.5 block text-[13px] font-medium">
          Préavis des alertes à l'archiviste
        </label>
        <p className="text-[12px] text-muted-foreground">
          L'archiviste est prévenu (SIM et e-mail) quand un document entre dans ce délai avant son échéance, puis quand son
          échéance est atteinte.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Input
          id="preavis-alerte"
          type="number"
          min={1}
          max={60}
          className="w-20"
          value={saisie}
          disabled={!peutModifier}
          onChange={(e) => setSaisie(e.target.value)}
        />
        <span className="text-[13px] text-muted-foreground">mois</span>
        {peutModifier && (
          <Button variant="outline" disabled={!valide || valeur === mois || modifier.isPending} onClick={() => modifier.mutate(valeur)}>
            Enregistrer
          </Button>
        )}
      </div>
    </div>
  );
}
