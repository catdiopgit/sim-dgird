import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

// Catégories du tableau de gestion autorisées sur une rubrique du plan de
// classement — au plus une par défaut (index unique partiel). Une rubrique
// sans ligne ici hérite du paramétrage de son plus proche ancêtre paramétré.
@Entity('ged_dossier_categories_conservation')
export class GedDossierCategorieConservation {
  @PrimaryColumn({ type: 'uuid', name: 'dossier_id' })
  dossierId: string;

  @PrimaryColumn({ type: 'uuid', name: 'categorie_id' })
  categorieId: string;

  @Column({ type: 'boolean', name: 'par_defaut', default: false })
  parDefaut: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
