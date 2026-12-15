import { MigrationInterface, QueryRunner } from 'typeorm';

// Gestion des âges des documents (tableau de gestion des archives DGIRD,
// « TG_DGIRD_categories_agregees »).
//
// - ged_categories_conservation : référentiel paramétrable des catégories
//   (code, DUA, point de départ indicatif, sort final V/T/D), chargé avec les
//   42 catégories agrégées pour chaque organisation existante.
// - ged_dossier_categories_conservation : catégories autorisées sur une
//   rubrique du plan de classement (ged_dossiers), dont au plus une par défaut.
//   Les sous-dossiers héritent du paramétrage du plus proche ancêtre paramétré.
// - documents : date du document (point de départ de la DUA, décision métier),
//   catégorie appliquée + copie de la DUA/du sort au moment du classement,
//   échéance calculée (colonne générée), statut de conservation, gel
//   (contrôle/audit/contentieux) et marqueurs d'alerte (idempotence du cron).
// - duree_conservation_mois (jamais exploité) est remplacé par la catégorie.
export class GedTableauGestion1795900000000 implements MigrationInterface {
  name = 'GedTableauGestion1795900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "ged_categories_conservation" (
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
      INSERT INTO "ged_categories_conservation"
        ("organisation_id", "code", "serie", "libelle", "contenu", "sous_series", "type_dua", "dua_annees", "point_depart", "sort_final", "observations", "ordre")
      SELECT o.id, v.code, v.serie, v.libelle, v.contenu, v.sous_series, v.type_dua, v.dua_annees::int, v.point_depart, v.sort_final, v.observations, v.ordre
      FROM "organisations" o
      CROSS JOIN (VALUES
  ('A-01', 'A — ADMINISTRATION', 'Courrier', 'Courrier arrivée, courrier départ, registres et chronos', 'A Courrier : arrivée, départ', 'duree', 5, 'Clôture du dossier', 'T', 'Verser le chrono départ et les courriers à forte valeur informative.', 10),
  ('A-02', 'A — ADMINISTRATION', 'Textes réglementaires reçus', 'Lois, décrets, arrêtés, codes, normes, directives, règlements', 'A Textes réglementaires : lois, décrets, arrêtés, code, norme, directive, règlement', 'validite', null, 'Fin de validité', 'D', 'Copies de référence.', 20),
  ('A-03', 'A — ADMINISTRATION', 'Actes internes de la DGIRD', 'Notes de service, décisions, circulaires', 'A Textes réglementaires : note de service, décision, circulaire', 'validite', null, 'Fin de validité', 'V', 'Verser la collection complète après abrogation.', 30),
  ('B-01', 'B — BUDGET', 'Préparation et adoption du budget', 'Dossiers préparatoires, prévisionnel de trésorerie, budget définitif', 'B Budget : budget consolidé d’investissement, FERA, autres financements', 'duree', 10, 'Fin de l’exercice', 'V', 'Verser le plan de charge ; détruire les états hebdomadaires.', 40),
  ('B-02', 'B — BUDGET', 'Exécution et modification du budget', 'Échéanciers, bilans opérationnels, décisions modificatives', 'B Budget : les trois sous-séries', 'duree', 10, 'Fin de l’exercice', 'D', 'Les décisions votées en CA sont versées avec le dossier de CA (CA-01).', 50),
  ('B-03', 'B — BUDGET', 'Accords et conventions de financement', 'Conventions FERA, accords État et PTF', 'B Budget : FERA, autres financements', 'duree', 10, 'Clôture du dossier', 'V', 'Verser les originaux signés.', 60),
  ('C-01', 'C — COMPTABILITÉ', 'Pièces justificatives de dépenses', 'Bons de commande, bordereaux de livraison, factures (fonctionnement et investissement), bons de carburant, frais médicaux, annonces, entretien, maintenance informatique, vente de DAO, cotisations', 'C Comptabilité : stock, carburant, frais médicaux, annonces, parc automobile, renforcement de capacité, maintenance informatique, vente de DAO, cotisations, autres charges', 'duree', 10, 'Fin de l’exercice', 'D', 'Originaux transmis à l’agent comptable. Les frais médicaux sont confidentiels.', 70),
  ('C-02', 'C — COMPTABILITÉ', 'Missions et déplacements', 'Ordres de mission, frais de déplacement, remboursements et justificatifs', 'C Comptabilité : ordres de mission et déplacements', 'duree', 10, 'Fin de l’exercice', 'D', null, 80),
  ('C-03', 'C — COMPTABILITÉ', 'Salaires et charges', 'États de salaires, primes et indemnités, charges sociales, taxe sur salaires, déclarations fiscales', 'C Comptabilité : état des salaires et charges', 'duree', 50, 'Fin de l’exercice', 'D', null, 90),
  ('C-04', 'C — COMPTABILITÉ', 'Bulletins de paie', 'Copies des bulletins de paie', 'C Comptabilité : état des salaires et charges', 'duree', 5, 'Fin de l’exercice', 'D', null, 100),
  ('C-05', 'C — COMPTABILITÉ', 'Créances', 'Situations des créances DTP', 'C Comptabilité : situation des créances DTP', 'duree', 10, 'Fin de l’exercice', 'T', 'Verser les situations récapitulatives annuelles.', 110),
  ('C-06', 'C — COMPTABILITÉ', 'Inventaires et biens', 'Inventaires physiques et comptables, dossiers véhicules (carte grise, réception, réforme)', 'C Comptabilité : stock, parc automobile', 'validite', null, 'Fin de validité', 'D', 'Validité : jusqu’à l’inventaire suivant ou la réforme du bien.', 120),
  ('C-07', 'C — COMPTABILITÉ', 'Colloques, séminaires, conférences', 'Invitations, programmes, communications, rapports, ateliers, congrès', 'C Comptabilité : colloques/séminaires/conférences', 'duree', 10, 'Clôture du dossier', 'T', 'Verser communications et rapports ; détruire le reste.', 130),
  ('CA-01', 'CA — CONSEILS', 'Conseils', 'Dossiers de séance, délibérations, PV, contributions de la DGIRD', 'CA Conseils : d’administration, des ministres, présidentiel', 'duree', 10, 'Clôture du dossier', 'T', 'Dossier envoyé aux membres : destruction. Délibérations, PV et contributions : versement.', 140),
  ('E-01', 'E — ÉTUDES', 'Documents stratégiques', 'LPST, SDRAN, schémas et plans directeurs, contrats de performance', 'E Documents stratégiques : LPST, SDRAN', 'duree', 10, 'Fin de la période couverte', 'V', null, 150),
  ('E-02', 'E — ÉTUDES', 'Études techniques', 'Études de faisabilité, APS, APD, études géotechniques et hydrauliques', 'E Études techniques', 'duree', 15, 'Clôture du dossier', 'V', null, 160),
  ('E-03', 'E — ÉTUDES', 'BCDR et SIR', 'Bases de données routières, relevés, comptages, cartes SIG, documentation du SIR', 'E BCDR et SIR : documents BCDR, SIR', 'duree', 15, 'Clôture du dossier', 'V', 'Verser un instantané annuel figé des bases, en format ouvert.', 170),
  ('INFRA-01', 'INFRA — INFRASTRUCTURES', 'Inspections et audits d’infrastructures', 'Inspections des ponts, OA, bacs, routes et autoroutes, équipements de signalisation ; audits de sécurité routière', 'INFRA : ponts, bacs, routes, sécurité routière (inspections et audits)', 'duree', 15, 'Clôture du dossier', 'V', null, 180),
  ('INFRA-02', 'INFRA — INFRASTRUCTURES', 'Suivi des travaux et de l’entretien', 'Suivi des travaux de ponts et OA, projets routiers et autoroutiers, débarcadères, bâtiments ; entretien des bacs', 'INFRA : ponts, bacs et débarcadères, routes, bâtiments (travaux et entretien)', 'duree', 15, 'Réception définitive', 'T', 'Verser les rapports finaux et les PV de réception ; détruire attachements et copies de décomptes.', 190),
  ('INFRA-03', 'INFRA — INFRASTRUCTURES', 'Dossiers d’ouvrages et d’équipements', 'Plans de récolement, DOE, notes de calcul, dossiers d’acquisition de bacs', 'INFRA : ponts, bacs (acquisition), routes, bâtiments', 'validite', null, 'Mise hors service', 'V', 'Conservé tant que l’ouvrage ou le bac est en service.', 200),
  ('INFRA-04', 'INFRA — INFRASTRUCTURES', 'Stratégies et plans sectoriels', 'Plan de redéploiement et stratégie de gestion des bacs', 'INFRA Bacs : plan de redéploiement, stratégie', 'duree', 10, 'Fin de la période couverte', 'V', null, 210),
  ('INFRA-05', 'INFRA — INFRASTRUCTURES', 'Charge à l’essieu', 'Rapports statistiques de pesage et de délestage, exécution du contrat de suivi', 'INFRA Charge à l’essieu : les trois sous-séries', 'duree', 10, 'Clôture du dossier', 'T', 'Verser les rapports statistiques ; détruire les pièces d’exécution.', 220),
  ('INFRA-06', 'INFRA — INFRASTRUCTURES', 'Sensibilisation à la sécurité routière', 'Campagnes, supports, rapports', 'INFRA Sécurité routière : sensibilisation', 'duree', 5, 'Clôture du dossier', 'T', 'Verser un exemplaire des supports finaux.', 230),
  ('INFRA-07', 'INFRA — INFRASTRUCTURES', 'Qualité', 'Plan Assurance Qualité, manuel et procédures du SMQ', 'INFRA Qualité : PAQ, SMQ', 'validite', null, 'Fin de validité', 'V', null, 240),
  ('INFRA-08', 'INFRA — INFRASTRUCTURES', 'Évaluations environnementales', 'EIES, PGES, PAR des projets de la DGIRD', 'INFRA Environnement', 'duree', 20, 'Clôture du dossier', 'V', null, 250),
  ('INFRA-09', 'INFRA — INFRASTRUCTURES', 'Environnement et climat', 'CDN, COP, études environnementales d’autres structures', 'INFRA Environnement : CDN, COP, études d’autres structures', 'duree', 10, 'Clôture du dossier', 'T', 'Verser les contributions de la DGIRD ; détruire les copies d’études externes.', 260),
  ('PM-01', 'PM — PASSATION DES MARCHÉS', 'Marchés de travaux', 'Consultation, attribution et exécution (AO, DRP, ED, DC)', 'PM Marchés travaux : AO, DRP, ED, DC', 'duree', 10, 'Clôture du dossier', 'T', 'Tri qualitatif : verser les marchés structurants.', 270),
  ('PM-02', 'PM — PASSATION DES MARCHÉS', 'Marchés de fournitures et services', 'Consultation, attribution et exécution, cahiers des charges (AO, DRP, ED, DC)', 'PM Marchés fourniture et service : AO, DRP, ED, DC', 'duree', 10, 'Clôture du dossier', 'D', null, 280),
  ('PM-03', 'PM — PASSATION DES MARCHÉS', 'Marchés de prestations intellectuelles', 'Consultation, attribution et exécution (AMI, AO restreint, DRP, ED, DC)', 'PM Marché prestation intellectuelle : AMI, AO restreint, DRP, ED, DC', 'duree', 10, 'Clôture du dossier', 'V', null, 290),
  ('PM-04', 'PM — PASSATION DES MARCHÉS', 'Offres non retenues', 'Offres des soumissionnaires non retenus', 'PM : toutes sous-séries', 'duree', 5, 'Notification définitive', 'D', 'Sous réserve d’épuisement des recours.', 300),
  ('PM-05', 'PM — PASSATION DES MARCHÉS', 'Programmation et suivi des marchés', 'PPM, cahiers d’enregistrement des marchés, rapports d’activités', 'PM Suivi-évaluation : PPM, rapport d’activités', 'duree', 10, 'Fin de l’exercice', 'V', null, 310),
  ('RH-01', 'RH — RESSOURCES HUMAINES', 'Recrutement et GPEC', 'Procédures de recrutement, candidatures, GPEC', 'RH Recrutement : recrutement, GPEC', 'duree', 5, 'Clôture du dossier', 'T', 'Verser les PV de sélection et la GPEC ; détruire les candidatures non retenues.', 320),
  ('RH-02', 'RH — RESSOURCES HUMAINES', 'Passation de service', 'PV et rapports de passation de service', 'RH Recrutement : passation de service', 'duree', 5, 'Clôture du dossier', 'V', null, 330),
  ('RH-03', 'RH — RESSOURCES HUMAINES', 'Dossier individuel de carrière', 'Dossier de l’agent, y compris mutations, avancements, reclassements, évaluations, attestations de formation, départ à la retraite', 'RH Dossiers de personnel ; RH Évaluation ; RH Retraite : départs', 'duree', 90, 'Date de naissance de l’agent', 'V', null, 340),
  ('RH-04', 'RH — RESSOURCES HUMAINES', 'Gestion du temps de travail', 'Congés, absences, horaires', 'RH Dossiers de personnel', 'duree', 5, 'Fin de l’année', 'D', null, 350),
  ('RH-05', 'RH — RESSOURCES HUMAINES', 'Congés maladie', 'Avis d’arrêt de travail, attestations et décomptes de sécurité sociale et de prévoyance', 'RH Dossiers de personnel', 'duree', 10, 'Clôture du dossier', 'D', 'Documents confidentiels.', 360),
  ('RH-06', 'RH — RESSOURCES HUMAINES', 'Accidents de travail', 'Déclarations et dossiers d’accident de travail', 'RH Accident de travail', 'duree', 15, 'Clôture du dossier', 'D', null, 370),
  ('RH-07', 'RH — RESSOURCES HUMAINES', 'Gestion prévisionnelle et avancement', 'Tableaux d’avancement, reclassements collectifs, gestion prévisionnelle des retraites', 'RH Évaluation : avancement, reclassement ; RH Retraite : gestion prévisionnelle', 'duree', 10, 'Clôture du dossier', 'V', 'Actes individuels classés en RH-03.', 380),
  ('RH-08', 'RH — RESSOURCES HUMAINES', 'Formation', 'Plans et programmes de formation, sessions, évaluations, bilans de compétences', 'RH Formation : plan, évaluation', 'duree', 10, 'Clôture du dossier', 'T', 'Verser les plans ; classer les attestations en RH-03.', 390),
  ('RH-09', 'RH — RESSOURCES HUMAINES', 'Documents syndicaux', 'Correspondance, revendications, PV de négociation', 'RH Documents syndicaux', 'duree', 10, 'Clôture du dossier', 'T', 'Verser les dossiers de conflit majeur.', 400),
  ('S-01', 'S — STRUCTURES', 'Correspondance avec les structures', 'Courriers, comptes rendus, documents échangés', 'S : structures sous tutelle, programmes, autres structures de l’État, PTF', 'duree', 5, 'Clôture du dossier', 'T', 'Verser les dossiers à forte valeur informative.', 410),
  ('S-02', 'S — STRUCTURES', 'Accords et rapports avec les structures et PTF', 'Conventions, protocoles, aide-mémoires de supervision, rapports conjoints', 'S : structures sous tutelle, programmes, autres structures de l’État, PTF', 'duree', 10, 'Clôture du dossier', 'V', 'Verser les originaux signés.', 420)
      ) AS v(code, serie, libelle, contenu, sous_series, type_dua, dua_annees, point_depart, sort_final, observations, ordre)
    `);

    await queryRunner.query(`
      CREATE TABLE "ged_dossier_categories_conservation" (
        "dossier_id" uuid NOT NULL REFERENCES "ged_dossiers"("id") ON DELETE CASCADE,
        "categorie_id" uuid NOT NULL REFERENCES "ged_categories_conservation"("id") ON DELETE CASCADE,
        "par_defaut" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("dossier_id", "categorie_id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_ged_dossier_categorie_defaut" ON "ged_dossier_categories_conservation" ("dossier_id") WHERE "par_defaut"`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_ged_dossier_categories_categorie" ON "ged_dossier_categories_conservation" ("categorie_id")`,
    );

    await queryRunner.query(`ALTER TABLE "documents" ADD COLUMN "date_document" date`);
    await queryRunner.query(`UPDATE "documents" SET "date_document" = COALESCE("date_versement", "created_at")::date`);
    // DEFAULT current_date : Projets/Missions/Marchés créent aussi des lignes
    // documents sans connaître cette notion.
    await queryRunner.query(
      `ALTER TABLE "documents" ALTER COLUMN "date_document" SET DEFAULT current_date, ALTER COLUMN "date_document" SET NOT NULL`,
    );
    await queryRunner.query(`
      ALTER TABLE "documents"
        ADD COLUMN "categorie_conservation_id" uuid REFERENCES "ged_categories_conservation"("id") ON DELETE SET NULL,
        ADD COLUMN "dua_type" text CHECK ("dua_type" IS NULL OR "dua_type" IN ('duree', 'validite')),
        ADD COLUMN "dua_annees" int,
        ADD COLUMN "sort_final" text CHECK ("sort_final" IS NULL OR "sort_final" IN ('V', 'T', 'D')),
        ADD COLUMN "date_fin_validite" date,
        ADD COLUMN "statut_conservation" text NOT NULL DEFAULT 'actif'
          CHECK ("statut_conservation" IN ('actif', 'verse', 'trie', 'detruit')),
        ADD COLUMN "statut_conservation_le" timestamptz,
        ADD COLUMN "statut_conservation_par" uuid REFERENCES "utilisateurs"("id") ON DELETE SET NULL,
        ADD COLUMN "commentaire_conservation" text,
        ADD COLUMN "gel" boolean NOT NULL DEFAULT false,
        ADD COLUMN "motif_gel" text,
        ADD COLUMN "gel_le" timestamptz,
        ADD COLUMN "gel_par" uuid REFERENCES "utilisateurs"("id") ON DELETE SET NULL,
        ADD COLUMN "alerte_preavis_le" timestamptz,
        ADD COLUMN "alerte_echue_le" timestamptz
    `);
    // Échéance toujours cohérente avec la date du document et la DUA appliquée :
    // durée → date du document + N ans ; validité → date de fin saisie par l'archiviste.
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
    await queryRunner.query(`CREATE INDEX "idx_documents_categorie_conservation" ON "documents" ("categorie_conservation_id")`);
    await queryRunner.query(`ALTER TABLE "documents" DROP COLUMN "duree_conservation_mois"`);

    // Préavis d'alerte (mois avant l'échéance), modifiable dans Paramétrage > Tableau de gestion.
    await queryRunner.query(`
      INSERT INTO "parametres_organisation" ("organisation_id", "cle", "valeur", "description")
      SELECT o.id, 'ged_alerte_dua_mois', '{"mois": 3}'::jsonb,
             'GED : préavis (en mois) des alertes d''échéance de DUA envoyées à l''archiviste'
      FROM "organisations" o
      ON CONFLICT ("organisation_id", "cle") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "parametres_organisation" WHERE "cle" = 'ged_alerte_dua_mois'`);
    await queryRunner.query(`ALTER TABLE "documents" ADD COLUMN "duree_conservation_mois" int`);
    await queryRunner.query(`UPDATE "documents" SET "duree_conservation_mois" = "dua_annees" * 12 WHERE "dua_type" = 'duree'`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_documents_categorie_conservation"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_documents_echeance_dua"`);
    await queryRunner.query(`
      ALTER TABLE "documents"
        DROP COLUMN "date_echeance_dua",
        DROP COLUMN "alerte_echue_le",
        DROP COLUMN "alerte_preavis_le",
        DROP COLUMN "gel_par",
        DROP COLUMN "gel_le",
        DROP COLUMN "motif_gel",
        DROP COLUMN "gel",
        DROP COLUMN "commentaire_conservation",
        DROP COLUMN "statut_conservation_par",
        DROP COLUMN "statut_conservation_le",
        DROP COLUMN "statut_conservation",
        DROP COLUMN "date_fin_validite",
        DROP COLUMN "sort_final",
        DROP COLUMN "dua_annees",
        DROP COLUMN "dua_type",
        DROP COLUMN "categorie_conservation_id",
        DROP COLUMN "date_document"
    `);
    await queryRunner.query(`DROP TABLE "ged_dossier_categories_conservation"`);
    await queryRunner.query(`DROP TABLE "ged_categories_conservation"`);
  }
}
