import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

export const CLE_PREAVIS_ALERTE = 'ged_alerte_dua_mois';
const PREAVIS_PAR_DEFAUT = 3;

// Paramétrage de la conservation. Refonte GED, lot 4 : le tableau de gestion
// par catégories a disparu, les règles des trois âges sont portées par le plan
// de classement (ged_dossiers) et les échéances calculées par le trigger
// trg_documents_echeances. Il ne reste ici que le préavis des alertes envoyées
// à l'archiviste.
@Injectable()
export class GedConservationService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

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
       values ($1, $2, $3::jsonb, 'GED : préavis (en mois) des alertes d''échéance envoyées à l''archiviste')
       on conflict (organisation_id, cle) do update set valeur = excluded.valeur, updated_at = now()`,
      [organisationId, CLE_PREAVIS_ALERTE, JSON.stringify({ mois })],
    );
    // Les documents déjà signalés au titre du préavis restent signalés ; ceux
    // qui entrent dans la nouvelle fenêtre seront pris au prochain passage.
    return mois;
  }
}
