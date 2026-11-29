import { Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ArrayUnique, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import type { SortFinal, TypeDua } from './entities/ged-categorie-conservation.entity';
import type { StatutConservation } from './entities/document.entity';
import {
  GedConservationService,
  type CategorieConservationData,
  type ModifierCategorieConservationData,
  type ParametrageDossierData,
} from './ged-conservation.service';
import { GedAccesService } from './ged-acces.service';
import { GedEcheancierService, type FiltresEcheancier, type OngletEcheancier } from './ged-echeancier.service';

const TYPES_DUA = ['duree', 'validite'];
const SORTS = ['V', 'T', 'D'];
const ONGLETS = ['echus', 'a_echoir', 'validite', 'sans_categorie', 'geles', 'traites', 'tous'];

class CategorieDto implements CategorieConservationData {
  @IsString() code: string;
  @IsString() libelle: string;
  @IsOptional() @IsString() serie?: string | null;
  @IsOptional() @IsString() contenu?: string | null;
  @IsOptional() @IsString() sousSeries?: string | null;
  @IsIn(TYPES_DUA) typeDua: TypeDua;
  @IsOptional() @IsInt() @Min(1) duaAnnees?: number | null;
  @IsOptional() @IsString() pointDepart?: string | null;
  @IsIn(SORTS) sortFinal: SortFinal;
  @IsOptional() @IsString() observations?: string | null;
  @IsOptional() @IsInt() ordre?: number;
}

class ModifierCategorieDto implements ModifierCategorieConservationData {
  @IsOptional() @IsString() code?: string;
  @IsOptional() @IsString() libelle?: string;
  @IsOptional() @IsString() serie?: string | null;
  @IsOptional() @IsString() contenu?: string | null;
  @IsOptional() @IsString() sousSeries?: string | null;
  @IsOptional() @IsIn(TYPES_DUA) typeDua?: TypeDua;
  @IsOptional() @IsInt() @Min(1) duaAnnees?: number | null;
  @IsOptional() @IsString() pointDepart?: string | null;
  @IsOptional() @IsIn(SORTS) sortFinal?: SortFinal;
  @IsOptional() @IsString() observations?: string | null;
  @IsOptional() @IsInt() ordre?: number;
  @IsOptional() @IsBoolean() actif?: boolean;
  @IsOptional() @IsBoolean() appliquerAuxDocuments?: boolean;
}

class ParametrageDossierDto implements ParametrageDossierData {
  @IsArray() @ArrayUnique() @IsUUID('all', { each: true }) categorieIds: string[];
  @IsOptional() @IsUUID() categorieParDefautId?: string | null;
}

class PreavisDto {
  @IsInt() @Min(1) @Max(60) mois: number;
}

class FiltresEcheancierDto implements FiltresEcheancier {
  @IsOptional() @IsIn(ONGLETS) onglet?: OngletEcheancier;
  @IsOptional() @Type(() => Number) @IsInt() horizonMois?: number;
  @IsOptional() @IsIn(SORTS) sortFinal?: string;
  @IsOptional() @IsUUID() categorieId?: string;
  @IsOptional() @IsUUID() dossierId?: string;
  @IsOptional() @IsString() recherche?: string;
}

class GelDto {
  @IsBoolean() gel: boolean;
  @IsOptional() @IsString() motif?: string | null;
}

class StatutDto {
  @IsIn(['actif', 'verse', 'trie', 'detruit']) statut: StatutConservation;
  @IsOptional() @IsString() commentaire?: string | null;
}

class FinValiditeDto {
  @IsOptional() @IsDateString() date?: string | null;
}

// Tableau de gestion des archives. Le référentiel et le paramétrage des
// rubriques suivent les droits du plan de classement (archiviste ou
// administration/modifier sur l'organisation : GedAccesService.peutGererPlan) ;
// l'échéancier et ses actions sont réservés à l'archiviste.
@Controller('ged/conservation')
export class GedConservationController {
  constructor(
    private readonly conservation: GedConservationService,
    private readonly echeancier: GedEcheancierService,
    private readonly acces: GedAccesService,
  ) {}

  private async exigerGestionPlan(user: AuthenticatedUser): Promise<void> {
    if (!(await this.acces.peutGererPlan(user.id))) {
      throw new ForbiddenException("Seul l'archiviste ou un administrateur peut modifier le tableau de gestion");
    }
  }

  private async exigerArchiviste(user: AuthenticatedUser): Promise<void> {
    if (!(await this.acces.estArchiviste(user.id))) {
      throw new ForbiddenException("L'échéancier est réservé à l'archiviste");
    }
  }

  // --- Référentiel (lecture ouverte aux utilisateurs de l'organisation : données de référence) ---

  @Get('categories')
  listerCategories(@CurrentUser() user: AuthenticatedUser) {
    return this.conservation.findAll(user.organisationId);
  }

  @Post('categories')
  async creerCategorie(@Body() dto: CategorieDto, @CurrentUser() user: AuthenticatedUser) {
    await this.exigerGestionPlan(user);
    return this.conservation.create(user.organisationId, dto);
  }

  @Patch('categories/:id')
  async modifierCategorie(@Param('id') id: string, @Body() dto: ModifierCategorieDto, @CurrentUser() user: AuthenticatedUser) {
    await this.exigerGestionPlan(user);
    return this.conservation.update(id, user.organisationId, dto);
  }

  @Delete('categories/:id')
  async supprimerCategorie(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    await this.exigerGestionPlan(user);
    return this.conservation.remove(id, user.organisationId);
  }

  @Get('preavis')
  async lirePreavis(@CurrentUser() user: AuthenticatedUser) {
    return { mois: await this.conservation.lirePreavisMois(user.organisationId) };
  }

  @Put('preavis')
  async modifierPreavis(@Body() dto: PreavisDto, @CurrentUser() user: AuthenticatedUser) {
    await this.exigerGestionPlan(user);
    return { mois: await this.conservation.modifierPreavisMois(user.organisationId, dto.mois) };
  }

  // --- Rubriques du plan de classement ---

  @Get('dossiers')
  listerLiens(@CurrentUser() user: AuthenticatedUser) {
    return this.conservation.listerLiens(user.organisationId);
  }

  @Put('dossiers/:id')
  async parametrerDossier(@Param('id') id: string, @Body() dto: ParametrageDossierDto, @CurrentUser() user: AuthenticatedUser) {
    await this.exigerGestionPlan(user);
    return this.conservation.parametrerDossier(id, user.organisationId, dto);
  }

  // --- Échéancier (archiviste) ---

  @Get('echeancier/indicateurs')
  async indicateurs(@CurrentUser() user: AuthenticatedUser) {
    await this.exigerArchiviste(user);
    return this.echeancier.indicateurs(user.organisationId);
  }

  @Get('echeancier')
  async lister(@Query() filtres: FiltresEcheancierDto, @CurrentUser() user: AuthenticatedUser) {
    await this.exigerArchiviste(user);
    return this.echeancier.lister(user.organisationId, filtres);
  }

  @Post('echeancier/alertes')
  async declencherAlertes(@CurrentUser() user: AuthenticatedUser) {
    await this.exigerArchiviste(user);
    return this.echeancier.alerter(user.organisationId);
  }

  @Post('documents/:id/gel')
  async geler(@Param('id') id: string, @Body() dto: GelDto, @CurrentUser() user: AuthenticatedUser) {
    await this.exigerArchiviste(user);
    return this.echeancier.geler(id, dto.gel, dto.motif ?? null, user);
  }

  @Post('documents/:id/statut')
  async changerStatut(@Param('id') id: string, @Body() dto: StatutDto, @CurrentUser() user: AuthenticatedUser) {
    await this.exigerArchiviste(user);
    return this.echeancier.changerStatut(id, dto.statut, dto.commentaire ?? null, user);
  }

  @Post('documents/:id/fin-validite')
  async finValidite(@Param('id') id: string, @Body() dto: FinValiditeDto, @CurrentUser() user: AuthenticatedUser) {
    await this.exigerArchiviste(user);
    return this.echeancier.definirFinValidite(id, dto.date ?? null, user);
  }
}
