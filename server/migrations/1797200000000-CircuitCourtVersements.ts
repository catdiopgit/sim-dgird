import { MigrationInterface, QueryRunner } from 'typeorm';

// Refonte GED, lot 3 : circuit court des versements.
//
// Un versement n'a plus que trois états, portés par le versement lui-même (le
// moteur de workflow générique n'est plus utilisé pour la GED) :
//   brouillon (brouillon = true)            → modifiable par le déposant ;
//   soumis    (etape_code = 'soumis')       → traité par l'archiviste ;
//   archivé   (etape_code = 'archivage')    → code qui reste celui lu par la
//                                              recherche, les versements
//                                              automatiques et les documents.
// « Renvoyer pour correction » remet le versement en brouillon avec le motif de
// l'archiviste (renvoi_motif), affiché en tête de la fiche jusqu'à la nouvelle
// soumission. Chaque passage d'état est journalisé dans
// ged_versements_historique ; l'historique des anciennes étapes (workflow)
// reste lisible pour les versements qui en ont un.
//
// Les dates extrêmes sont désormais calculées à partir des dates des
// documents (trigger), sans saisie.
export class CircuitCourtVersements1797200000000 implements MigrationInterface {
  name = 'CircuitCourtVersements1797200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "ged_versements"
        ADD COLUMN IF NOT EXISTS "renvoi_motif" text,
        ADD COLUMN IF NOT EXISTS "renvoye_le" timestamptz,
        ADD COLUMN IF NOT EXISTS "renvoye_par" uuid REFERENCES "utilisateurs"("id") ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS "archive_par" uuid REFERENCES "utilisateurs"("id") ON DELETE SET NULL
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ged_versements_historique" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "versement_id" uuid NOT NULL REFERENCES "ged_versements"("id") ON DELETE CASCADE,
        "action" text NOT NULL CHECK ("action" IN ('soumission', 'renvoi', 'archivage', 'reprise')),
        "commentaire" text,
        "auteur_id" uuid REFERENCES "utilisateurs"("id") ON DELETE SET NULL,
        "cree_le" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_ged_versements_historique_versement" ON "ged_versements_historique" ("versement_id", "cree_le")`,
    );

    // Reprise des versements en cours dans l'ancien circuit.
    // « À corriger » (bloqué) → brouillon renvoyé, motif repris de l'historique.
    await queryRunner.query(`
      UPDATE "ged_versements" v
         SET brouillon = true, etape_code = NULL, etape_libelle = NULL,
             renvoi_motif = coalesce((
               SELECT h.commentaire FROM workflow_historique h
                WHERE h.workflow_instance_id = v.workflow_instance_id AND h.commentaire IS NOT NULL
                ORDER BY h.date_action DESC LIMIT 1), 'Renvoyé pour correction'),
             renvoye_le = coalesce(v.renvoye_le, v.updated_at)
       WHERE v.etape_code = 'a_corriger'
    `);
    // Soumis, réceptionné, en contrôle, validé, en classement → soumis.
    await queryRunner.query(`
      UPDATE "ged_versements"
         SET etape_code = 'soumis', etape_libelle = 'Soumis'
       WHERE brouillon = false AND etape_code IS DISTINCT FROM 'archivage'
    `);
    await queryRunner.query(`UPDATE "ged_versements" SET etape_libelle = 'Archivé' WHERE etape_code = 'archivage'`);
    // Instances de workflow des versements non archivés : closes, pour qu'aucune
    // bannette ni relance ne les reprenne.
    await queryRunner.query(`
      UPDATE workflow_instances wi SET statut_instance = 'annulee', termine_le = now()
        FROM ged_versements v
       WHERE v.workflow_instance_id = wi.id AND wi.statut_instance = 'en_cours'
    `);

    // Dates extrêmes = plus ancienne et plus récente date des documents.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION ged_versements_dates_extremes() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        ids uuid[];
      BEGIN
        ids := ARRAY[]::uuid[];
        IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.versement_id IS NOT NULL THEN
          ids := ids || NEW.versement_id;
        END IF;
        IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.versement_id IS NOT NULL THEN
          ids := ids || OLD.versement_id;
        END IF;
        UPDATE ged_versements v
           SET date_debut_extreme = x.debut, date_fin_extreme = x.fin
          FROM (
            SELECT vv.id, min(d.date_document) AS debut, max(d.date_document) AS fin
              FROM ged_versements vv
              LEFT JOIN documents d ON d.versement_id = vv.id AND d.supprime_le IS NULL
             WHERE vv.id = ANY(ids)
             GROUP BY vv.id
          ) x
         WHERE v.id = x.id
           AND (v.date_debut_extreme IS DISTINCT FROM x.debut OR v.date_fin_extreme IS DISTINCT FROM x.fin);
        RETURN NULL;
      END;
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "trg_documents_dates_extremes"
        AFTER INSERT OR DELETE OR UPDATE OF "date_document", "versement_id", "supprime_le"
        ON "documents"
        FOR EACH ROW EXECUTE FUNCTION ged_versements_dates_extremes()
    `);
    await queryRunner.query(`
      UPDATE ged_versements v
         SET date_debut_extreme = x.debut, date_fin_extreme = x.fin
        FROM (SELECT versement_id, min(date_document) AS debut, max(date_document) AS fin
                FROM documents WHERE versement_id IS NOT NULL AND supprime_le IS NULL GROUP BY versement_id) x
       WHERE v.id = x.versement_id
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER IF EXISTS "trg_documents_dates_extremes" ON "documents"`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS ged_versements_dates_extremes()`);
    await queryRunner.query(`DROP TABLE IF EXISTS "ged_versements_historique"`);
    await queryRunner.query(`
      ALTER TABLE "ged_versements"
        DROP COLUMN IF EXISTS "archive_par",
        DROP COLUMN IF EXISTS "renvoye_par",
        DROP COLUMN IF EXISTS "renvoye_le",
        DROP COLUMN IF EXISTS "renvoi_motif"
    `);
  }
}
