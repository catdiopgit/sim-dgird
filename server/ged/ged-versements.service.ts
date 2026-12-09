import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Not, Repository } from 'typeorm';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { AuthorizationService } from '../administration/permissions/authorization.service';
import { Document } from './entities/document.entity';
import { GedVersement } from './entities/ged-versement.entity';
import { GedAccesService } from './ged-acces.service';
import { GedNotificationsService } from './ged-notifications.service';
import { getStorageRoot } from '../config/storage.config';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export interface CreerVersementData {
  objet: string;
  entiteId?: string | null;
  dossierCibleId?: string | null;
  description?: string | null;
  dateDebutExtreme?: string | null;
  dateFinExtreme?: string | null;
}

export interface ModifierVersementData {
  objet?: string;
  description?: string | null;
  entiteId?: string | null;
  dossierCibleId?: string | null;
  dateDebutExtreme?: string | null;
  dateFinExtreme?: string | null;
}

// Refonte GED, lot 3 : archivage en une action par l'archiviste.
export interface ArchiverVersementData {
  rubriqueId: string;
  codeArchivage: string;
}

export type ActionHistorique = 'soumission' | 'renvoi' | 'archivage' | 'reprise';

export interface EntreeHistorique {
  date: string;
  action: string;
  libelle: string;
  commentaire: string | null;
  auteur: string | null;
}

const LIBELLES_ACTION: Record<ActionHistorique, string> = {
  soumission: 'Soumis à l\'archiviste',
  renvoi: 'Renvoyé pour correction',
  archivage: 'Archivé',
  reprise: 'Archivé directement par l\'archiviste',
};

// États du circuit court (migration CircuitCourtVersements) : brouillon,
// soumis (etape_code 'soumis'), archivé (etape_code 'archivage').
const ETAPE_SOUMIS = { etapeCode: 'soumis', etapeLibelle: 'Soumis' };
const ETAPE_ARCHIVE = { etapeCode: 'archivage', etapeLibelle: 'Archivé' };

// v8.6.4 : dates extrêmes = date du plus ancien et du plus récent document
// versé ; aucune date future, et la fin ne précède pas le début.
function controlerDatesExtremes(debut: string | null | undefined, fin: string | null | undefined): void {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  if (debut && debut.slice(0, 10) > aujourdhui) throw new BadRequestException('La date de début extrême ne peut pas être dans le futur');
  if (fin && fin.slice(0, 10) > aujourdhui) throw new BadRequestException('La date de fin extrême ne peut pas être dans le futur');
  if (debut && fin && fin.slice(0, 10) < debut.slice(0, 10)) {
    throw new BadRequestException('La date de fin extrême ne peut pas précéder la date de début');
  }
}

// Versements GED. Refonte lot 3 : circuit court brouillon → soumis → archivé,
// avec un seul retour (renvoi pour correction, qui rend le brouillon au
// déposant). Le moteur de workflow générique n'est plus utilisé pour la GED.
@Injectable()
export class GedVersementsService {
  constructor(
    @InjectRepository(GedVersement) private readonly versements: Repository<GedVersement>,
    @InjectRepository(Document) private readonly documents: Repository<Document>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly authorizationService: AuthorizationService,
    private readonly acces: GedAccesService,
    private readonly gedNotifications: GedNotificationsService,
  ) {}

  // v8.6 : le déposant, l'archiviste, le responsable de l'entité (ou d'une
  // entité parente), et les rôles ayant « GED / consulter » sur une portée
  // étendue. La portée « personnel » ne couvre plus que ses propres versements.
  // v8.6.11 : le versement est rattaché à la DIRECTION du déposant. Le voient :
  // le déposant, l'archiviste, les responsables hiérarchiques du déposant
  // (chef de division…) et le directeur de la direction versante. Pas les
  // autres agents de la direction : une fois archivés, les documents suivent
  // les règles d'accès aux archives.
  async canView(versement: GedVersement, user: AuthenticatedUser): Promise<boolean> {
    if (versement.organisationId !== user.organisationId) return false;
    if (versement.redacteurId === user.id) return true;
    if (await this.acces.estArchiviste(user.id)) return true;
    if (await this.acces.estResponsableHierarchique(versement.entiteId, user.id)) return true;
    const entiteDeposant = await this.entiteDeposant(versement.redacteurId);
    return this.acces.estResponsableHierarchique(entiteDeposant, user.id);
  }

  private async entiteDeposant(redacteurId: string | null): Promise<string | null> {
    if (!redacteurId) return null;
    const rows: Array<{ entite_id: string | null }> = await this.dataSource.query(
      'select entite_id from utilisateurs where id = $1',
      [redacteurId],
    );
    return rows[0]?.entite_id ?? null;
  }

  // Brouillon : le déposant. Une fois soumis : l'archiviste seul.
  async peutModifier(versement: GedVersement, user: AuthenticatedUser): Promise<boolean> {
    if (await this.acces.estArchiviste(user.id)) return true;
    if (!versement.brouillon) return false;
    return versement.redacteurId === user.id;
  }

  // Direction versante : imposée (direction de l'agent), au choix pour l'archiviste.
  private async directionVersante(demandee: string | null | undefined, user: AuthenticatedUser): Promise<string | null> {
    if (await this.acces.estArchiviste(user.id)) {
      if (demandee) {
        if (!(await this.acces.estDirection(demandee, user.organisationId))) {
          throw new BadRequestException('Choisissez une direction comme entité versante');
        }
        return demandee;
      }
    }
    return this.acces.directionDe(user.entiteId);
  }

  async optionsVersement(user: AuthenticatedUser) {
    const archiviste = await this.acces.estArchiviste(user.id);
    const directionId = await this.acces.directionDe(user.entiteId);
    const directions = await this.acces.directions(user.organisationId);
    return { archiviste, directionParDefaut: directions.find((d) => d.id === directionId) ?? null, directions: archiviste ? directions : [] };
  }

  private async assertDossierCible(dossierCibleId: string | null | undefined, user: AuthenticatedUser): Promise<void> {
    if (!dossierCibleId) return;
    const rows: Array<{ actif: boolean; organisation_id: string }> = await this.dataSource.query(
      'select actif, organisation_id from ged_dossiers where id = $1 and supprime_le is null',
      [dossierCibleId],
    );
    if (!rows[0] || rows[0].organisation_id !== user.organisationId) throw new NotFoundException('Dossier introuvable');
    if (!rows[0].actif) throw new BadRequestException('Ce dossier du plan de classement est désactivé');
    if (!(await this.acces.peutProposerDossier(dossierCibleId, user))) {
      throw new ForbiddenException(
        "Cette série du plan de classement est réservée à d'autres entités : choisissez une série de votre entité",
      );
    }
  }

  async findOne(id: string, user: AuthenticatedUser): Promise<GedVersement> {
    const versement = await this.versements.findOneBy({ id });
    if (!versement || versement.supprimeLe || !(await this.canView(versement, user))) {
      throw new NotFoundException('Versement introuvable');
    }
    return versement;
  }

  async findAll(user: AuthenticatedUser, brouillonsSeulement = false): Promise<GedVersement[]> {
    const versements = await this.versements.find({
      where: { organisationId: user.organisationId, ...(brouillonsSeulement ? { brouillon: true } : {}) },
      order: { updatedAt: 'DESC' },
    });
    // v8.8.0 (lot 3) : mêmes règles que canView, évaluées en une requête.
    const actifs = versements.filter((v) => !v.supprimeLe);
    if (actifs.length === 0) return [];
    if (await this.acces.estArchiviste(user.id)) return actifs;
    const lignes: Array<{ id: string }> = await this.dataSource.query(
      `select v.id from ged_versements v
       left join utilisateurs dep on dep.id = v.redacteur_id
       where v.id = any($1::uuid[]) and (
         v.redacteur_id = $2
         or exists (
           select 1 from entites mien join entites cible
             on mien.chemin OPERATOR(extensions.@>) cible.chemin
           where mien.responsable_utilisateur_id = $2
             and (cible.id = v.entite_id or cible.id = dep.entite_id)))`,
      [actifs.map((v) => v.id), user.id],
    );
    const visibles = new Set(lignes.map((l) => l.id));
    return actifs.filter((v) => visibles.has(v.id));
  }

  async create(data: CreerVersementData, user: AuthenticatedUser): Promise<GedVersement> {
    // v8.6.11 : tout agent ayant « GED / créer » verse pour sa direction ;
    // l'archiviste peut verser pour n'importe quelle direction.
    const autorise =
      (await this.acces.estArchiviste(user.id)) ||
      (await this.authorizationService.hasPermission(user.id, 'ged', 'creer', user.entiteId ?? null));
    if (!autorise) {
      throw new ForbiddenException("Vous n'êtes pas autorisé à créer un versement");
    }
    const entiteId = await this.directionVersante(data.entiteId, user);
    await this.assertDossierCible(data.dossierCibleId, user);
    controlerDatesExtremes(data.dateDebutExtreme, data.dateFinExtreme);
    return this.versements.save(
      this.versements.create({
        organisationId: user.organisationId,
        entiteId,
        dossierCibleId: data.dossierCibleId ?? null,
        objet: data.objet,
        description: data.description ?? null,
        dateDebutExtreme: data.dateDebutExtreme ?? null,
        dateFinExtreme: data.dateFinExtreme ?? null,
        brouillon: true,
        redacteurId: user.id,
      }),
    );
  }

  async update(id: string, data: ModifierVersementData, user: AuthenticatedUser): Promise<GedVersement> {
    const versement = await this.findOne(id, user);
    if (!(await this.peutModifier(versement, user))) {
      throw new ForbiddenException(
        versement.brouillon
          ? "Vous n'êtes pas autorisé à modifier ce versement"
          : "Ce versement est en cours d'examen : seul l'archiviste peut le modifier",
      );
    }
    if (data.dossierCibleId !== undefined && data.dossierCibleId !== versement.dossierCibleId) {
      await this.assertDossierCible(data.dossierCibleId, user);
    }

    const debut = data.dateDebutExtreme !== undefined ? data.dateDebutExtreme : versement.dateDebutExtreme;
    const fin = data.dateFinExtreme !== undefined ? data.dateFinExtreme : versement.dateFinExtreme;
    controlerDatesExtremes(debut, fin);

    await this.versements.update(id, {
      dateDebutExtreme: debut ?? null,
      dateFinExtreme: fin ?? null,
      objet: data.objet ?? versement.objet,
      description: data.description !== undefined ? data.description : versement.description,
      entiteId:
        data.entiteId !== undefined && data.entiteId !== versement.entiteId && (await this.acces.estArchiviste(user.id))
          ? await this.directionVersante(data.entiteId, user)
          : versement.entiteId,
      dossierCibleId: data.dossierCibleId !== undefined ? data.dossierCibleId : versement.dossierCibleId,
    });
    return this.findOne(id, user);
  }

  // Soumission par le déposant (ou l'archiviste) : le brouillon passe à
  // l'archiviste et n'est plus modifiable par le déposant.
  async soumettre(id: string, user: AuthenticatedUser): Promise<GedVersement> {
    const versement = await this.dataSource.transaction(async (manager) => {
      const rows: Array<{ id: string; organisation_id: string; brouillon: boolean; redacteur_id: string | null; supprime_le: Date | null }> =
        await manager.query('select id, organisation_id, brouillon, redacteur_id, supprime_le from ged_versements where id = $1 for update', [id]);
      const v = rows[0];
      if (!v || v.organisation_id !== user.organisationId || v.supprime_le) throw new NotFoundException('Versement introuvable');
      if (!v.brouillon) throw new BadRequestException('Ce versement est déjà soumis');
      const autorise = v.redacteur_id === user.id || (await this.acces.estArchiviste(user.id));
      if (!autorise) throw new ForbiddenException("Vous n'êtes pas autorisé à soumettre ce versement");
      await this.exigerDocuments(manager, id);

      await manager.update(GedVersement, id, {
        brouillon: false,
        soumisLe: new Date(),
        ...ETAPE_SOUMIS,
        renvoiMotif: null,
      });
      await this.journaliser(manager, id, 'soumission', null, user.id);
      return manager.findOneByOrFail(GedVersement, { id });
    });
    const archivistes = await this.acces.archivistes(versement.organisationId);
    await this.gedNotifications.notifier(archivistes, {
      titre: 'Nouveau versement à archiver',
      message: `« ${versement.objet} » a été soumis et attend votre traitement.`,
      versementId: versement.id,
      auteurId: user.id,
    });
    return versement;
  }

  // Au moins un document, chacun daté (la date du document est obligatoire
  // dès la soumission : elle sert de point de départ aux échéances).
  private async exigerDocuments(manager: EntityManager, versementId: string): Promise<void> {
    const rows: Array<{ total: string; sans_titre: string }> = await manager.query(
      `select count(*) as total, count(*) filter (where coalesce(trim(titre), '') = '') as sans_titre
         from documents where versement_id = $1 and supprime_le is null`,
      [versementId],
    );
    if (Number(rows[0]?.total ?? 0) === 0) throw new BadRequestException('Ce versement ne contient aucun document');
    if (Number(rows[0]?.sans_titre ?? 0) > 0) throw new BadRequestException('Donnez un titre à chaque document');
  }

  // Renvoi pour correction (archiviste) : retour au brouillon, motif obligatoire.
  async renvoyer(id: string, motif: string, user: AuthenticatedUser): Promise<GedVersement> {
    const versement = await this.findOne(id, user);
    if (!(await this.acces.estArchiviste(user.id))) throw new ForbiddenException("Seul l'archiviste peut renvoyer un versement");
    if (versement.brouillon || versement.etapeCode !== 'soumis') {
      throw new BadRequestException('Seul un versement soumis peut être renvoyé pour correction');
    }
    const texte = motif?.trim();
    if (!texte) throw new BadRequestException('Indiquez ce que le déposant doit corriger');
    await this.dataSource.transaction(async (m) => {
      await m.update(GedVersement, id, {
        brouillon: true,
        etapeCode: null,
        etapeLibelle: null,
        renvoiMotif: texte,
        renvoyeLe: new Date(),
        renvoyePar: user.id,
      });
      await this.journaliser(m, id, 'renvoi', texte, user.id);
    });
    await this.gedNotifications.notifier([versement.redacteurId], {
      titre: 'Versement à corriger',
      message: `« ${versement.objet} » vous est renvoyé : ${texte}`,
      versementId: id,
      auteurId: user.id,
    });
    return this.findOne(id, user);
  }

  // Code d'archivage proposé : code de la rubrique / année / numéro d'ordre
  // (ex. FM-02/2026/0147), le numéro suivant le plus grand déjà attribué.
  async proposerCode(id: string, rubriqueId: string | null, user: AuthenticatedUser): Promise<{ code: string | null }> {
    const versement = await this.findOne(id, user);
    const cible = rubriqueId ?? versement.dossierCibleId;
    if (!cible) return { code: null };
    const rows: Array<{ code: string }> = await this.dataSource.query(
      'select code from ged_dossiers where id = $1 and organisation_id = $2 and supprime_le is null',
      [cible, user.organisationId],
    );
    if (!rows[0]) return { code: null };
    const prefixe = `${rows[0].code}/${new Date().getFullYear()}/`;
    const max: Array<{ n: number | null }> = await this.dataSource.query(
      `select max(substring(code_archivage from '(\\d+)$')::int) as n from ged_versements
        where organisation_id = $1 and supprime_le is null and id <> $3
          and lower(code_archivage) like lower($2) || '%' and substring(code_archivage from char_length($2) + 1) ~ '^\\d+$'`,
      [user.organisationId, prefixe, id],
    );
    return { code: prefixe + String((max[0]?.n ?? 0) + 1).padStart(4, '0') };
  }

  // Archivage (archiviste) d'un versement soumis, ou d'un brouillon qu'il a
  // créé lui-même (archivage direct). Les documents sont rangés dans la
  // rubrique choisie : leurs échéances découlent de sa règle (lot 2). Aucun
  // dossier n'est plus créé dans le plan pour le versement.
  async archiver(id: string, data: ArchiverVersementData, user: AuthenticatedUser): Promise<GedVersement> {
    const versement = await this.findOne(id, user);
    if (!(await this.acces.estArchiviste(user.id))) throw new ForbiddenException("Seul l'archiviste peut archiver un versement");
    const direct = versement.brouillon;
    if (direct && versement.redacteurId !== user.id) {
      throw new BadRequestException("Ce versement est un brouillon du déposant : il doit d'abord être soumis");
    }
    if (!direct && versement.etapeCode !== 'soumis') throw new BadRequestException('Ce versement est déjà archivé');

    const code = data.codeArchivage?.trim().replace(/\s+/g, ' ');
    if (!code) throw new BadRequestException("Le code d'archivage est obligatoire");
    if (code.length > 40) throw new BadRequestException("Code d'archivage trop long (40 caractères au maximum)");

    const rubrique: Array<{ actif: boolean; organisation_id: string; supprime_le: Date | null }> = await this.dataSource.query(
      'select g.actif, g.organisation_id, g.supprime_le from ged_dossiers g where g.id = $1',
      [data.rubriqueId],
    );
    if (!rubrique[0] || rubrique[0].organisation_id !== user.organisationId || rubrique[0].supprime_le) {
      throw new NotFoundException('Rubrique du plan de classement introuvable');
    }
    if (!rubrique[0].actif) throw new BadRequestException('Cette rubrique du plan de classement est désactivée');

    const deja: Array<{ objet: string }> = await this.dataSource.query(
      `select objet from ged_versements
        where organisation_id = $1 and lower(code_archivage) = lower($2) and id <> $3 and supprime_le is null limit 1`,
      [user.organisationId, code, id],
    );
    if (deja[0]) throw new ConflictException(`Le code d'archivage « ${code} » est déjà attribué (versement « ${deja[0].objet} »)`);

    await this.dataSource.transaction(async (m) => {
      const verrou: Array<{ brouillon: boolean; etape_code: string | null }> = await m.query(
        'select brouillon, etape_code from ged_versements where id = $1 for update',
        [id],
      );
      if (verrou[0]?.brouillon !== direct || (!direct && verrou[0]?.etape_code !== 'soumis')) {
        throw new ConflictException('Ce versement vient de changer d’état : rechargez la page');
      }
      await this.exigerDocuments(m, id);
      await m.query(
        `update documents set dossier_id = $2, date_archivage = coalesce(date_archivage, now())
          where versement_id = $1 and supprime_le is null`,
        [id, data.rubriqueId],
      );
      const maintenant = new Date();
      await m.update(GedVersement, id, {
        brouillon: false,
        ...ETAPE_ARCHIVE,
        codeArchivage: code,
        dossierCibleId: data.rubriqueId,
        soumisLe: versement.soumisLe ?? maintenant,
        classeLe: maintenant,
        archiveLe: maintenant,
        archivePar: user.id,
        renvoiMotif: null,
      });
      await this.journaliser(m, id, direct ? 'reprise' : 'archivage', code, user.id);
    });
    await this.gedNotifications.notifier([versement.redacteurId], {
      titre: 'Versement archivé',
      message: `« ${versement.objet} » a été archivé sous le code ${code}.`,
      versementId: id,
      auteurId: user.id,
    });
    return this.findOne(id, user);
  }

  private async journaliser(
    manager: EntityManager,
    versementId: string,
    action: ActionHistorique,
    commentaire: string | null,
    auteurId: string,
  ): Promise<void> {
    await manager.query(
      'insert into ged_versements_historique (versement_id, action, commentaire, auteur_id) values ($1, $2, $3, $4)',
      [versementId, action, commentaire, auteurId],
    );
  }

  // Historique : passages d'état du circuit court, précédés des étapes de
  // l'ancien circuit pour les versements qui en ont un.
  async historique(id: string, user: AuthenticatedUser): Promise<EntreeHistorique[]> {
    const versement = await this.findOne(id, user);
    const nouveaux: Array<{ date: string; action: ActionHistorique; commentaire: string | null; auteur: string | null }> =
      await this.dataSource.query(
        `select h.cree_le as date, h.action, h.commentaire, nullif(trim(concat(u.prenom, ' ', u.nom)), '') as auteur
           from ged_versements_historique h left join utilisateurs u on u.id = h.auteur_id
          where h.versement_id = $1`,
        [id],
      );
    const anciens: Array<{ date: string; libelle: string | null; commentaire: string | null; auteur: string | null }> =
      versement.workflowInstanceId
        ? await this.dataSource.query(
            `select h.date_action as date, coalesce(t.libelle_action, e.libelle) as libelle, h.commentaire,
                    nullif(trim(concat(u.prenom, ' ', u.nom)), '') as auteur
               from workflow_historique h
               left join workflow_transitions t on t.id = h.transition_id
               left join workflow_etapes e on e.id = h.etape_suivante_id
               left join utilisateurs u on u.id = h.utilisateur_id
              where h.workflow_instance_id = $1`,
            [versement.workflowInstanceId],
          )
        : [];
    return [
      ...anciens.map((a) => ({ date: a.date, action: 'ancien_circuit', libelle: a.libelle ?? 'Étape', commentaire: a.commentaire, auteur: a.auteur })),
      ...nouveaux.map((n) => ({ date: n.date, action: n.action, libelle: LIBELLES_ACTION[n.action], commentaire: n.commentaire, auteur: n.auteur })),
    ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }

  // v8.6 : retirer un document d'un brouillon (fichiers compris).
  async retirerDocument(versementId: string, documentId: string, user: AuthenticatedUser): Promise<void> {
    const versement = await this.findOne(versementId, user);
    if (!versement.brouillon) throw new BadRequestException('Seul un brouillon peut être modifié');
    if (!(await this.peutModifier(versement, user))) {
      throw new ForbiddenException("Vous n'êtes pas autorisé à modifier ce versement");
    }
    const document = await this.documents.findOneBy({ id: documentId, versementId });
    if (!document) throw new NotFoundException('Document introuvable dans ce versement');

    const chemins: Array<{ storage_path: string }> = await this.dataSource.transaction(async (m) => {
      const versions: Array<{ storage_path: string }> = await m.query(
        'select storage_path from document_versions where document_id = $1',
        [documentId],
      );
      await m.query('update documents set version_courante_id = null where id = $1', [documentId]);
      await m.query('delete from ged_consultations where document_id = $1', [documentId]);
      await m.query('delete from document_droits where document_id = $1', [documentId]);
      await m.query('delete from document_versions where document_id = $1', [documentId]);
      await m.query('delete from documents where id = $1', [documentId]);
      return versions;
    });
    const racine = path.resolve(getStorageRoot(), 'ged');
    for (const { storage_path } of chemins) {
      const absolu = path.resolve(racine, storage_path);
      if (absolu.startsWith(racine + path.sep)) await fs.unlink(absolu).catch(() => undefined);
    }
  }

  // v8.6 : annuler un brouillon (conservé en base, masqué partout).
  async annuler(id: string, user: AuthenticatedUser): Promise<void> {
    const versement = await this.findOne(id, user);
    if (!versement.brouillon) throw new BadRequestException('Seul un brouillon peut être annulé');
    if (!(await this.peutModifier(versement, user))) {
      throw new ForbiddenException("Vous n'êtes pas autorisé à annuler ce versement");
    }
    await this.dataSource.transaction(async (m) => {
      await m.query('update ged_versements set supprime_le = now() where id = $1', [id]);
      await m.query('update documents set supprime_le = now() where versement_id = $1 and supprime_le is null', [id]);
    });
  }

  // --- Bannette ---

  // À traiter : pour l'archiviste, les versements soumis ; pour chacun, ses
  // versements renvoyés pour correction.
  async findATraiter(user: AuthenticatedUser): Promise<GedVersement[]> {
    const archiviste = await this.acces.estArchiviste(user.id);
    const soumis = archiviste
      ? await this.versements.find({ where: { organisationId: user.organisationId, brouillon: false, etapeCode: 'soumis', supprimeLe: IsNull() }, order: { soumisLe: 'ASC' } })
      : [];
    const renvoyes = await this.versements.find({
      where: { organisationId: user.organisationId, brouillon: true, redacteurId: user.id, supprimeLe: IsNull(), renvoiMotif: Not(IsNull()) },
      order: { renvoyeLe: 'DESC' },
    });
    return [...renvoyes, ...soumis];
  }
}
