import { CornerUpLeft, FileSearch, FileText, Printer, ScanLine, Send, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Confirmation } from '../../components/form/confirm-dialog';
import { Badge } from '../../components/ui/badge';
import { Encart } from '../../components/ui/encart';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { NativeSelect } from '../../components/ui/native-select';
import { EtatVide, PageHeader } from '../../components/ui/page-header';
import { Skeleton } from '../../components/ui/skeleton';
import { useEntites, useUtilisateursOptions } from '../../hooks/administration/useEntites';
import { useDocumentsVersement } from '../../hooks/ged/useDocuments';
import { useDossiers, useOptionsDossiersGed } from '../../hooks/ged/useDossiers';
import {
  useAnnulerVersement,
  useDoublonsVersement,
  useModifierVersement,
  useSoumettreVersement,
  useVersement,
  useElementsVersement,
} from '../../hooks/ged/useVersements';
import { libelleDossier } from '../../services/ged/dossiers';
import { etatVersement } from '../../services/ged/versements';
import { useProfile } from '../../hooks/useProfile';
import { fr } from '../../utils/dateFr';
import { BordereauVersementModal } from './BordereauVersementModal';
import { DocumentAjouterModal } from './DocumentAjouterModal';
import { StatutVersement } from './gedAffichage';
import { DepotFichiers } from './versement/DepotFichiers';
import { DocumentsVersementListe } from './versement/DocumentsVersementListe';
import { HistoriqueVersementCard } from './versement/HistoriqueVersementCard';
import { TraitementVersementPanel } from './versement/TraitementVersementPanel';

// Refonte GED, lot 3 : circuit court. Le déposant prépare son versement sur un
// seul écran (rubrique proposée, dépôt de plusieurs fichiers, titres et dates
// corrigés dans la liste) puis le soumet ; l'archiviste le traite sur le même
// écran : archiver ou renvoyer pour correction.

export function VersementDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { profile, canEtendu } = useProfile();
  const organisationId = profile?.organisation_id;
  const estArchiviste = canEtendu('ged', 'archiver');

  const { data: versement, isLoading, isError } = useVersement(id);
  const { data: documents, isLoading: chargementDocuments } = useDocumentsVersement(id);
  const { data: elements } = useElementsVersement(id, versement?.origine === 'automatique');
  const { data: dossiers } = useDossiers(organisationId);
  const optionsDossiers = useOptionsDossiersGed(organisationId, versement?.dossier_cible_id ?? null);
  const soumettre = useSoumettreVersement(id);
  const modifier = useModifierVersement(id);
  const annuler = useAnnulerVersement(id);
  const { data: doublons } = useDoublonsVersement(id, Boolean(versement) && (!versement?.brouillon || estArchiviste));
  const [ajouterOuvert, setAjouterOuvert] = useState(false);
  const [bordereauOuvert, setBordereauOuvert] = useState(false);
  const { data: entites } = useEntites(organisationId);
  const { data: utilisateurs } = useUtilisateursOptions(organisationId);

  const dossierParId = useMemo(() => new Map((dossiers ?? []).map((d) => [d.id, libelleDossier(d)])), [dossiers]);

  if (isLoading || !organisationId) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-24 w-full" />
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_380px]">
          <Skeleton className="h-80 w-full" />
          <Skeleton className="h-80 w-full" />
        </div>
      </div>
    );
  }

  if (isError || !versement) {
    return (
      <EtatVide icone={FileSearch} titre="Versement introuvable" description="Ce versement n'existe pas ou vous n'y avez pas accès.">
        <Button onClick={() => navigate('/ged')}>Retour à la GED</Button>
      </EtatVide>
    );
  }

  // Brouillon : le déposant (ou « GED / modifier » étendu). Ensuite : l'archiviste.
  const peutModifier =
    versement.brouillon &&
    (versement.redacteur_id === profile?.id || canEtendu('ged', 'modifier', versement.entite_id) || estArchiviste);
  const etat = etatVersement(versement);
  // L'archiviste traite un versement soumis, ou archive directement un lot qu'il a versé lui-même.
  const peutTraiter = estArchiviste && (etat === 'soumis' || (versement.brouillon && versement.redacteur_id === profile?.id));
  // Titres et dates : le déposant en brouillon, l'archiviste tant que ce n'est pas archivé.
  const listeEditable = peutModifier || (estArchiviste && etat === 'soumis');
  const dossierCibleLibelle = versement.dossier_cible_id ? (dossierParId.get(versement.dossier_cible_id) ?? null) : null;
  const peutChoisirDossier = versement.brouillon && peutModifier;
  const entite = (entites ?? []).find((e) => e.id === versement.entite_id);
  const deposant = (utilisateurs ?? []).find((u) => u.id === versement.redacteur_id);
  const dateFr = (d: string | null | undefined) => (d ? fr(d).format('D MMMM YYYY') : '—');
  const nbDocuments = (documents ?? []).length;
  const peutSoumettre = versement.brouillon && peutModifier;

  return (
    <div className="space-y-5">
      <PageHeader
        retour={{ vers: '/ged', libelle: 'Gestion documentaire' }}
        surtitre={
          <>
            <span className="font-medium">Versement</span>
            <StatutVersement versement={versement} />
            {versement.origine === 'automatique' && <Badge variant="muted">Automatique</Badge>}
          </>
        }
        titre={versement.objet}
        description={`Créé le ${fr(versement.created_at).format('D MMMM YYYY')} · mis à jour le ${fr(versement.updated_at).format('D MMMM YYYY')}`}
        actions={
          <>
            <Button variant="outline" onClick={() => setBordereauOuvert(true)}>
              <Printer className="text-muted-foreground" />
              Bordereau de versement
            </Button>
            {versement.brouillon && peutModifier && (
              <Button variant="outline" onClick={() => setAjouterOuvert(true)}>
                <ScanLine className="text-muted-foreground" />
                Numériser
              </Button>
            )}
            {versement.brouillon && peutModifier && (
              <Confirmation
                titre="Annuler ce brouillon ?"
                libelleConfirmer="Annuler le brouillon"
                destructif
                enCours={annuler.isPending}
                onConfirmer={(fermer) =>
                  annuler.mutate(undefined, {
                    onSuccess: () => {
                      fermer();
                      navigate('/ged');
                    },
                  })
                }
                declencheur={(ouvrir) => (
                  <Button variant="outline" onClick={ouvrir}>
                    <XCircle className="text-muted-foreground" />
                    Annuler le brouillon
                  </Button>
                )}
              >
                <p>Le versement et ses documents seront retirés de la GED. Cette action est définitive.</p>
              </Confirmation>
            )}
            {peutSoumettre && (
              <Confirmation
                titre="Soumettre ce versement à l'archiviste ?"
                libelleConfirmer="Soumettre"
                enCours={soumettre.isPending}
                onConfirmer={(fermer) => soumettre.mutate(undefined, { onSuccess: fermer })}
                declencheur={(ouvrir) => (
                  <Button
                    onClick={ouvrir}
                    disabled={nbDocuments === 0 || soumettre.isPending}
                    title={nbDocuments === 0 ? 'Ajoutez au moins un document' : undefined}
                  >
                    <Send />
                    {soumettre.isPending ? 'Soumission…' : 'Soumettre'}
                  </Button>
                )}
              >
                <p>
                  {nbDocuments} document{nbDocuments > 1 ? 's' : ''} seront transmis à l'archiviste. Vérifiez leurs titres et leurs
                  dates : le versement ne sera plus modifiable pendant l'examen.
                </p>
              </Confirmation>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_380px]">
        <div className="order-2 min-w-0 space-y-5 xl:order-1">
          {etat === 'renvoye' && versement.renvoi_motif && (
            <Encart variante="attention">
              <span className="flex items-start gap-2">
                <CornerUpLeft className="mt-0.5 size-4 shrink-0" />
                <span>
                  <strong>Renvoyé pour correction</strong>
                  {versement.renvoye_le ? ` le ${fr(versement.renvoye_le).format('D MMMM YYYY')}` : ''} :{' '}
                  <span className="whitespace-pre-line">{versement.renvoi_motif}</span>
                  <span className="mt-1 block text-[12px]">Corrigez le versement puis soumettez-le à nouveau.</span>
                </span>
              </span>
            </Encart>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Informations</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
                <Info2 libelle="Code d'archivage">
                  {versement.code_archivage ? (
                    <span className="font-mono font-semibold">{versement.code_archivage}</span>
                  ) : (
                    <span className="text-muted-foreground">Proposé par le SIM à l'archivage</span>
                  )}
                </Info2>
                <Info2 libelle="Direction versante">
                  {entite ? `${entite.libelle}${entite.sigle ? ` (${entite.sigle})` : ''}` : '—'}
                </Info2>
                <Info2 libelle="Déposant">{deposant ? `${deposant.prenom} ${deposant.nom}` : '—'}</Info2>
                <Info2 libelle="Documents">
                  <span className="tabular-nums">{nbDocuments}</span>
                </Info2>
                <Info2 libelle="Dates extrêmes">
                  {versement.date_debut_extreme
                    ? `${dateFr(versement.date_debut_extreme)} — ${dateFr(versement.date_fin_extreme)}`
                    : <span className="text-muted-foreground">Calculées à partir des dates des documents</span>}
                </Info2>
                <Info2
                  libelle={etat === 'archive' ? 'Rubrique du plan' : 'Rubrique proposée'}
                  htmlFor={peutChoisirDossier ? 'dossier-cible' : undefined}
                >
                  {peutChoisirDossier ? (
                    <NativeSelect
                      id="dossier-cible"
                      value={versement.dossier_cible_id ?? ''}
                      disabled={modifier.isPending}
                      onChange={(e) => modifier.mutate({ dossier_cible_id: e.target.value || null })}
                    >
                      <option value="">Aucun</option>
                      {optionsDossiers.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    (dossierCibleLibelle ?? '—')
                  )}
                </Info2>
                <Info2 libelle="Créé le">{dateFr(versement.created_at)}</Info2>
                <Info2 libelle="Soumis le">{dateFr(versement.soumis_le)}</Info2>
                <Info2 libelle="Archivé le">{dateFr(versement.archive_le)}</Info2>
                <div className="sm:col-span-2">
                  <dt className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">Description</dt>
                  <dd className="mt-1 whitespace-pre-line text-[14px]">{versement.description || '—'}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          {versement.origine === 'automatique' && (
            <Card>
              <CardHeader>
                <CardTitle>
                  Éléments versés
                  {elements && <span className="ml-2 font-normal text-muted-foreground">{elements.length}</span>}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="mb-3 text-[13px] text-muted-foreground">
                  Versement préparé automatiquement à partir des éléments clôturés du module. Ils restent consultables dans leur module.
                </p>
                <ul className="divide-y divide-border rounded-lg border border-border text-[13px]">
                  {(elements ?? []).map((e) => (
                    <li key={e.element_id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <Link
                        to={e.type_element === 'courrier' ? `/courriers/${e.element_id}` : e.type_element === 'projet' ? `/projets/${e.element_id}` : `/marches/${e.element_id}`}
                        className="min-w-0 truncate hover:underline"
                      >
                        <span className="font-mono">{e.reference}</span> — {e.libelle}
                      </Link>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {e.date_element ? e.date_element.slice(0, 10).split('-').reverse().join('/') : ''} · {e.nb_documents} doc.
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>
                Documents du versement
                {nbDocuments > 0 && <span className="ml-2 font-normal text-muted-foreground">{nbDocuments}</span>}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {versement.brouillon && peutModifier && (
                <div className="mb-4">
                  <DepotFichiers versementId={versement.id} />
                </div>
              )}
              {chargementDocuments ? (
                <Skeleton className="h-24 w-full" />
              ) : nbDocuments === 0 ? (
                <div className="rounded-lg border border-dashed border-border">
                  <EtatVide
                    icone={FileText}
                    titre="Aucun document"
                    description={versement.brouillon ? 'Ajoutez au moins un document avant de soumettre le versement.' : undefined}
                  />
                </div>
              ) : (
                <>
                  {listeEditable && (
                    <p className="mb-2 text-[12px] text-muted-foreground">
                      Titre et date se corrigent directement dans la liste. La date du document sert de point de départ à sa conservation.
                    </p>
                  )}
                  <DocumentsVersementListe
                    versementId={versement.id}
                    documents={documents ?? []}
                    editable={listeEditable}
                    retirable={versement.brouillon && peutModifier}
                    doublons={doublons}
                    libelleRubrique={etat === 'archive' ? (dossierId) => (dossierId ? (dossierParId.get(dossierId) ?? null) : null) : undefined}
                  />
                </>
              )}
            </CardContent>
          </Card>

        </div>

        {/* Traitement et circuit : en tête sur écran étroit, colonne latérale collante sur grand écran. */}
        <div className="order-1 space-y-5 xl:sticky xl:top-24 xl:order-2">
          {peutTraiter && (
            <TraitementVersementPanel
              key={`${versement.id}-${versement.dossier_cible_id ?? ''}`}
              organisationId={organisationId}
              versement={versement}
              nbDocuments={nbDocuments}
              direct={versement.brouillon}
            />
          )}
          <HistoriqueVersementCard versement={versement} />
        </div>
      </div>

      <BordereauVersementModal
        open={bordereauOuvert}
        onClose={() => setBordereauOuvert(false)}
        organisationId={organisationId}
        versement={versement}
        documents={documents ?? []}
        elements={elements ?? []}
      />

      <DocumentAjouterModal
        open={ajouterOuvert}
        organisationId={organisationId}
        versementId={versement.id}
        scanAuDemarrage
        onClose={() => setAjouterOuvert(false)}
        onAjoute={() => setAjouterOuvert(false)}
      />
    </div>
  );
}

function Info2({ libelle, htmlFor, children }: { libelle: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">
        {htmlFor ? <label htmlFor={htmlFor}>{libelle}</label> : libelle}
      </dt>
      <dd className="mt-1 text-[14px]">{children}</dd>
    </div>
  );
}
