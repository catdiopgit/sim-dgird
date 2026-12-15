import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { POINTS_DEPART, SORTS_FINAUX_PLAN, type PointDepart, type SortFinalPlan } from './entities/ged-dossier.entity';
import { GedAccesService } from './ged-acces.service';

// Ligne du classeur telle que l'écran la lit (valeurs brutes des cellules).
export interface LignePlanBrute {
  ligne?: number;
  code?: unknown;
  niveau?: unknown;
  intitule?: unknown;
  exemples?: unknown;
  serviceProducteur?: unknown;
  ageCourant?: unknown;
  ageIntermediaire?: unknown;
  pointDepart?: unknown;
  sortFinal?: unknown;
  observations?: unknown;
}

export interface RegleTroisAges {
  ageCourant: number;
  ageIntermediaire: number;
  pointDepart: PointDepart;
  sortFinal: SortFinalPlan;
}

interface LignePlan {
  ligne: number;
  code: string;
  rang: number;
  intitule: string;
  exemples: string | null;
  serviceProducteur: string | null;
  regle: RegleTroisAges | null;
  observations: string | null;
  parentCode: string | null;
  ordre: number;
}

export interface AnomalieImport {
  ligne: number | null;
  message: string;
}

export interface ResumeImport {
  nbLignes: number;
  nbCrees: number;
  nbModifies: number;
  nbSupprimes: number;
}

export interface ResultatVerification {
  anomalies: AnomalieImport[];
  resume: ResumeImport;
}

export interface ImportPlan {
  id: string;
  importeLe: Date;
  importePar: string | null;
  nomFichier: string;
  nbLignes: number;
  nbCrees: number;
  nbModifies: number;
  nbSupprimes: number;
}

interface DossierExistant {
  id: string;
  code: string;
  parent_dossier_id: string | null;
  supprime: boolean;
  utilise: boolean;
}

interface Plan {
  lignes: LignePlan[];
  anomalies: AnomalieImport[];
  aCreer: LignePlan[];
  aModifier: Array<{ ligne: LignePlan; existant: DossierExistant }>;
  aSupprimer: DossierExistant[];
}

const MAX_LIGNES = 5000;

// Rang des niveaux : une ligne a pour parent la ligne précédente de rang
// inférieur (une rubrique peut donc suivre directement une série).
const RANGS: Record<string, number> = { serie: 1, 'sous-serie': 2, rubrique: 3, 'sous-rubrique': 4 };

export const LIBELLES_POINT_DEPART: Record<PointDepart, string> = {
  date_document: 'Date du document',
  fin_annee: "Fin d'année",
  cloture: 'Clôture du dossier',
  fin_validite: 'Fin de validité',
  depart_agent: "Départ de l'agent",
};

function normaliser(v: unknown): string {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function texte(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const t = String(v).replace(/\s+/g, ' ').trim();
  return t === '' ? null : t;
}

const POINTS_PAR_LIBELLE = new Map<string, PointDepart>(
  POINTS_DEPART.flatMap((p) => [
    [normaliser(LIBELLES_POINT_DEPART[p]), p],
    [normaliser(p), p],
  ]),
);

// Refonte GED, lot 1 : le plan de classement et ses règles de conservation se
// chargent depuis un classeur Excel (lu par l'écran, envoyé ligne par ligne).
// L'import synchronise le plan sur le fichier, code par code : il crée,
// modifie et supprime des rubriques. Il est refusé tant qu'il reste une
// anomalie, s'il supprime ou déplace une rubrique déjà utilisée (documents
// classés, versements), et il est réservé à l'administrateur.
@Injectable()
export class GedPlanService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly acces: GedAccesService,
  ) {}

  async verifier(lignes: LignePlanBrute[], user: AuthenticatedUser): Promise<ResultatVerification> {
    await this.assertImport(user);
    const plan = await this.preparer(this.dataSource.manager, lignes, user.organisationId);
    return { anomalies: plan.anomalies, resume: this.resume(plan) };
  }

  async importer(nomFichier: string, lignes: LignePlanBrute[], user: AuthenticatedUser): Promise<ResultatVerification> {
    await this.assertImport(user);
    const nom = texte(nomFichier) ?? 'plan.xlsx';
    return this.dataSource.transaction(async (m) => {
      // Un seul import à la fois par organisation.
      await m.query('select pg_advisory_xact_lock(hashtext($1))', [`ged-plan-import:${user.organisationId}`]);
      const plan = await this.preparer(m, lignes, user.organisationId);
      if (plan.anomalies.length > 0) return { anomalies: plan.anomalies, resume: this.resume(plan) };

      const idParCode = new Map<string, string>();
      const modifies = new Map(plan.aModifier.map((x) => [x.ligne.code.toLowerCase(), x.existant]));
      // Ordre du fichier : un parent est toujours traité avant ses enfants, et
      // parent_dossier_id est toujours réécrit pour que le chemin suive.
      for (const l of plan.lignes) {
        const parentId = l.parentCode ? (idParCode.get(l.parentCode.toLowerCase()) ?? null) : null;
        const valeurs = [
          l.code,
          l.intitule,
          parentId,
          l.ordre,
          l.exemples,
          l.serviceProducteur,
          l.regle?.ageCourant ?? null,
          l.regle?.ageIntermediaire ?? null,
          l.regle?.pointDepart ?? null,
          l.regle?.sortFinal ?? null,
          l.observations,
        ];
        const existant = modifies.get(l.code.toLowerCase());
        if (existant) {
          await m.query(
            `update ged_dossiers
                set code = case when $13 then code else $2 end, libelle = $3, parent_dossier_id = $4, ordre = $5,
                    exemples = $6, service_producteur = $7, age_courant = $8, age_intermediaire = $9,
                    point_depart = $10, sort_final = $11, observations = $12, actif = true, supprime_le = null
              where id = $1`,
            [existant.id, ...valeurs, existant.utilise],
          );
          idParCode.set(l.code.toLowerCase(), existant.id);
        } else {
          const rows: Array<{ id: string }> = await m.query(
            `insert into ged_dossiers (organisation_id, code, libelle, parent_dossier_id, ordre, exemples, service_producteur,
                                       age_courant, age_intermediaire, point_depart, sort_final, observations, created_by)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
            [user.organisationId, ...valeurs, user.id],
          );
          idParCode.set(l.code.toLowerCase(), rows[0].id);
        }
      }
      // Rubriques absentes du fichier (jamais utilisées) : les plus profondes d'abord.
      const ids = plan.aSupprimer.map((d) => d.id);
      if (ids.length > 0) {
        await m.query('update ged_versements set dossier_cible_id = null where dossier_cible_id = any($1::uuid[])', [ids]);
        await m.query('update documents set dossier_id = null where dossier_id = any($1::uuid[])', [ids]);
        const restants = new Set(ids);
        for (let i = 0; i < 30 && restants.size > 0; i++) {
          // Pour un DELETE … RETURNING, le pilote renvoie [lignes, nombre].
          const resultat: unknown = await m.query(
            `delete from ged_dossiers g where g.id = any($1::uuid[])
               and not exists (select 1 from ged_dossiers e where e.parent_dossier_id = g.id)
             returning g.id`,
            [[...restants]],
          );
          const feuilles = (
            Array.isArray(resultat) && Array.isArray(resultat[0]) ? resultat[0] : resultat
          ) as Array<{ id: string }>;
          if (feuilles.length === 0) break;
          for (const f of feuilles) restants.delete(f.id);
        }
        if (restants.size > 0) throw new BadRequestException('Suppression des rubriques absentes du fichier impossible');
      }

      const resume = this.resume(plan);
      await m.query(
        `insert into ged_plan_imports (organisation_id, importe_par, nom_fichier, nb_lignes, nb_crees, nb_modifies, nb_supprimes)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [user.organisationId, user.id, nom, resume.nbLignes, resume.nbCrees, resume.nbModifies, resume.nbSupprimes],
      );
      return { anomalies: [], resume };
    });
  }

  // Refonte GED, lot 2 : documents dont les échéances suivent la règle de
  // cette rubrique (ou la suivraient si on lui en donnait une) : son sous-arbre,
  // sans les branches qui portent leur propre règle. Les documents actifs sont
  // recalculés ; ceux dont le sort final est appliqué restent figés.
  async impactRegle(dossierId: string, user: AuthenticatedUser): Promise<{ actifs: number; figes: number }> {
    const rows: Array<{ actifs: string; figes: string }> = await this.dataSource.query(
      `with recursive sous as (
         select id, 0 as profondeur from ged_dossiers where id = $1 and organisation_id = $2
         union all
         select g.id, s.profondeur + 1 from ged_dossiers g join sous s on g.parent_dossier_id = s.id
          where g.age_courant is null and s.profondeur < 50
       )
       select count(*) filter (where d.statut_conservation = 'actif') as actifs,
              count(*) filter (where d.statut_conservation <> 'actif') as figes
         from documents d
        where d.dossier_id in (select id from sous) and d.supprime_le is null`,
      [dossierId, user.organisationId],
    );
    return { actifs: Number(rows[0]?.actifs ?? 0), figes: Number(rows[0]?.figes ?? 0) };
  }

  async historique(user: AuthenticatedUser): Promise<ImportPlan[]> {
    const rows: Array<Record<string, unknown>> = await this.dataSource.query(
      `select i.*, coalesce(nullif(trim(coalesce(u.prenom, '') || ' ' || coalesce(u.nom, '')), ''), u.email) as auteur
         from ged_plan_imports i left join utilisateurs u on u.id = i.importe_par
        where i.organisation_id = $1 order by i.importe_le desc limit 20`,
      [user.organisationId],
    );
    return rows.map((r) => ({
      id: r.id as string,
      importeLe: r.importe_le as Date,
      importePar: (r.auteur as string | null) ?? null,
      nomFichier: r.nom_fichier as string,
      nbLignes: r.nb_lignes as number,
      nbCrees: r.nb_crees as number,
      nbModifies: r.nb_modifies as number,
      nbSupprimes: r.nb_supprimes as number,
    }));
  }

  private async assertImport(user: AuthenticatedUser): Promise<void> {
    if (!(await this.acces.peutImporterPlan(user.id))) {
      throw new ForbiddenException("Seul l'administrateur peut importer le plan de classement");
    }
  }

  private resume(plan: Plan): ResumeImport {
    return {
      nbLignes: plan.lignes.length,
      nbCrees: plan.aCreer.length,
      nbModifies: plan.aModifier.length,
      nbSupprimes: plan.aSupprimer.filter((d) => !d.supprime).length,
    };
  }

  // --- Lecture et contrôle du fichier ---

  private lire(brutes: LignePlanBrute[]): { lignes: LignePlan[]; anomalies: AnomalieImport[] } {
    const anomalies: AnomalieImport[] = [];
    const lignes: LignePlan[] = [];
    if (!Array.isArray(brutes) || brutes.length === 0) {
      return { lignes, anomalies: [{ ligne: null, message: 'Le fichier ne contient aucune ligne de plan' }] };
    }
    if (brutes.length > MAX_LIGNES) {
      return { lignes, anomalies: [{ ligne: null, message: `Le fichier dépasse ${MAX_LIGNES} lignes` }] };
    }
    const vus = new Map<string, number>();
    // Pile des derniers codes par rang, pour trouver le parent de chaque ligne.
    const pile: Array<{ rang: number; code: string }> = [];
    const ordreParParent = new Map<string, number>();

    brutes.forEach((b, i) => {
      const n = Number.isInteger(b?.ligne) ? (b.ligne as number) : i + 2;
      const erreurs: string[] = [];
      const code = texte(b?.code);
      const intitule = texte(b?.intitule);
      const niveau = normaliser(b?.niveau);
      const rang = /^\d+$/.test(niveau) ? Number(niveau) : RANGS[niveau];

      if (!code) erreurs.push('code manquant');
      else if (code.length > 40) erreurs.push('code trop long (40 caractères au maximum)');
      else if (vus.has(code.toLowerCase())) erreurs.push(`code « ${code} » déjà présent ligne ${vus.get(code.toLowerCase())}`);
      if (!intitule) erreurs.push('intitulé manquant');
      if (!rang || rang < 1 || rang > 10) erreurs.push(`niveau « ${texte(b?.niveau) ?? ''} » inconnu (Série, Sous-série, Rubrique)`);

      const regle = this.lireRegle(b, erreurs);

      let parentCode: string | null = null;
      if (rang) {
        while (pile.length > 0 && pile[pile.length - 1].rang >= rang) pile.pop();
        parentCode = pile[pile.length - 1]?.code ?? null;
        if (rang > 1 && !parentCode) erreurs.push('ligne sans série au-dessus');
      }

      if (code) vus.set(code.toLowerCase(), n);
      if (erreurs.length > 0) {
        anomalies.push({ ligne: n, message: `${code ? `${code} : ` : ''}${erreurs.join(' ; ')}` });
        return;
      }
      pile.push({ rang, code: code! });
      const cleParent = parentCode?.toLowerCase() ?? '';
      const ordre = (ordreParParent.get(cleParent) ?? 0) + 10;
      ordreParParent.set(cleParent, ordre);
      lignes.push({
        ligne: n,
        code: code!,
        rang,
        intitule: intitule!,
        exemples: texte(b.exemples),
        serviceProducteur: texte(b.serviceProducteur),
        regle,
        observations: texte(b.observations),
        parentCode,
        ordre,
      });
    });
    return { lignes, anomalies };
  }

  private lireRegle(b: LignePlanBrute, erreurs: string[]): RegleTroisAges | null {
    const champs = [b?.ageCourant, b?.ageIntermediaire, b?.pointDepart, b?.sortFinal].map((v) => texte(v));
    if (champs.every((v) => v === null)) return null;
    if (champs.some((v) => v === null)) {
      erreurs.push('règle incomplète (âge courant, âge intermédiaire, point de départ et sort final vont ensemble)');
      return null;
    }
    const duree = (v: unknown, nom: string): number | null => {
      const x = Number(String(v).replace(',', '.'));
      if (!Number.isInteger(x) || x < 0 || x > 100) {
        erreurs.push(`${nom} « ${texte(v)} » : nombre entier d'années entre 0 et 100 attendu`);
        return null;
      }
      return x;
    };
    const ageCourant = duree(b.ageCourant, 'âge courant');
    const ageIntermediaire = duree(b.ageIntermediaire, 'âge intermédiaire');
    const pointDepart = POINTS_PAR_LIBELLE.get(normaliser(b.pointDepart)) ?? null;
    if (!pointDepart) erreurs.push(`point de départ « ${texte(b.pointDepart)} » hors liste`);
    const sort = normaliser(b.sortFinal).toUpperCase();
    const sortFinal = (SORTS_FINAUX_PLAN as readonly string[]).includes(sort) ? (sort as SortFinalPlan) : null;
    if (!sortFinal) erreurs.push(`sort final « ${texte(b.sortFinal)} » : C, T ou D attendu`);
    if (ageCourant === null || ageIntermediaire === null || !pointDepart || !sortFinal) return null;
    if (ageCourant + ageIntermediaire === 0 && sortFinal !== 'C') {
      erreurs.push('durée totale nulle : la règle doit être au moins d’un an avant un tri ou une destruction');
      return null;
    }
    return { ageCourant, ageIntermediaire, pointDepart, sortFinal };
  }

  // Confronte le fichier au plan en base : créations, modifications,
  // suppressions, et refus pour les rubriques déjà utilisées.
  private async preparer(m: EntityManager, brutes: LignePlanBrute[], organisationId: string): Promise<Plan> {
    const { lignes, anomalies } = this.lire(brutes);
    const plan: Plan = { lignes, anomalies, aCreer: [], aModifier: [], aSupprimer: [] };
    if (anomalies.length > 0) return plan;

    const existants: DossierExistant[] = await m.query(
      `with recursive sous_arbre as (
         select id as racine_id, id from ged_dossiers where organisation_id = $1
         union all
         select s.racine_id, g.id from ged_dossiers g join sous_arbre s on g.parent_dossier_id = s.id
       ),
       utilises as (
         select distinct s.racine_id from sous_arbre s
         where exists (select 1 from documents d where d.dossier_id = s.id and d.supprime_le is null)
            or exists (select 1 from ged_versements v where v.dossier_cible_id = s.id)
       )
       select g.id, g.code, g.parent_dossier_id, g.supprime_le is not null as supprime,
              exists (select 1 from utilises u where u.racine_id = g.id) as utilise
         from ged_dossiers g where g.organisation_id = $1`,
      [organisationId],
    );
    const parCode = new Map(existants.map((e) => [e.code.toLowerCase(), e]));
    const parId = new Map(existants.map((e) => [e.id, e]));
    const codesFichier = new Set(lignes.map((l) => l.code.toLowerCase()));

    for (const l of lignes) {
      const e = parCode.get(l.code.toLowerCase());
      if (!e) {
        plan.aCreer.push(l);
        continue;
      }
      const parentActuel = e.parent_dossier_id ? (parId.get(e.parent_dossier_id)?.code.toLowerCase() ?? null) : null;
      if (e.utilise && !e.supprime && parentActuel !== (l.parentCode?.toLowerCase() ?? null)) {
        anomalies.push({
          ligne: l.ligne,
          message: `${l.code} : rubrique déjà utilisée, elle ne peut pas changer de parent`,
        });
        continue;
      }
      plan.aModifier.push({ ligne: l, existant: e });
    }

    // Absents du fichier : supprimés s'ils n'ont jamais servi.
    // (Les anciennes lignes mises à la corbeille sont incluses : elles bloqueraient la suppression de leur parent.)
    const absents = existants.filter((e) => !codesFichier.has(e.code.toLowerCase()));
    for (const e of absents) {
      if (e.utilise) {
        anomalies.push({
          ligne: null,
          message: `La rubrique ${e.code} est absente du fichier alors qu'elle est déjà utilisée (documents classés ou versements) : ajoutez-la au fichier`,
        });
      } else plan.aSupprimer.push(e);
    }
    return plan;
  }
}
