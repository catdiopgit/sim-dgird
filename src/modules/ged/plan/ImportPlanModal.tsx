import dayjs from 'dayjs';
import { LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ChampFichier } from '../../../components/form/champ';
import { FormDialog } from '../../../components/form/form-dialog';
import { Encart } from '../../../components/ui/encart';
import { useHistoriqueImportsPlan, useImporterPlan } from '../../../hooks/ged/useDossiers';
import { verifierImportPlan, type LignePlanImport, type ResultatImportPlan } from '../../../services/ged/dossiers';
import { lireClasseurPlan, NOM_FEUILLE_PLAN } from '../../../utils/ged/planExcel';

interface Props {
  open: boolean;
  organisationId: string;
  onClose: () => void;
}

// Refonte GED, lot 1 : import du plan et de ses règles depuis le classeur Excel
// (administrateur). Le fichier est lu dans le navigateur, contrôlé par le
// serveur, puis importé seulement s'il ne reste aucune anomalie.
export function ImportPlanModal({ open, organisationId, onClose }: Props) {
  const [fichier, setFichier] = useState<File | null>(null);
  const [lignes, setLignes] = useState<LignePlanImport[] | null>(null);
  const [controle, setControle] = useState<ResultatImportPlan | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [lecture, setLecture] = useState(false);
  const importer = useImporterPlan(organisationId);
  const { data: historique } = useHistoriqueImportsPlan(open);

  useEffect(() => {
    if (!open) {
      setFichier(null);
      setLignes(null);
      setControle(null);
      setErreur(null);
    }
  }, [open]);

  const choisir = async (f: File | null) => {
    setFichier(f);
    setLignes(null);
    setControle(null);
    setErreur(null);
    if (!f) return;
    setLecture(true);
    try {
      const lues = await lireClasseurPlan(f);
      setLignes(lues);
      setControle(await verifierImportPlan(lues));
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setLecture(false);
    }
  };

  const pret = Boolean(fichier && lignes && controle && controle.anomalies.length === 0);
  const r = controle?.resume;

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      largeur="lg"
      titre="Importer le plan de classement"
      description={`Classeur Excel au format du modèle (feuille « ${NOM_FEUILLE_PLAN} »). Le plan du SIM est aligné sur le fichier, rubrique par rubrique.`}
      libelleValider="Importer"
      validerDesactive={!pret}
      enCours={importer.isPending}
      onSubmit={(e) => {
        e.preventDefault();
        if (!fichier || !lignes) return;
        importer.mutate(
          { nomFichier: fichier.name, lignes },
          {
            onSuccess: (res) => {
              if (res.anomalies.length > 0) setControle(res);
              else onClose();
            },
          },
        );
      }}
    >
      <ChampFichier
        id="import-plan-fichier"
        fichier={fichier}
        onChange={(f) => void choisir(f)}
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      />

      {lecture && (
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" /> Lecture et contrôle du fichier…
        </p>
      )}
      {erreur && <Encart variante="critique">{erreur}</Encart>}

      {controle && r && controle.anomalies.length === 0 && (
        <Encart variante="succes" titre="Fichier conforme">
          {r.nbLignes} ligne(s) : {r.nbCrees} rubrique(s) créée(s), {r.nbModifies} mise(s) à jour, {r.nbSupprimes} supprimée(s).
          {r.nbSupprimes > 0 && " Les rubriques supprimées sont celles absentes du fichier ; aucune n'a encore servi."}
        </Encart>
      )}

      {controle && controle.anomalies.length > 0 && (
        <Encart variante="critique" titre={`${controle.anomalies.length} anomalie(s) : rien ne sera importé`}>
          <p className="mb-2">Corrigez le fichier, puis choisissez-le de nouveau.</p>
          <ul className="max-h-64 space-y-1 overflow-y-auto pr-1 text-[12px]">
            {controle.anomalies.map((a, i) => (
              <li key={i}>
                {a.ligne !== null && <span className="font-medium">Ligne {a.ligne} — </span>}
                {a.message}
              </li>
            ))}
          </ul>
        </Encart>
      )}

      {(historique?.length ?? 0) > 0 && (
        <div>
          <p className="mb-1 text-[12px] font-medium text-muted-foreground">Derniers imports</p>
          <ul className="space-y-0.5 text-[12px] text-muted-foreground">
            {historique!.slice(0, 5).map((h) => (
              <li key={h.id}>
                {dayjs(h.importeLe).format('DD/MM/YYYY HH:mm')} · {h.importePar ?? '—'} · {h.nomFichier} : {h.nbCrees} créée(s), {h.nbModifies} mise(s) à jour,{' '}
                {h.nbSupprimes} supprimée(s)
              </li>
            ))}
          </ul>
        </div>
      )}
    </FormDialog>
  );
}
