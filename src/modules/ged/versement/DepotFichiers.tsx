import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { Loader2, Upload } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { message } from '../../../lib/notifications';
import { ajouterDocumentAvecFichier } from '../../../services/ged/documents';

interface Props {
  versementId: string;
}

// Refonte GED, lot 3 : dépôt de plusieurs fichiers à la fois (glisser-déposer
// ou sélection). Chaque fichier devient un document : titre = nom du fichier,
// date du document = date de dernière modification du fichier (au plus
// aujourd'hui). Les deux se corrigent ensuite dans la liste.
export function DepotFichiers({ versementId }: Props) {
  const queryClient = useQueryClient();
  const champ = useRef<HTMLInputElement>(null);
  const [survol, setSurvol] = useState(false);
  const [progression, setProgression] = useState<{ fait: number; total: number } | null>(null);

  const deposer = async (fichiers: File[]) => {
    if (fichiers.length === 0 || progression) return;
    const aujourdhui = dayjs().format('YYYY-MM-DD');
    const echecs: string[] = [];
    let doublons = 0;
    setProgression({ fait: 0, total: fichiers.length });
    for (const [i, f] of fichiers.entries()) {
      const date = f.lastModified ? dayjs(f.lastModified).format('YYYY-MM-DD') : aujourdhui;
      try {
        const doc = await ajouterDocumentAvecFichier(
          {
            p_versement_id: versementId,
            p_titre: f.name.replace(/\.[^.]+$/, '') || f.name,
            p_date_document: date > aujourdhui ? aujourdhui : date,
          },
          f,
        );
        if (((doc as { doublons?: unknown[] }).doublons ?? []).length > 0) doublons++;
      } catch (e) {
        echecs.push(`${f.name} : ${(e as Error).message}`);
      }
      setProgression({ fait: i + 1, total: fichiers.length });
    }
    setProgression(null);
    void queryClient.invalidateQueries({ queryKey: ['ged-documents-versement', versementId] });
    void queryClient.invalidateQueries({ queryKey: ['ged-doublons', versementId] });
    void queryClient.invalidateQueries({ queryKey: ['ged-versement', versementId] });
    const ok = fichiers.length - echecs.length;
    if (ok > 0) message.success(`${ok} document${ok > 1 ? 's' : ''} ajouté${ok > 1 ? 's' : ''} : vérifiez les titres et les dates.`);
    if (doublons > 0) message.warning(`${doublons} fichier${doublons > 1 ? 's existent' : ' existe'} déjà dans la GED (doublon possible).`);
    if (echecs.length > 0) message.error(`Non ajouté${echecs.length > 1 ? 's' : ''} : ${echecs.slice(0, 3).join(' ; ')}`);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setSurvol(false);
    void deposer(Array.from(e.dataTransfer.files));
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setSurvol(true);
      }}
      onDragLeave={() => setSurvol(false)}
      onDrop={onDrop}
      className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-6 text-center text-[13px] transition-colors ${
        survol ? 'border-primary bg-primary/5' : 'border-border'
      }`}
    >
      {progression ? (
        <>
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
          <span>
            Envoi des fichiers… {progression.fait} / {progression.total}
          </span>
        </>
      ) : (
        <>
          <Upload className="size-5 text-muted-foreground" />
          <span>
            Glissez ici les fichiers du versement, ou{' '}
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => champ.current?.click()}>
              choisissez-les
            </button>
            .
          </span>
          <span className="text-[12px] text-muted-foreground">Plusieurs fichiers à la fois ; chacun devient un document.</span>
        </>
      )}
      <input
        ref={champ}
        type="file"
        multiple
        className="hidden"
        aria-label="Fichiers à ajouter au versement"
        onChange={(e) => {
          const fichiers = Array.from(e.target.files ?? []);
          e.target.value = '';
          void deposer(fichiers);
        }}
      />
    </div>
  );
}
