import { MigrationInterface, QueryRunner } from 'typeorm';

// DGIRD : reprise de l'ancien tableau de gestion (catégories de conservation
// rattachées aux rubriques) dans les règles des trois âges du plan, avant que
// la migration RetraitTableauGestion ne supprime les catégories.
//
// Pour chaque rubrique rattachée à des catégories, on reprend sa catégorie par
// défaut, ou la seule catégorie rattachée. Ses sous-rubriques en héritent.
//  - âge courant = DUA de la catégorie, âge intermédiaire = 0 : l'échéance du
//    sort final reste celle de l'ancien calcul (répartition à revoir par
//    l'archiviste, signalée dans les observations de la rubrique) ;
//    catégorie « validité » : 0 + 0 à partir de la fin de validité ;
//  - point de départ : clôture du dossier → clôture ; fin de l'année, de
//    l'exercice ou de la période couverte → fin d'année ; fin de validité →
//    fin de validité ; date de naissance de l'agent → départ de l'agent ;
//    autres (mise hors service, notification ou réception définitive) →
//    clôture (date saisie sur le document) ;
//  - sort final : V (versement) → C (conservation), T → T, D → D.
// Une rubrique rattachée à plusieurs catégories sans défaut ne reçoit pas de
// règle : les catégories candidates sont notées dans ses observations.
//
// Les documents déjà classés, dont l'ancienne échéance partait de la date du
// document, gardent ce départ (date de départ saisie = date du document)
// quand la nouvelle règle attend une date saisie (clôture, départ de l'agent).
// Sans effet si l'ancien tableau de gestion n'existe pas.
export class RepriseTableauGestionDgird1797150000000 implements MigrationInterface {
  name = 'RepriseTableauGestionDgird1797150000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const [{ existe }] = await queryRunner.query(
      `SELECT to_regclass('public.ged_dossier_categories_conservation') IS NOT NULL AS existe`,
    );
    if (!existe) return;

    await queryRunner.query(`
      CREATE TEMP TABLE _reprise_categories AS
      WITH liens AS (
        SELECT dc.dossier_id, dc.par_defaut, c.*,
               count(*) OVER (PARTITION BY dc.dossier_id) AS nb,
               bool_or(dc.par_defaut) OVER (PARTITION BY dc.dossier_id) AS a_defaut
          FROM ged_dossier_categories_conservation dc
          JOIN ged_categories_conservation c ON c.id = dc.categorie_id
      )
      SELECT DISTINCT ON (dossier_id) dossier_id, code, libelle, type_dua, dua_annees,
             point_depart, sort_final, observations
        FROM liens
       WHERE par_defaut OR (nb = 1 AND NOT a_defaut)
       ORDER BY dossier_id, par_defaut DESC
    `);

    await queryRunner.query(`
      UPDATE ged_dossiers g SET
        age_courant = CASE WHEN r.type_dua = 'duree' THEN r.dua_annees ELSE 0 END,
        age_intermediaire = 0,
        point_depart = CASE
          WHEN r.type_dua = 'validite' OR r.point_depart ILIKE 'fin de validit%' THEN 'fin_validite'
          WHEN r.point_depart ILIKE 'cl_ture%' THEN 'cloture'
          WHEN r.point_depart ILIKE 'fin de l%ann%' OR r.point_depart ILIKE 'fin de l%exercice%'
            OR r.point_depart ILIKE 'fin de la p_riode%' THEN 'fin_annee'
          WHEN r.point_depart ILIKE '%agent%' THEN 'depart_agent'
          ELSE 'cloture'
        END,
        sort_final = CASE r.sort_final WHEN 'V' THEN 'C' ELSE r.sort_final END,
        observations = concat_ws(E'\\n',
          nullif(g.observations, ''),
          format('Règle reprise de la catégorie %s (%s) : %s à partir de « %s », sort %s. '
                 || 'Répartir si besoin entre âge courant et âge intermédiaire.',
                 r.code, r.libelle,
                 CASE WHEN r.type_dua = 'duree' THEN r.dua_annees || ' ans' ELSE 'validité' END,
                 coalesce(r.point_depart, 'fin de validité'), r.sort_final),
          nullif(r.observations, '')),
        updated_at = now()
        FROM _reprise_categories r
       WHERE g.id = r.dossier_id AND g.age_courant IS NULL
    `);

    await queryRunner.query(`
      UPDATE ged_dossiers g SET
        observations = concat_ws(E'\\n', nullif(g.observations, ''),
          'Catégories de l''ancien tableau de gestion, aucune par défaut : ' || x.codes || '. Règle à choisir.'),
        updated_at = now()
        FROM (
          SELECT dc.dossier_id, string_agg(c.code, ', ' ORDER BY c.code) AS codes
            FROM ged_dossier_categories_conservation dc
            JOIN ged_categories_conservation c ON c.id = dc.categorie_id
           GROUP BY dc.dossier_id
          HAVING count(*) > 1 AND NOT bool_or(dc.par_defaut)
        ) x
       WHERE g.id = x.dossier_id AND g.age_courant IS NULL
    `);
    await queryRunner.query(`DROP TABLE _reprise_categories`);

    // Documents déjà classés : l'ancienne échéance partait de la date du document.
    await queryRunner.query(`
      WITH RECURSIVE ancetres AS (
        SELECT d.id AS document_id, g.id, g.parent_dossier_id, 0 AS profondeur
          FROM documents d JOIN ged_dossiers g ON g.id = d.dossier_id
         WHERE d.statut_conservation = 'actif' AND d.date_depart_saisie IS NULL
        UNION ALL
        SELECT a.document_id, g.id, g.parent_dossier_id, a.profondeur + 1
          FROM ancetres a JOIN ged_dossiers g ON g.id = a.parent_dossier_id
         WHERE a.profondeur < 50
      ),
      regles AS (
        SELECT DISTINCT ON (a.document_id) a.document_id, g.point_depart
          FROM ancetres a JOIN ged_dossiers g ON g.id = a.id
         WHERE g.age_courant IS NOT NULL
         ORDER BY a.document_id, a.profondeur
      )
      UPDATE documents d SET date_depart_saisie = d.date_document
        FROM regles r
       WHERE d.id = r.document_id AND r.point_depart IN ('cloture', 'depart_agent')
    `);
  }

  public async down(): Promise<void> {
    // Rien : l'ancien tableau de gestion est supprimé par RetraitTableauGestion.
  }
}
