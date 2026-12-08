import { MigrationInterface, QueryRunner } from 'typeorm';
import { appliquerSchemaGed } from '../ged/ged-schema.service';

// Base neuve (nouvelle instance) : les migrations de la refonte GED (lots 1 à
// 4) utilisent des colonnes que GedSchemaService crée au démarrage de l'API
// (code d'archivage et dates des versements…). Sur une base installée par
// installer-base.sh, l'API n'a encore jamais démarré : on applique ici le même
// schéma, juste avant ces migrations. Sans effet sur une base existante
// (tout est en « if not exists »).
export class SchemaGedDemarrage1796999999999 implements MigrationInterface {
  name = 'SchemaGedDemarrage1796999999999';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await appliquerSchemaGed((sql) => queryRunner.query(sql));
  }

  public async down(): Promise<void> {
    // Rien : ces colonnes appartiennent au schéma que l'API maintient au démarrage.
  }
}
