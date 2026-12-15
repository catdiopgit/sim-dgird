import { MigrationInterface, QueryRunner } from 'typeorm';

// Refonte GED, lot 2 : les échéances suivent la règle des trois âges du plan.
//
// La règle est lue en direct sur la rubrique du document (ou son plus proche
// parent qui en porte une) : tant que le document est en conservation active,
// toute modification de la règle, du rattachement de la rubrique ou du
// classement du document recalcule ses échéances. Elle n'est figée qu'au
// sort final (statut versé, trié ou détruit).
//
// À partir du point de départ on calcule deux dates :
//   - fin de l'âge courant  = départ + âge courant ;
//   - échéance du sort final = départ + âge courant + âge intermédiaire
//     (colonne date_echeance_dua, déjà lue par l'échéancier et les alertes).
// Points de départ : date du document, 31/12 de son année, ou une date saisie
// sur le document (clôture, fin de validité, départ de l'agent). Sans cette
// date, l'échéance reste en attente (« à renseigner »).
//
// Les documents d'une rubrique sans règle gardent le calcul historique par
// catégorie (durée → date du document + N ans ; validité → date de fin).
export class EcheancesTroisAges1797100000000 implements MigrationInterface {
  name = 'EcheancesTroisAges1797100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "documents" ALTER COLUMN "date_echeance_dua" DROP EXPRESSION`);
    await queryRunner.query(`
      ALTER TABLE "documents"
        ADD COLUMN "date_depart_saisie" date,
        ADD COLUMN "regle_source_id" uuid REFERENCES "ged_dossiers"("id") ON DELETE SET NULL,
        ADD COLUMN "point_depart" text CHECK ("point_depart" IS NULL OR "point_depart" IN
          ('date_document', 'fin_annee', 'cloture', 'fin_validite', 'depart_agent')),
        ADD COLUMN "age_courant" int,
        ADD COLUMN "age_intermediaire" int,
        ADD COLUMN "date_fin_age_courant" date
    `);
    await queryRunner.query(`CREATE INDEX "idx_documents_regle_source" ON "documents" ("regle_source_id")`);

    // Calcul des échéances d'un document (avant écriture).
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION ged_documents_calculer_echeances() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        r_id uuid;
        r_ac int;
        r_ai int;
        r_pd text;
        r_sf text;
        depart date;
        ancienne date;
      BEGIN
        ancienne := CASE WHEN TG_OP = 'UPDATE' THEN OLD.date_echeance_dua END;

        -- Sort final appliqué : la règle et les dates sont figées.
        IF NEW.statut_conservation <> 'actif' THEN
          IF TG_OP = 'UPDATE' THEN
            NEW.date_echeance_dua := OLD.date_echeance_dua;
            NEW.date_fin_age_courant := OLD.date_fin_age_courant;
          END IF;
          RETURN NEW;
        END IF;

        IF NEW.dossier_id IS NOT NULL THEN
          WITH RECURSIVE ancetres AS (
            SELECT id, parent_dossier_id, 0 AS profondeur FROM ged_dossiers WHERE id = NEW.dossier_id
            UNION ALL
            SELECT g.id, g.parent_dossier_id, a.profondeur + 1
              FROM ged_dossiers g JOIN ancetres a ON g.id = a.parent_dossier_id
             WHERE a.profondeur < 50
          )
          SELECT g.id, g.age_courant, g.age_intermediaire, g.point_depart, g.sort_final
            INTO r_id, r_ac, r_ai, r_pd, r_sf
            FROM ancetres a JOIN ged_dossiers g ON g.id = a.id
           WHERE g.age_courant IS NOT NULL
           ORDER BY a.profondeur
           LIMIT 1;
        END IF;

        IF r_id IS NOT NULL THEN
          NEW.regle_source_id := r_id;
          NEW.point_depart := r_pd;
          NEW.age_courant := r_ac;
          NEW.age_intermediaire := r_ai;
          NEW.categorie_conservation_id := NULL;
          NEW.dua_type := 'duree';
          NEW.dua_annees := r_ac + r_ai;
          -- Le plan note C (conservation définitive) ce que l'échéancier appelle V (versement).
          NEW.sort_final := CASE r_sf WHEN 'C' THEN 'V' ELSE r_sf END;
          depart := CASE r_pd
            WHEN 'date_document' THEN NEW.date_document
            WHEN 'fin_annee' THEN make_date(extract(year FROM NEW.date_document)::int, 12, 31)
            ELSE NEW.date_depart_saisie
          END;
          IF depart IS NULL THEN
            NEW.date_fin_age_courant := NULL;
            NEW.date_echeance_dua := NULL;
          ELSE
            NEW.date_fin_age_courant := (depart + make_interval(years => r_ac))::date;
            NEW.date_echeance_dua := (depart + make_interval(years => r_ac + r_ai))::date;
          END IF;
        ELSE
          -- Plus de règle du plan : on retire ce qu'elle avait posé.
          IF NEW.regle_source_id IS NOT NULL AND NEW.categorie_conservation_id IS NULL THEN
            NEW.dua_type := NULL;
            NEW.dua_annees := NULL;
            NEW.sort_final := NULL;
          END IF;
          NEW.regle_source_id := NULL;
          NEW.point_depart := NULL;
          NEW.age_courant := NULL;
          NEW.age_intermediaire := NULL;
          NEW.date_fin_age_courant := NULL;
          NEW.date_echeance_dua := CASE
            WHEN NEW.dua_type = 'duree' AND NEW.dua_annees IS NOT NULL
              THEN (NEW.date_document + make_interval(years => NEW.dua_annees))::date
            WHEN NEW.dua_type = 'validite' THEN NEW.date_fin_validite
          END;
        END IF;

        IF TG_OP = 'UPDATE' AND NEW.date_echeance_dua IS DISTINCT FROM ancienne THEN
          NEW.alerte_preavis_le := NULL;
          NEW.alerte_echue_le := NULL;
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "trg_documents_echeances"
        BEFORE INSERT OR UPDATE OF "dossier_id", "date_document", "date_depart_saisie", "date_fin_validite",
          "dua_type", "dua_annees", "sort_final", "categorie_conservation_id", "statut_conservation"
        ON "documents"
        FOR EACH ROW EXECUTE FUNCTION ged_documents_calculer_echeances()
    `);

    // Règle ou rattachement d'une rubrique modifié : recalcul des documents
    // actifs de son sous-arbre (le trigger ci-dessus relit la règle).
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION ged_dossiers_propager_regle() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.age_courant IS NOT DISTINCT FROM OLD.age_courant
           AND NEW.age_intermediaire IS NOT DISTINCT FROM OLD.age_intermediaire
           AND NEW.point_depart IS NOT DISTINCT FROM OLD.point_depart
           AND NEW.sort_final IS NOT DISTINCT FROM OLD.sort_final
           AND NEW.parent_dossier_id IS NOT DISTINCT FROM OLD.parent_dossier_id THEN
          RETURN NULL;
        END IF;
        WITH RECURSIVE sous AS (
          SELECT id, 0 AS profondeur FROM ged_dossiers WHERE id = NEW.id
          UNION ALL
          SELECT g.id, s.profondeur + 1 FROM ged_dossiers g JOIN sous s ON g.parent_dossier_id = s.id
           WHERE s.profondeur < 50
        )
        UPDATE documents SET dossier_id = dossier_id
         WHERE dossier_id IN (SELECT id FROM sous)
           AND statut_conservation = 'actif'
           AND supprime_le IS NULL;
        RETURN NULL;
      END;
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "trg_ged_dossiers_propager_regle"
        AFTER UPDATE OF "age_courant", "age_intermediaire", "point_depart", "sort_final", "parent_dossier_id"
        ON "ged_dossiers"
        FOR EACH ROW EXECUTE FUNCTION ged_dossiers_propager_regle()
    `);

    // Rattrapage : tous les documents actifs (classés ou non) ; les documents
    // déjà traités gardent leur échéance d'origine (colonne restée en place).
    await queryRunner.query(`UPDATE "documents" SET "dossier_id" = "dossier_id" WHERE "statut_conservation" = 'actif'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER IF EXISTS "trg_ged_dossiers_propager_regle" ON "ged_dossiers"`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS ged_dossiers_propager_regle()`);
    await queryRunner.query(`DROP TRIGGER IF EXISTS "trg_documents_echeances" ON "documents"`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS ged_documents_calculer_echeances()`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_documents_regle_source"`);
    await queryRunner.query(`
      ALTER TABLE "documents"
        DROP COLUMN IF EXISTS "date_fin_age_courant",
        DROP COLUMN IF EXISTS "age_intermediaire",
        DROP COLUMN IF EXISTS "age_courant",
        DROP COLUMN IF EXISTS "point_depart",
        DROP COLUMN IF EXISTS "regle_source_id",
        DROP COLUMN IF EXISTS "date_depart_saisie"
    `);
    // Retour à la colonne générée (calcul historique par catégorie).
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_documents_echeance_dua"`);
    await queryRunner.query(`ALTER TABLE "documents" DROP COLUMN "date_echeance_dua"`);
    await queryRunner.query(`
      ALTER TABLE "documents" ADD COLUMN "date_echeance_dua" date GENERATED ALWAYS AS (
        CASE
          WHEN "dua_type" = 'duree' AND "dua_annees" IS NOT NULL
            THEN ("date_document" + make_interval(years => "dua_annees"))::date
          WHEN "dua_type" = 'validite' THEN "date_fin_validite"
        END
      ) STORED
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_documents_echeance_dua" ON "documents" ("organisation_id", "date_echeance_dua") WHERE "statut_conservation" = 'actif'`,
    );
  }
}
