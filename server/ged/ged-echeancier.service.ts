import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { NotificationsService } from '../notifications/notifications.service';
import { Document, type StatutConservation } from './entities/document.entity';
import { GedConservationService } from './ged-conservation.service';

export type OngletEcheancier = 'echus' | 'a_echoir' | 'intermediaire' | 'a_renseigner' | 'sans_regle' | 'geles' | 'traites' | 'tous';

export interface FiltresEcheancier {
  onglet?: OngletEcheancier;
  horizonMois?: number;
  sortFinal?: string;
  dossierId?: string;
  recherche?: string;
}

export interface LigneEcheancier {
  id: string;
  titre: string;
  date_document: string;
  date_echeance_dua: string | null;
  date_depart_saisie: string | null;
  date_fin_age_courant: string | null;
  point_depart: string | null;
  age_courant: number | null;
  age_intermediaire: number | null;
  regle_source_id: string | null;
  regle_source_code: string | null;
  regle_source_libelle: string | null;
  sort_final: string | null;
  statut_conservation: StatutConservation;
  statut_conservation_le: string | null;
  commentaire_conservation: string | null;
  gel: boolean;
  motif_gel: string | null;
  dossier_id: string | null;
  dossier_code: string | null;
  dossier_libelle: string | null;
}

export interface IndicateursEcheancier {
  echus: number;
  a_echoir_3: number;
  a_echoir_6: number;
  a_echoir_12: number;
  intermediaire: number;
  a_renseigner: number;
  sans_regle: number;
  geles: number;
  preavis_mois: number;
}

const LIMITE_LIGNES = 1000;

// Périmètre commun : documents GED classés (dossier posé), non supprimés.
const PERIMETRE = `d.organisation_id = $1 and d.supprime_le is null and d.dossier_id is not null`;

// Points de départ qui demandent une date saisie sur le document.
export const POINTS_DEPART_SAISIS = ['cloture', 'fin_validite', 'depart_agent'];

// Échéance en attente d'une date : règle du plan dont le point de départ est
// un événement non encore daté.
const A_RENSEIGNER = `d.statut_conservation = 'actif' and d.regle_source_id is not null
  and d.point_depart in ('cloture', 'fin_validite', 'depart_agent') and d.date_depart_saisie is null`;

// Rubrique sans règle des trois âges (ni elle ni ses parents) : pas d'échéance.
const SANS_REGLE = `d.statut_conservation = 'actif' and d.regle_source_id is null`;

// En âge intermédiaire : âge courant écoulé, échéance du sort final à venir.
const INTERMEDIAIRE = `d.statut_conservation = 'actif' and d.date_fin_age_courant <= current_date
  and (d.date_echeance_dua is null or d.date_echeance_dua > current_date)`;

// Échéancier (règles des trois âges du plan) et alertes à l'archiviste. Réservé
// à la permission ged/archiver (contrôleur). Aucun circuit de visa ici : les
// statuts versé/trié/détruit enregistrent une décision prise hors du SIM.
@Injectable()
export class GedEcheancierService {
  private readonly logger = new Logger(GedEcheancierService.name);

  constructor(
    @InjectRepository(Document) private readonly documents: Repository<Document>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly conservation: GedConservationService,
    private readonly notifications: NotificationsService,
  ) {}

  // --- Lecture ---

  async indicateurs(organisationId: string): Promise<IndicateursEcheancier> {
    const preavis = await this.conservation.lirePreavisMois(organisationId);
    const rows: Array<Record<string, string>> = await this.dataSource.query(
      `select
         count(*) filter (where d.statut_conservation = 'actif' and not d.gel and d.date_echeance_dua <= current_date) as echus,
         count(*) filter (where d.statut_conservation = 'actif' and not d.gel and d.date_echeance_dua > current_date
                            and d.date_echeance_dua <= current_date + interval '3 months') as a_echoir_3,
         count(*) filter (where d.statut_conservation = 'actif' and not d.gel and d.date_echeance_dua > current_date
                            and d.date_echeance_dua <= current_date + interval '6 months') as a_echoir_6,
         count(*) filter (where d.statut_conservation = 'actif' and not d.gel and d.date_echeance_dua > current_date
                            and d.date_echeance_dua <= current_date + interval '12 months') as a_echoir_12,
         count(*) filter (where ${INTERMEDIAIRE}) as intermediaire,
         count(*) filter (where ${A_RENSEIGNER}) as a_renseigner,
         count(*) filter (where ${SANS_REGLE}) as sans_regle,
         count(*) filter (where d.statut_conservation = 'actif' and d.gel) as geles
       from documents d
       where ${PERIMETRE}`,
      [organisationId],
    );
    const r = rows[0] ?? {};
    return {
      echus: Number(r.echus ?? 0),
      a_echoir_3: Number(r.a_echoir_3 ?? 0),
      a_echoir_6: Number(r.a_echoir_6 ?? 0),
      a_echoir_12: Number(r.a_echoir_12 ?? 0),
      intermediaire: Number(r.intermediaire ?? 0),
      a_renseigner: Number(r.a_renseigner ?? 0),
      sans_regle: Number(r.sans_regle ?? 0),
      geles: Number(r.geles ?? 0),
      preavis_mois: preavis,
    };
  }

  async lister(organisationId: string, filtres: FiltresEcheancier): Promise<LigneEcheancier[]> {
    const params: unknown[] = [organisationId];
    const conditions: string[] = [PERIMETRE];
    const p = (valeur: unknown) => {
      params.push(valeur);
      return `$${params.length}`;
    };

    switch (filtres.onglet ?? 'echus') {
      case 'echus':
        conditions.push(`d.statut_conservation = 'actif' and not d.gel and d.date_echeance_dua <= current_date`);
        break;
      case 'a_echoir': {
        const horizon = [3, 6, 12, 24].includes(Number(filtres.horizonMois)) ? Number(filtres.horizonMois) : 3;
        conditions.push(
          `d.statut_conservation = 'actif' and not d.gel and d.date_echeance_dua > current_date
           and d.date_echeance_dua <= current_date + make_interval(months => ${p(horizon)}::int)`,
        );
        break;
      }
      case 'intermediaire':
        conditions.push(INTERMEDIAIRE);
        break;
      case 'a_renseigner':
        conditions.push(A_RENSEIGNER);
        break;
      case 'sans_regle':
        conditions.push(SANS_REGLE);
        break;
      case 'geles':
        conditions.push(`d.statut_conservation = 'actif' and d.gel`);
        break;
      case 'traites':
        conditions.push(`d.statut_conservation <> 'actif'`);
        break;
      case 'tous':
        break;
      default:
        throw new BadRequestException('Onglet inconnu');
    }

    if (filtres.sortFinal) conditions.push(`d.sort_final = ${p(filtres.sortFinal)}`);
    if (filtres.dossierId) {
      conditions.push(
        `d.dossier_id in (
           with recursive sous as (
             select id from ged_dossiers where id = ${p(filtres.dossierId)}::uuid
             union all
             select g.id from ged_dossiers g join sous s on g.parent_dossier_id = s.id
           ) select id from sous)`,
      );
    }
    if (filtres.recherche?.trim()) conditions.push(`d.titre ilike ${p(`%${filtres.recherche.trim()}%`)}`);

    const tri =
      filtres.onglet === 'traites'
        ? 'd.statut_conservation_le desc nulls last'
        : filtres.onglet === 'a_renseigner' || filtres.onglet === 'sans_regle'
          ? 'd.date_document asc, d.titre'
          : 'd.date_echeance_dua asc nulls last, d.titre';

    return this.dataSource.query(
      `select d.id, d.titre, d.date_document::text, d.date_echeance_dua::text,
              d.date_depart_saisie::text, d.date_fin_age_courant::text, d.point_depart, d.age_courant, d.age_intermediaire,
              r.id as regle_source_id, r.code as regle_source_code, r.libelle as regle_source_libelle,
              d.sort_final, d.statut_conservation, d.statut_conservation_le,
              d.commentaire_conservation, d.gel, d.motif_gel,
              g.id as dossier_id, g.code as dossier_code, g.libelle as dossier_libelle
       from documents d
       left join ged_dossiers g on g.id = d.dossier_id
       left join ged_dossiers r on r.id = d.regle_source_id
       where ${conditions.join(' and ')}
       order by ${tri}
       limit ${LIMITE_LIGNES}`,
      params,
    );
  }

  // --- Actions de l'archiviste ---

  async geler(id: string, gel: boolean, motif: string | null, user: AuthenticatedUser): Promise<Document> {
    const document = await this.trouver(id, user);
    if (document.statutConservation !== 'actif') {
      throw new BadRequestException('Seul un document actif peut être gelé ou dégelé');
    }
    if (gel && !motif?.trim()) throw new BadRequestException('Indiquez le motif du gel (contrôle, audit, contentieux…)');
    await this.documents.update(id, {
      gel,
      motifGel: gel ? motif!.trim() : null,
      gelLe: gel ? new Date() : null,
      gelPar: gel ? user.id : null,
    });
    return this.trouver(id, user);
  }

  async changerStatut(
    id: string,
    statut: StatutConservation,
    commentaire: string | null,
    user: AuthenticatedUser,
  ): Promise<Document> {
    const document = await this.trouver(id, user);
    if (!['actif', 'verse', 'trie', 'detruit'].includes(statut)) throw new BadRequestException('Statut inconnu');

    if (statut === 'detruit') {
      if (document.gel) {
        throw new BadRequestException('Document gelé (contrôle, audit ou contentieux en cours) : destruction impossible');
      }
      if (document.sortFinal === 'V') {
        throw new BadRequestException('Le sort final de ce document est le versement : il ne peut pas être marqué détruit');
      }
      const aujourdhui = new Date().toISOString().slice(0, 10);
      if (!document.dateEcheanceDua || document.dateEcheanceDua > aujourdhui) {
        throw new BadRequestException("La DUA de ce document n'est pas échue : destruction impossible");
      }
    }

    await this.documents.update(id, {
      statutConservation: statut,
      statutConservationLe: statut === 'actif' ? null : new Date(),
      statutConservationPar: statut === 'actif' ? null : user.id,
      commentaireConservation: statut === 'actif' ? null : commentaire?.trim() || null,
    });
    return this.trouver(id, user);
  }

  // Date de l'événement qui sert de point de départ à la règle du plan
  // (clôture, fin de validité, départ de l'agent). Le trigger recalcule les
  // échéances.
  async definirDateDepart(id: string, date: string | null, user: AuthenticatedUser): Promise<Document> {
    const document = await this.trouver(id, user);
    if (document.statutConservation !== 'actif') {
      throw new BadRequestException('Sort final déjà appliqué : les échéances de ce document sont figées');
    }
    if (!document.pointDepart || !POINTS_DEPART_SAISIS.includes(document.pointDepart)) {
      throw new BadRequestException("La règle de ce document part d'une date connue : aucune date de départ à saisir");
    }
    await this.documents.update(id, { dateDepartSaisie: date });
    return this.trouver(id, user);
  }

  private async trouver(id: string, user: AuthenticatedUser): Promise<Document> {
    const document = await this.documents.findOneBy({ id, organisationId: user.organisationId });
    if (!document || document.supprimeLe) throw new NotFoundException('Document introuvable');
    return document;
  }

  // --- Alertes ---

  // Tous les jours à 7 h : une notification récapitulative (SIM + e-mail via
  // EmailNotificationsService) par archiviste, seulement s'il y a du nouveau
  // (document entré dans la fenêtre de préavis ou devenu échu depuis la
  // dernière alerte). Les documents gelés ne sont pas signalés.
  @Cron('0 7 * * *')
  async alerterCron(): Promise<void> {
    const organisations: Array<{ id: string }> = await this.dataSource.query('select id from organisations');
    for (const { id } of organisations) {
      try {
        const r = await this.alerter(id);
        if (r.notifications > 0) {
          this.logger.log(`Échéancier DUA : ${r.nouveauxEchus} échu(s), ${r.nouveauxPreavis} en préavis, ${r.notifications} notification(s)`);
        }
      } catch (err) {
        this.logger.error(`Échec des alertes DUA pour l'organisation ${id}`, err instanceof Error ? err.stack : err);
      }
    }
  }

  async alerter(
    organisationId: string,
  ): Promise<{ nouveauxEchus: number; nouveauxPreavis: number; destinataires: number; notifications: number }> {
    const preavis = await this.conservation.lirePreavisMois(organisationId);
    const base = `${PERIMETRE} and d.statut_conservation = 'actif' and not d.gel and d.date_echeance_dua is not null`;

    const echus: Array<{ id: string }> = await this.dataSource.query(
      `select d.id from documents d where ${base} and d.date_echeance_dua <= current_date and d.alerte_echue_le is null`,
      [organisationId],
    );
    const enPreavis: Array<{ id: string }> = await this.dataSource.query(
      `select d.id from documents d where ${base} and d.date_echeance_dua > current_date
         and d.date_echeance_dua <= current_date + make_interval(months => $2::int) and d.alerte_preavis_le is null`,
      [organisationId, preavis],
    );
    if (echus.length === 0 && enPreavis.length === 0) {
      return { nouveauxEchus: 0, nouveauxPreavis: 0, destinataires: 0, notifications: 0 };
    }

    const totaux = await this.indicateurs(organisationId);
    const destinataires = await this.archivistes(organisationId);
    const moduleId = await this.moduleId('ged');

    const lignes = [
      echus.length > 0 ? `• ${echus.length} document(s) dont la DUA vient d'arriver à échéance` : null,
      enPreavis.length > 0 ? `• ${enPreavis.length} document(s) atteignant leur échéance dans les ${preavis} prochains mois` : null,
      '',
      `Au total : ${totaux.echus} document(s) échu(s) à traiter (versement, tri ou destruction selon le sort final).`,
      "Consultez l'Échéancier dans le SIM : GED > Échéancier.",
    ].filter((l): l is string => l !== null);

    let notifications = 0;
    for (const destinataireId of destinataires) {
      await this.notifications.notifier(null, {
        destinataireId,
        moduleId,
        titre: `Archives : ${echus.length + enPreavis.length} document(s) à échéance de DUA`,
        message: lignes.join('\n'),
        objetModule: 'ged_echeancier',
        objetId: null,
        lienUrl: '/ged/echeancier',
      });
      notifications++;
    }

    // Marqués même sans destinataire, pour ne pas renvoyer le même lot chaque jour.
    if (echus.length > 0) {
      await this.dataSource.query('update documents set alerte_echue_le = now(), alerte_preavis_le = coalesce(alerte_preavis_le, now()) where id = any($1::uuid[])', [
        echus.map((e) => e.id),
      ]);
    }
    if (enPreavis.length > 0) {
      await this.dataSource.query('update documents set alerte_preavis_le = now() where id = any($1::uuid[])', [
        enPreavis.map((e) => e.id),
      ]);
    }
    if (destinataires.length === 0) {
      this.logger.warn(`Alertes DUA : aucun utilisateur actif avec la permission ged/archiver (organisation ${organisationId})`);
    }

    return { nouveauxEchus: echus.length, nouveauxPreavis: enPreavis.length, destinataires: destinataires.length, notifications };
  }

  // Utilisateurs actifs de l'organisation détenant la permission ged/archiver
  // par un rôle en cours de validité (l'archiviste et l'administrateur, selon le seed).
  private async archivistes(organisationId: string): Promise<string[]> {
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `select distinct u.id
       from utilisateurs u
       join utilisateur_roles ur on ur.utilisateur_id = u.id
       join permissions p on p.role_id = ur.role_id
       join modules m on m.id = p.module_id and m.code = 'ged'
       join actions a on a.id = p.action_id and a.code = 'archiver'
       where u.organisation_id = $1 and u.statut = 'actif'
         and (ur.date_fin is null or ur.date_fin >= current_date)`,
      [organisationId],
    );
    return rows.map((r) => r.id);
  }

  private async moduleId(code: string): Promise<string | null> {
    const rows: Array<{ id: string }> = await this.dataSource.query('select id from modules where code = $1', [code]);
    return rows[0]?.id ?? null;
  }
}
