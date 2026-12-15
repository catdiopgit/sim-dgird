import { useMutation, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { ChevronRight, Copy, Eye, FileText, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Confirmation } from '../../../components/form/confirm-dialog';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { useRetirerDocumentVersement } from '../../../hooks/ged/useVersements';
import { message } from '../../../lib/notifications';
import { modifierDocument, type Document } from '../../../services/ged/documents';
import type { DoublonDocument } from '../../../services/ged/versements';
import { DocumentPreviewModal } from '../DocumentPreviewModal';

interface Props {
  versementId: string;
  documents: Document[];
  // Titre et date modifiables sur place (déposant en brouillon, archiviste
  // avant l'archivage).
  editable: boolean;
  // Retrait d'un document (brouillon seulement).
  retirable: boolean;
  doublons?: Record<string, DoublonDocument[]>;
  libelleRubrique?: (dossierId: string | null) => string | null;
}

// Refonte GED, lot 3 : documents du versement, avec aperçu, titre et date
// modifiables directement dans la liste.
export function DocumentsVersementListe({ versementId, documents, editable, retirable, doublons, libelleRubrique }: Props) {
  const queryClient = useQueryClient();
  const retirer = useRetirerDocumentVersement(versementId);
  const [apercu, setApercu] = useState<Document | null>(null);
  const aujourdhui = dayjs().format('YYYY-MM-DD');

  const modifier = useMutation({
    mutationFn: ({ id, ...p }: { id: string; titre?: string; date_document?: string }) => modifierDocument(id, p),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['ged-documents-versement', versementId] });
      void queryClient.invalidateQueries({ queryKey: ['ged-versement', versementId] });
    },
    onError: (error: Error) => {
      message.error(error.message);
      void queryClient.invalidateQueries({ queryKey: ['ged-documents-versement', versementId] });
    },
  });

  return (
    <>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {documents.map((d) => {
          const autres = doublons?.[d.id] ?? [];
          const rubrique = libelleRubrique?.(d.dossier_id) ?? null;
          return (
            <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                <FileText className="size-4" />
              </span>
              <div className="min-w-[180px] flex-1">
                {editable ? (
                  <Input
                    key={`${d.id}-${d.titre}`}
                    aria-label="Titre du document"
                    defaultValue={d.titre}
                    className="h-8 text-[13px]"
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      if (!v) {
                        e.target.value = d.titre;
                        message.error('Le titre ne peut pas être vide.');
                      } else if (v !== d.titre) modifier.mutate({ id: d.id, titre: v });
                    }}
                  />
                ) : (
                  <span className="block truncate text-[13px] font-medium">{d.titre}</span>
                )}
                {rubrique && <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">{rubrique}</span>}
              </div>
              <div className="w-[150px] shrink-0">
                {editable ? (
                  <Input
                    key={`${d.id}-${d.date_document}`}
                    type="date"
                    aria-label="Date du document"
                    title="Date du document : point de départ de sa conservation"
                    max={aujourdhui}
                    defaultValue={d.date_document}
                    className="h-8 text-[13px]"
                    onBlur={(e) => {
                      const v = e.target.value;
                      if (!v) {
                        e.target.value = d.date_document;
                        message.error('La date du document est obligatoire.');
                      } else if (v !== d.date_document) modifier.mutate({ id: d.id, date_document: v });
                    }}
                  />
                ) : (
                  <span className="text-[13px] tabular-nums text-muted-foreground">{dayjs(d.date_document).format('DD/MM/YYYY')}</span>
                )}
              </div>
              {autres.length > 0 && (
                <Badge
                  variant="warning"
                  shape="pill"
                  className="shrink-0"
                  title={`Même fichier que : ${autres
                    .map((a) => (a.titre ? `« ${a.titre} »${a.archive ? ' (archivé)' : ''}` : 'un document non visible'))
                    .join(', ')}`}
                >
                  <Copy className="mr-1 size-3" aria-hidden />
                  Doublon possible
                </Badge>
              )}
              <div className="flex shrink-0 items-center">
                <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label={`Aperçu de « ${d.titre} »`} title="Aperçu" onClick={() => setApercu(d)}>
                  <Eye />
                </Button>
                <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" asChild>
                  <Link to={`/ged/documents/${d.id}`} aria-label={`Ouvrir « ${d.titre} »`} title="Ouvrir la fiche">
                    <ChevronRight />
                  </Link>
                </Button>
                {retirable && (
                  <Confirmation
                    titre="Retirer ce document du versement ?"
                    libelleConfirmer="Retirer"
                    destructif
                    enCours={retirer.isPending}
                    onConfirmer={(fermer) => retirer.mutate(d.id, { onSuccess: fermer })}
                    declencheur={(ouvrir) => (
                      <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" onClick={ouvrir} aria-label={`Retirer « ${d.titre} »`} title="Retirer du versement">
                        <Trash2 />
                      </Button>
                    )}
                  >
                    <p>« {d.titre} » et son fichier seront supprimés de ce brouillon.</p>
                  </Confirmation>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <DocumentPreviewModal document={apercu} onClose={() => setApercu(null)} />
    </>
  );
}
