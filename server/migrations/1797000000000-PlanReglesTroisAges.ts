import { MigrationInterface, QueryRunner } from 'typeorm';

// Refonte GED, lot 1 : le plan de classement porte le tableau de gestion.
// Chaque rubrique peut porter sa règle des trois âges (âge courant, âge
// intermédiaire, point de départ, sort final) ; une rubrique sans règle hérite
// de celle de son plus proche parent. Une règle est complète ou absente.
// Les imports du plan (fichier Excel) sont journalisés.
export class PlanReglesTroisAges1797000000000 implements MigrationInterface {
  name = 'PlanReglesTroisAges1797000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "ged_dossiers"
        ADD COLUMN IF NOT EXISTS "exemples" text,
        ADD COLUMN IF NOT EXISTS "service_producteur" text,
        ADD COLUMN IF NOT EXISTS "age_courant" int CHECK ("age_courant" IS NULL OR "age_courant" BETWEEN 0 AND 100),
        ADD COLUMN IF NOT EXISTS "age_intermediaire" int CHECK ("age_intermediaire" IS NULL OR "age_intermediaire" BETWEEN 0 AND 100),
        ADD COLUMN IF NOT EXISTS "point_depart" text CHECK ("point_depart" IS NULL OR "point_depart" IN
          ('date_document', 'fin_annee', 'cloture', 'fin_validite', 'depart_agent')),
        ADD COLUMN IF NOT EXISTS "sort_final" text CHECK ("sort_final" IS NULL OR "sort_final" IN ('C', 'T', 'D')),
        ADD COLUMN IF NOT EXISTS "observations" text
    `);
    await queryRunner.query(`
      ALTER TABLE "ged_dossiers" ADD CONSTRAINT "ck_ged_dossiers_regle_complete" CHECK (
        ("age_courant" IS NULL AND "age_intermediaire" IS NULL AND "point_depart" IS NULL AND "sort_final" IS NULL)
        OR ("age_courant" IS NOT NULL AND "age_intermediaire" IS NOT NULL AND "point_depart" IS NOT NULL AND "sort_final" IS NOT NULL)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ged_plan_imports" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "organisation_id" uuid NOT NULL REFERENCES "organisations"("id") ON DELETE CASCADE,
        "importe_par" uuid REFERENCES "utilisateurs"("id") ON DELETE SET NULL,
        "importe_le" timestamptz NOT NULL DEFAULT now(),
        "nom_fichier" text NOT NULL,
        "nb_lignes" int NOT NULL,
        "nb_crees" int NOT NULL,
        "nb_modifies" int NOT NULL,
        "nb_supprimes" int NOT NULL
      )
    `);
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "idx_ged_plan_imports_organisation" ON "ged_plan_imports" ("organisation_id", "importe_le" DESC)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "ged_plan_imports"');
    await queryRunner.query('ALTER TABLE "ged_dossiers" DROP CONSTRAINT IF EXISTS "ck_ged_dossiers_regle_complete"');
    await queryRunner.query(`
      ALTER TABLE "ged_dossiers"
        DROP COLUMN IF EXISTS "observations",
        DROP COLUMN IF EXISTS "sort_final",
        DROP COLUMN IF EXISTS "point_depart",
        DROP COLUMN IF EXISTS "age_intermediaire",
        DROP COLUMN IF EXISTS "age_courant",
        DROP COLUMN IF EXISTS "service_producteur",
        DROP COLUMN IF EXISTS "exemples"
    `);
  }
}
