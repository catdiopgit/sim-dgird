import { CalendarClock, FolderTree } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/button';
import { PageHeader } from '../../components/ui/page-header';
import { Skeleton } from '../../components/ui/skeleton';
import { useDossiers } from '../../hooks/ged/useDossiers';
import { useProfile } from '../../hooks/useProfile';
import type { Document } from '../../services/ged/documents';
import { ArchivesContent } from './ArchivesContent';
import { ArchivesToolbar, type TriArchives, type VueArchives } from './ArchivesToolbar';
import { ArchivesTreePanel } from './ArchivesTreePanel';
import { DocumentPreviewModal } from './DocumentPreviewModal';

// Explorateur documentaire "Archives" : plan de classement à gauche (séries
// et rubriques, navigation seule), contenu de la rubrique sélectionnée à droite
// (sous-rubriques puis documents), recherche globale, prévisualisation et
// téléchargement tracés. Refonte GED, lot 4 : les versements ne sont plus des
// dossiers du plan ; le versement d'origine s'affiche sur chaque document et
// sert de filtre.
export function ArchivesPage() {
  const { profile, can } = useProfile();
  const navigate = useNavigate();
  const organisationId = profile?.organisation_id;

  const { data: dossiers } = useDossiers(organisationId);

  const [dossierSelectionneId, setDossierSelectionneId] = useState<string | null>(null);
  const [saisie, setSaisie] = useState('');
  const [texteRecherche, setTexteRecherche] = useState('');
  const [versementId, setVersementId] = useState<string | null>(null);
  const [vue, setVue] = useState<VueArchives>('grille');
  const [tri, setTri] = useState<TriArchives>('nom');
  const [documentAffiche, setDocumentAffiche] = useState<Document | null>(null);
  const [arbreMobileOuvert, setArbreMobileOuvert] = useState(false);

  // La recherche interroge le serveur (fn_rechercher_documents) : on attend
  // une courte pause de frappe plutôt qu'un appel par caractère.
  useEffect(() => {
    const t = setTimeout(() => setTexteRecherche(saisie), 300);
    return () => clearTimeout(t);
  }, [saisie]);

  if (!organisationId) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const naviguer = (id: string | null) => {
    setDossierSelectionneId(id);
    setSaisie('');
    setTexteRecherche('');
    setArbreMobileOuvert(false);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        retour={{ vers: '/ged', libelle: 'Gestion documentaire' }}
        titre="Archives"
        description="Documents archivés, rangés selon le plan de classement"
        actions={
          <>
            <Button variant="outline" className="lg:hidden" onClick={() => setArbreMobileOuvert((o) => !o)} aria-expanded={arbreMobileOuvert}>
              <FolderTree className="text-muted-foreground" />
              Dossiers
            </Button>
            {can('ged', 'archiver') && (
              <Button variant="outline" onClick={() => navigate('/ged/echeancier')}>
                <CalendarClock className="text-muted-foreground" />
                Échéancier
              </Button>
            )}
            {/* Archivage annuel : livré en v8.7. */}
          </>
        }
      />

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[280px_1fr]">
        <aside
          className={`${arbreMobileOuvert ? 'block' : 'hidden'} rounded-xl border border-border bg-card p-2 lg:sticky lg:top-24 lg:block lg:max-h-[calc(100svh-8rem)] lg:overflow-y-auto`}
        >
          <ArchivesTreePanel
            organisationId={organisationId}
            dossierSelectionneId={dossierSelectionneId}
            versementId={versementId}
            onSelectionner={naviguer}
          />
        </aside>

        <div className="min-w-0 space-y-4">
          <ArchivesToolbar
            organisationId={organisationId}
            dossiers={dossiers ?? []}
            versementId={versementId}
            onChangeVersement={setVersementId}
            dossierSelectionneId={dossierSelectionneId}
            onNaviguer={naviguer}
            texteRecherche={saisie}
            onChangeRecherche={setSaisie}
            vue={vue}
            onChangeVue={setVue}
            tri={tri}
            onChangeTri={setTri}
          />

          <ArchivesContent
            organisationId={organisationId}
            dossierSelectionneId={dossierSelectionneId}
            versementId={versementId}
            onNaviguerDossier={(id) => setDossierSelectionneId(id)}
            texteRecherche={texteRecherche}
            vue={vue}
            tri={tri}
            onOuvrirDocument={setDocumentAffiche}
          />
        </div>
      </div>

      <DocumentPreviewModal document={documentAffiche} onClose={() => setDocumentAffiche(null)} />
    </div>
  );
}
