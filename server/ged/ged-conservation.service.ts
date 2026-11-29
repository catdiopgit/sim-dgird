import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { GedCategorieConservation, type SortFinal, type TypeDua } from './entities/ged-categorie-conservation.entity';
import { GedDossierCategorieConservation } from './entities/ged-dossier-categorie-conservation.entity';
import { GedDossier } from './entities/ged-dossier.entity';
import { Document } from './entities/document.entity';

export interface CategorieConservationData {
  code: string;
  libelle: string;
  serie?: string | null;
  contenu?: string | null;
  sousSeries?: string | null;
  typeDua: TypeDua;
  duaAnnees?: number | null;
  pointDepart?: string | null;
  sortFinal: SortFinal;
  observations?: string | null;
  ordre?: number;
}

export interface ModifierCategorieConservationData extends Partial<CategorieConservationData> {
  actif?: boolean;
  // Répercute la nouvelle DUA / le nouveau sort sur les documents déjà classés
  // dans cette catégorie (sinon ils gardent la copie prise au classement).
  appliquerAuxDocuments?: boolean;
}

export interface ParametrageDossierData {
  categorieIds: string[];
  categorieParDefautId?: string | null;
}

export interface LienDossierCategorie {
  dossierId: string;
  categorieId: string;
  parDefaut: boolean;
}

export interface CategoriesEffectives {
  // Dossier qui porte le paramétrage (lui-même ou l'ancêtre le plus proche), null si aucun.
  dossierSourceId: string | null;
  categorieIds: string[];
  categorieParDefautId: string | null;
}

export type PatchConservation = Partial<
  Pick<
    Document,
    'categorieConservationId' | 'duaType' | 'duaAnnees' | 'sortFinal' | 'dateFinValidite' | 'alertePreavisLe' | 'alerteEchueLe'
  >
>;

export const CLE_PREAVIS_ALERTE = 'ged_alerte_dua_mois';
const PREAVIS_PAR_DEFAUT = 3;

// Tableau de gestion des archives : référentiel des catégories (DUA, sort
// final), paramétrage des rubriques du plan de classement et application
// d'une catégorie à un document. L'échéance elle-même est une colonne générée
// (documents.date_echeance_dua) : ce service ne fait que poser ses entrées.
@Injectable()
export class GedConservationService {
  constructor(
    @InjectRepository(GedCategorieConservation) private readonly categories: Repository<GedCategorieConservation>,
    @InjectRepository(GedDossierCategorieConservation)
    private readonly liens: Repository<GedDossierCategorieConservation>,
    @InjectRepository(GedDossier) private readonly dossiers: Repository<GedDossier>,
    @InjectRepository(Document) private readonly documents: Repository<Document>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  // --- Référentiel ---

  findAll(organisationId: string): Promise<GedCategorieConservation[]> {
    return this.categories.find({ where: { organisationId }, order: { ordre: 'ASC', code: 'ASC' } });
  }

  async findOne(id: string, organisationId: string): Promise<GedCategorieConservation> {
    const categorie = await this.categories.findOneBy({ id, organisationId });
    if (!categorie) throw new NotFoundException('Catégorie du tableau de gestion introuvable');
    return categorie;
  }

  async create(organisationId: string, data: CategorieConservationData): Promise<GedCategorieConservation> {
    const dua = this.normaliserDua(data.typeDua, data.duaAnnees ?? null);
    try {
      return await this.categories.save(
        this.categories.create({
          organisationId,
          code: data.code.trim(),
          libelle: data.libelle.trim(),
          serie: data.serie ?? null,
          contenu: data.contenu ?? null,
          sousSeries: data.sousSeries ?? null,
          ...dua,
          pointDepart: data.pointDepart ?? null,
          sortFinal: data.sortFinal,
          observations: data.observations ?? null,
          ordre: data.ordre ?? 0,
        }),
      );
    } catch (err) {
      throw this.traduireErreurCode(err, data.code);
    }
  }

  async update(id: string, organisationId: string, data: ModifierCategorieConservationData): Promise<GedCategorieConservation> {
    const categorie = await this.findOne(id, organisationId);
    const { appliquerAuxDocuments, ...patch } = data;
    const typeDua = patch.typeDua ?? categorie.typeDua;
    const duaAnnees = patch.duaAnnees !== undefined ? patch.duaAnnees : typeDua === 'validite' ? null : categorie.duaAnnees;
    const dua = this.normaliserDua(typeDua, duaAnnees);

    await this.dataSource.transaction(async (manager) => {
      try {
        await manager.update(GedCategorieConservation, id, {
          ...patch,
          code: patch.code?.trim() ?? categorie.code,
          libelle: patch.libelle?.trim() ?? categorie.libelle,
          ...dua,
        });
      } catch (err) {
        throw this.traduireErreurCode(err, patch.code);
      }
      if (appliquerAuxDocuments) {
        const sortFinal = patch.sortFinal ?? categorie.sortFinal;
        await manager.query(
          `update documents
             set dua_type = $2, dua_annees = $3, sort_final = $4,
                 date_fin_validite = case when $2 = 'validite' then date_fin_validite else null end,
                 alerte_preavis_le = null, alerte_echue_le = null
           where categorie_conservation_id = $1 and statut_conservation = 'actif'`,
          [id, dua.typeDua, dua.duaAnnees, sortFinal],
        );
      }
    });
    return this.findOne(id, organisationId);
  }

  // Une catégorie déjà appliquée à des documents n'est pas supprimable : on la désactive.
  async remove(id: string, organisationId: string): Promise<void> {
    await this.findOne(id, organisationId);
    const utilisee = await this.documents.count({ where: { categorieConservationId: id } });
    if (utilisee > 0) {
      throw new ConflictException(
        `Cette catégorie est appliquée à ${utilisee} document(s) : désactivez-la plutôt que de la supprimer`,
      );
    }
    await this.categories.delete(id);
  }

  // --- Paramétrage du préavis d'alerte ---

  async lirePreavisMois(organisationId: string, manager?: EntityManager): Promise<number> {
    const m = manager ?? this.dataSource.manager;
    const rows: Array<{ valeur: { mois?: unknown } }> = await m.query(
      'select valeur from parametres_organisation where organisation_id = $1 and cle = $2',
      [organisationId, CLE_PREAVIS_ALERTE],
    );
    const mois = Number(rows[0]?.valeur?.mois);
    return Number.isInteger(mois) && mois > 0 ? mois : PREAVIS_PAR_DEFAUT;
  }

  async modifierPreavisMois(organisationId: string, mois: number): Promise<number> {
    if (!Number.isInteger(mois) || mois < 1 || mois > 60) {
      throw new BadRequestException('Le préavis doit être un nombre entier de mois entre 1 et 60');
    }
    await this.dataSource.query(
      `insert into parametres_organisation (organisation_id, cle, valeur, description)
       values ($1, $2, $3::jsonb, 'GED : préavis (en mois) des alertes d''échéance de DUA envoyées à l''archiviste')
       on conflict (organisation_id, cle) do update set valeur = excluded.valeur, updated_at = now()`,
      [organisationId, CLE_PREAVIS_ALERTE, JSON.stringify({ mois })],
    );
    // Les documents déjà signalés au titre du préavis restent signalés ; ceux
    // qui entrent dans la nouvelle fenêtre seront pris au prochain passage.
    return mois;
  }

  // --- Paramétrage des rubriques du plan de classement ---

  async listerLiens(organisationId: string): Promise<LienDossierCategorie[]> {
    const rows: Array<{ dossier_id: string; categorie_id: string; par_defaut: boolean }> = await this.dataSource.query(
      `select l.dossier_id, l.categorie_id, l.par_defaut
       from ged_dossier_categories_conservation l
       join ged_dossiers d on d.id = l.dossier_id
       where d.organisation_id = $1`,
      [organisationId],
    );
    return rows.map((r) => ({ dossierId: r.dossier_id, categorieId: r.categorie_id, parDefaut: r.par_defaut }));
  }

  // Remplace le paramétrage propre d'une rubrique (liste vide = la rubrique
  // hérite de nouveau de son parent). Les documents déjà rangés sous cette
  // rubrique sans catégorie reçoivent la catégorie par défaut (reprise de
  // l'existant) ; ceux qui ont déjà une catégorie ne sont pas touchés.
  async parametrerDossier(
    dossierId: string,
    organisationId: string,
    data: ParametrageDossierData,
  ): Promise<{ categoriesEffectives: CategoriesEffectives; documentsMisAJour: number }> {
    const dossier = await this.dossiers.findOneBy({ id: dossierId, organisationId });
    if (!dossier) throw new NotFoundException('Dossier introuvable');

    const categorieIds = [...new Set(data.categorieIds)];
    const parDefautId = data.categorieParDefautId ?? (categorieIds.length === 1 ? categorieIds[0] : null);
    if (parDefautId && !categorieIds.includes(parDefautId)) {
      throw new BadRequestException('La catégorie par défaut doit faire partie des catégories autorisées');
    }
    if (categorieIds.length > 0) {
      const trouvees = await this.categories.count({ where: { id: In(categorieIds), organisationId } });
      if (trouvees !== categorieIds.length) throw new BadRequestException('Catégorie du tableau de gestion inconnue');
    }

    let documentsMisAJour = 0;
    await this.dataSource.transaction(async (manager) => {
      await manager.delete(GedDossierCategorieConservation, { dossierId });
      if (categorieIds.length > 0) {
        await manager.insert(
          GedDossierCategorieConservation,
          categorieIds.map((categorieId) => ({ dossierId, categorieId, parDefaut: categorieId === parDefautId })),
        );
      }
      const effectives = await this.categoriesEffectives(dossierId, manager);
      if (effectives.categorieParDefautId && effectives.dossierSourceId) {
        documentsMisAJour = await this.appliquerParDefautAuSousArbre(
          effectives.dossierSourceId,
          effectives.categorieParDefautId,
          manager,
        );
      }
    });

    return { categoriesEffectives: await this.categoriesEffectives(dossierId), documentsMisAJour };
  }

  // Remonte l'arborescence jusqu'au premier dossier (lui-même compris) qui a un paramétrage propre.
  async categoriesEffectives(dossierId: string | null, manager?: EntityManager): Promise<CategoriesEffectives> {
    if (!dossierId) return { dossierSourceId: null, categorieIds: [], categorieParDefautId: null };
    const m = manager ?? this.dataSource.manager;
    const rows: Array<{ dossier_id: string; categorie_id: string; par_defaut: boolean }> = await m.query(
      `with recursive ancetres as (
         select id, parent_dossier_id, 0 as profondeur from ged_dossiers where id = $1
         union all
         select d.id, d.parent_dossier_id, a.profondeur + 1
         from ged_dossiers d join ancetres a on d.id = a.parent_dossier_id
         where a.profondeur < 50
       ),
       source as (
         select a.id from ancetres a
         where exists (select 1 from ged_dossier_categories_conservation l where l.dossier_id = a.id)
         order by a.profondeur limit 1
       )
       select l.dossier_id, l.categorie_id, l.par_defaut
       from ged_dossier_categories_conservation l join source s on s.id = l.dossier_id`,
      [dossierId],
    );
    if (rows.length === 0) return { dossierSourceId: null, categorieIds: [], categorieParDefautId: null };
    return {
      dossierSourceId: rows[0].dossier_id,
      categorieIds: rows.map((r) => r.categorie_id),
      categorieParDefautId: rows.find((r) => r.par_defaut)?.categorie_id ?? null,
    };
  }

  // Documents actifs sans catégorie rangés dans `dossierSourceId` ou dans un
  // sous-dossier qui en hérite (on s'arrête aux sous-dossiers paramétrés).
  private async appliquerParDefautAuSousArbre(
    dossierSourceId: string,
    categorieId: string,
    manager: EntityManager,
  ): Promise<number> {
    const resultat: [unknown[], number] = await manager.query(
      `with recursive heritiers as (
         select id from ged_dossiers where id = $1
         union all
         select d.id from ged_dossiers d join heritiers h on d.parent_dossier_id = h.id
         where not exists (select 1 from ged_dossier_categories_conservation l where l.dossier_id = d.id)
       )
       update documents doc
          set categorie_conservation_id = c.id, dua_type = c.type_dua, dua_annees = c.dua_annees,
              sort_final = c.sort_final, alerte_preavis_le = null, alerte_echue_le = null
         from ged_categories_conservation c
        where c.id = $2
          and doc.dossier_id in (select id from heritiers)
          and doc.categorie_conservation_id is null
          and doc.supprime_le is null
          and doc.statut_conservation = 'actif'`,
      [dossierSourceId, categorieId],
    );
    return Array.isArray(resultat) ? Number(resultat[1] ?? 0) : 0;
  }

  // --- Application à un versement (classement par l'archiviste, v8.6.4) ---

  // Applique à tous les documents du versement, rangés dans `dossierId`, la
  // catégorie demandée (qui doit être autorisée pour la rubrique) ou, à
  // défaut, la catégorie par défaut de la rubrique. Sans catégorie résolue,
  // les documents gardent celle qu'ils avaient. Renvoie la catégorie appliquée.
  async appliquerAuVersement(
    manager: EntityManager,
    versementId: string,
    dossierId: string,
    organisationId: string,
    categorieDemandeeId: string | null | undefined,
  ): Promise<string | null> {
    const effectives = await this.categoriesEffectives(dossierId, manager);
    let categorieId = effectives.categorieParDefautId;
    if (categorieDemandeeId) {
      if (effectives.categorieIds.length > 0 && !effectives.categorieIds.includes(categorieDemandeeId)) {
        throw new BadRequestException("Cette catégorie n'est pas autorisée pour l'emplacement choisi");
      }
      categorieId = categorieDemandeeId;
    }
    if (!categorieId) return null;

    const categorie = await manager.findOneBy(GedCategorieConservation, { id: categorieId, organisationId });
    if (!categorie) throw new BadRequestException('Catégorie du tableau de gestion inconnue');
    if (!categorie.actif) throw new BadRequestException('Cette catégorie du tableau de gestion est désactivée');

    await manager.query(
      `update documents
          set categorie_conservation_id = $2, dua_type = $3, dua_annees = $4, sort_final = $5,
              date_fin_validite = case when $3 = 'validite' then date_fin_validite else null end,
              alerte_preavis_le = null, alerte_echue_le = null
        where versement_id = $1 and supprime_le is null
          and categorie_conservation_id is distinct from $2`,
      [versementId, categorie.id, categorie.typeDua, categorie.duaAnnees, categorie.sortFinal],
    );
    return categorie.id;
  }

  // --- Application à un document (classement / modification) ---

  // Choisit la catégorie (explicite, sinon défaut de la rubrique, sinon celle
  // déjà portée par le document si elle reste autorisée) et pose la copie de
  // la DUA et du sort final. Renvoie le patch à appliquer au document.
  async resoudrePourDocument(
    document: Pick<Document, 'organisationId' | 'categorieConservationId' | 'dateDocument' | 'dateFinValidite'>,
    dossierId: string | null,
    categorieDemandeeId: string | null | undefined,
  ): Promise<PatchConservation> {
    const effectives = await this.categoriesEffectives(dossierId);
    const autorisees = effectives.categorieIds;

    let categorieId: string | null;
    if (categorieDemandeeId) {
      if (autorisees.length > 0 && !autorisees.includes(categorieDemandeeId)) {
        throw new BadRequestException("Cette catégorie n'est pas autorisée pour la rubrique choisie");
      }
      categorieId = categorieDemandeeId;
    } else if (document.categorieConservationId && (autorisees.length === 0 || autorisees.includes(document.categorieConservationId))) {
      categorieId = document.categorieConservationId;
    } else {
      categorieId = effectives.categorieParDefautId;
    }

    if (!categorieId) {
      return {
        categorieConservationId: null,
        duaType: null,
        duaAnnees: null,
        sortFinal: null,
        dateFinValidite: null,
        ...(document.categorieConservationId ? { alertePreavisLe: null, alerteEchueLe: null } : {}),
      };
    }

    const categorie = await this.findOne(categorieId, document.organisationId);
    if (!categorie.actif && categorieId !== document.categorieConservationId) {
      throw new BadRequestException('Cette catégorie du tableau de gestion est désactivée');
    }
    const inchangee = categorieId === document.categorieConservationId;
    // Si la catégorie ne change pas, on garde la copie prise au classement initial.
    if (inchangee) return {};
    return {
      categorieConservationId: categorie.id,
      duaType: categorie.typeDua,
      duaAnnees: categorie.duaAnnees,
      sortFinal: categorie.sortFinal,
      dateFinValidite: categorie.typeDua === 'validite' ? document.dateFinValidite : null,
      alertePreavisLe: null,
      alerteEchueLe: null,
    };
  }

  // --- Utilitaires ---

  private normaliserDua(typeDua: TypeDua, duaAnnees: number | null): { typeDua: TypeDua; duaAnnees: number | null } {
    if (typeDua === 'validite') return { typeDua, duaAnnees: null };
    if (typeDua !== 'duree') throw new BadRequestException('Type de DUA inconnu');
    if (!Number.isInteger(duaAnnees) || (duaAnnees as number) < 1) {
      throw new BadRequestException('Une DUA en durée doit être un nombre entier d’années (au moins 1)');
    }
    return { typeDua, duaAnnees };
  }

  private traduireErreurCode(err: unknown, code?: string): unknown {
    if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === '23505') {
      return new ConflictException(`Le code '${code}' est déjà utilisé dans le tableau de gestion`);
    }
    return err;
  }
}
