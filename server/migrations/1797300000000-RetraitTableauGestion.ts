import { MigrationInterface, QueryRunner } from 'typeorm';

// Refonte GED, lot 4 : explorateur par rubrique et retrait de l'ancien
// tableau de gestion.
//
// 1. Les versements sortent du plan : les documents rangés dans un dossier de
//    versement (ancien circuit) rejoignent la rubrique parente de ce dossier ;
//    le code du dossier devient le code d'archivage du versement s'il n'en a
//    pas ; les dossiers de versements sont retirés du plan.
// 2. Le tableau de gestion par catégories disparaît : les règles viennent du
//    plan (lots 1 et 2). Tables ged_categories_conservation et
//    ged_dossier_categories_conservation supprimées, ainsi que la copie de la
//    DUA sur le document (categorie_conservation_id, dua_type, dua_annees) et
//    la date de fin de validité (remplacée par le point de départ
//    « fin de validité » et la date de départ saisie).
// 3. Un document dont la rubrique n'a pas de règle n'a plus d'échéance : il
//    apparaît dans l'échéancier, onglet « Sans règle », à compléter dans le plan.
//
// Les documents dont le sort final est déjà appliqué gardent leur sort et
// leurs dates (figés).
export class RetraitTableauGestion1797300000000 implements MigrationInterface {
  name = 'RetraitTableauGestion1797300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // --- 1. Dossiers de versements ---
    // Base neuve : la colonne (créée autrefois au démarrage de l'API) n'existe
    // pas encore ; on la crée vide pour que la suite s'applique, puis on la retire.
    await queryRunner.query(`ALTER TABLE ged_versements ADD COLUMN IF NOT EXISTS dossier_versement_id uuid`);
    await queryRunner.query(`
      CREATE TEMP TABLE _dossiers_versement AS
      SELECT g.id, g.parent_dossier_id, g.code
        FROM ged_dossiers g
       WHERE EXISTS (SELECT 1 FROM ged_versements v WHERE v.dossier_versement_id = g.id)
    `);
    await queryRunner.query(`
      UPDATE documents d SET dossier_id = x.parent_dossier_id
        FROM _dossiers_versement x WHERE d.dossier_id = x.id
    `);
    await queryRunner.query(`
      UPDATE ged_dossiers g SET parent_dossier_id = x.parent_dossier_id
        FROM _dossiers_versement x WHERE g.parent_dossier_id = x.id
    `);
    await queryRunner.query(`
      UPDATE ged_versements v
         SET code_archivage = CASE
               WHEN v.code_archivage IS NOT NULL THEN v.code_archivage
               WHEN EXISTS (SELECT 1 FROM ged_versements o
                             WHERE o.organisation_id = v.organisation_id AND o.id <> v.id
                               AND lower(o.code_archivage) = lower(x.code)) THEN NULL
               ELSE x.code
             END,
             dossier_cible_id = COALESCE(x.parent_dossier_id, v.dossier_cible_id)
        FROM _dossiers_versement x WHERE v.dossier_versement_id = x.id
    `);
    await queryRunner.query(`
      UPDATE ged_versements v SET dossier_cible_id = x.parent_dossier_id
        FROM _dossiers_versement x WHERE v.dossier_cible_id = x.id
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        IF to_regclass('archivage_elements') IS NOT NULL THEN
          UPDATE archivage_elements SET dossier_ged_id = NULL WHERE dossier_ged_id IN (SELECT id FROM _dossiers_versement);
        END IF;
      END $$
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        IF to_regclass('dossier_droits') IS NOT NULL THEN
          DELETE FROM dossier_droits WHERE dossier_id IN (SELECT id FROM _dossiers_versement);
        END IF;
        IF to_regclass('ged_dossier_entites') IS NOT NULL THEN
          DELETE FROM ged_dossier_entites WHERE dossier_id IN (SELECT id FROM _dossiers_versement);
        END IF;
      END $$
    `);
    await queryRunner.query(`UPDATE ged_versements SET dossier_versement_id = NULL WHERE dossier_versement_id IS NOT NULL`);
    await queryRunner.query(`DELETE FROM ged_dossiers WHERE id IN (SELECT id FROM _dossiers_versement)`);
    await queryRunner.query(`DROP TABLE _dossiers_versement`);
    await queryRunner.query(`ALTER TABLE ged_versements DROP COLUMN IF EXISTS dossier_versement_id`);

    // --- 2. Retrait du tableau de gestion ---
    // Une date de fin de validité déjà saisie sert de date de départ.
    await queryRunner.query(`
      UPDATE documents SET date_depart_saisie = date_fin_validite
       WHERE date_depart_saisie IS NULL AND date_fin_validite IS NOT NULL
    `);
    await queryRunner.query(`DROP TRIGGER IF EXISTS "trg_documents_echeances" ON "documents"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_documents_categorie_conservation"`);
    await queryRunner.query(`
      ALTER TABLE "documents"
        DROP COLUMN IF EXISTS "categorie_conservation_id",
        DROP COLUMN IF EXISTS "dua_type",
        DROP COLUMN IF EXISTS "dua_annees",
        DROP COLUMN IF EXISTS "date_fin_validite"
    `);
    await queryRunner.query(`DROP TABLE IF EXISTS "ged_dossier_categories_conservation"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "ged_categories_conservation"`);

    // --- 3. Échéances : la règle du plan seulement ---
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
          -- Pas de règle dans le plan : pas d'échéance (onglet « Sans règle »).
          NEW.regle_source_id := NULL;
          NEW.point_depart := NULL;
          NEW.age_courant := NULL;
          NEW.age_intermediaire := NULL;
          NEW.sort_final := NULL;
          NEW.date_fin_age_courant := NULL;
          NEW.date_echeance_dua := NULL;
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
        BEFORE INSERT OR UPDATE OF "dossier_id", "date_document", "date_depart_saisie", "statut_conservation"
        ON "documents"
        FOR EACH ROW EXECUTE FUNCTION ged_documents_calculer_echeances()
    `);
    await queryRunner.query(`UPDATE "documents" SET "dossier_id" = "dossier_id" WHERE "statut_conservation" = 'actif'`);
  }

  // Restaure la structure (tables et colonnes vides) et le calcul du lot 2.
  // Les catégories, liens et dossiers de versements supprimés ne reviennent pas.
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ged_categories_conservation" (
        "id" uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
        "organisation_id" uuid NOT NULL REFERENCES "organisations"("id") ON DELETE CASCADE,
        "code" text NOT NULL,
        "serie" text,
        "libelle" text NOT NULL,
        "contenu" text,
        "sous_series" text,
        "type_dua" text NOT NULL CHECK ("type_dua" IN ('duree', 'validite')),
        "dua_annees" int CHECK ("dua_annees" IS NULL OR "dua_annees" > 0),
        "point_depart" text,
        "sort_final" text NOT NULL CHECK ("sort_final" IN ('V', 'T', 'D')),
        "observations" text,
        "ordre" int NOT NULL DEFAULT 0,
        "actif" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        UNIQUE ("organisation_id", "code"),
        CHECK (("type_dua" = 'duree' AND "dua_annees" IS NOT NULL) OR ("type_dua" = 'validite' AND "dua_annees" IS NULL))
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ged_dossier_categories_conservation" (
        "dossier_id" uuid NOT NULL REFERENCES "ged_dossiers"("id") ON DELETE CASCADE,
        "categorie_id" uuid NOT NULL REFERENCES "ged_categories_conservation"("id") ON DELETE CASCADE,
        "par_defaut" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("dossier_id", "categorie_id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_ged_dossier_categorie_defaut" ON "ged_dossier_categories_conservation" ("dossier_id") WHERE "par_defaut"`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_ged_dossier_categories_categorie" ON "ged_dossier_categories_conservation" ("categorie_id")`,
    );
    await queryRunner.query(`DROP TRIGGER IF EXISTS "trg_documents_echeances" ON "documents"`);
    await queryRunner.query(`
      ALTER TABLE "documents"
        ADD COLUMN IF NOT EXISTS "categorie_conservation_id" uuid REFERENCES "ged_categories_conservation"("id") ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS "dua_type" text CHECK ("dua_type" IS NULL OR "dua_type" IN ('duree', 'validite')),
        ADD COLUMN IF NOT EXISTS "dua_annees" int,
        ADD COLUMN IF NOT EXISTS "date_fin_validite" date
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_documents_categorie_conservation" ON "documents" ("categorie_conservation_id")`,
    );
    await queryRunner.query(`UPDATE "documents" SET "dua_type" = 'duree', "dua_annees" = "age_courant" + "age_intermediaire" WHERE "regle_source_id" IS NOT NULL`);
    await queryRunner.query(
      `ALTER TABLE "ged_versements" ADD COLUMN IF NOT EXISTS "dossier_versement_id" uuid REFERENCES "ged_dossiers"("id") ON DELETE SET NULL`,
    );
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION ged_documents_calculer_echeances() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        r_id uuid; r_ac int; r_ai int; r_pd text; r_sf text; depart date; ancienne date;
      BEGIN
        ancienne := CASE WHEN TG_OP = 'UPDATE' THEN OLD.date_echeance_dua END;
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
              FROM ged_dossiers g JOIN ancetres a ON g.id = a.parent_dossier_id WHERE a.profondeur < 50
          )
          SELECT g.id, g.age_courant, g.age_intermediaire, g.point_depart, g.sort_final
            INTO r_id, r_ac, r_ai, r_pd, r_sf
            FROM ancetres a JOIN ged_dossiers g ON g.id = a.id
           WHERE g.age_courant IS NOT NULL ORDER BY a.profondeur LIMIT 1;
        END IF;
        IF r_id IS NOT NULL THEN
          NEW.regle_source_id := r_id; NEW.point_depart := r_pd;
          NEW.age_courant := r_ac; NEW.age_intermediaire := r_ai;
          NEW.categorie_conservation_id := NULL; NEW.dua_type := 'duree'; NEW.dua_annees := r_ac + r_ai;
          NEW.sort_final := CASE r_sf WHEN 'C' THEN 'V' ELSE r_sf END;
          depart := CASE r_pd
            WHEN 'date_document' THEN NEW.date_document
            WHEN 'fin_annee' THEN make_date(extract(year FROM NEW.date_document)::int, 12, 31)
            ELSE NEW.date_depart_saisie
          END;
          IF depart IS NULL THEN
            NEW.date_fin_age_courant := NULL; NEW.date_echeance_dua := NULL;
          ELSE
            NEW.date_fin_age_courant := (depart + make_interval(years => r_ac))::date;
            NEW.date_echeance_dua := (depart + make_interval(years => r_ac + r_ai))::date;
          END IF;
        ELSE
          IF NEW.regle_source_id IS NOT NULL AND NEW.categorie_conservation_id IS NULL THEN
            NEW.dua_type := NULL; NEW.dua_annees := NULL; NEW.sort_final := NULL;
          END IF;
          NEW.regle_source_id := NULL; NEW.point_depart := NULL;
          NEW.age_courant := NULL; NEW.age_intermediaire := NULL; NEW.date_fin_age_courant := NULL;
          NEW.date_echeance_dua := CASE
            WHEN NEW.dua_type = 'duree' AND NEW.dua_annees IS NOT NULL
              THEN (NEW.date_document + make_interval(years => NEW.dua_annees))::date
            WHEN NEW.dua_type = 'validite' THEN NEW.date_fin_validite
          END;
        END IF;
        IF TG_OP = 'UPDATE' AND NEW.date_echeance_dua IS DISTINCT FROM ancienne THEN
          NEW.alerte_preavis_le := NULL; NEW.alerte_echue_le := NULL;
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
  }
}
