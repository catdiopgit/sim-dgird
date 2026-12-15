import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { GedDossiersService, type CreerDossierData, type ModifierDossierData } from './ged-dossiers.service';
import { GedPlanService, type LignePlanBrute, type RegleTroisAges } from './ged-plan.service';
import { POINTS_DEPART, SORTS_FINAUX_PLAN, type PointDepart, type SortFinalPlan } from './entities/ged-dossier.entity';

class RegleTroisAgesDto implements RegleTroisAges {
  @IsInt() @Min(0) @Max(100) ageCourant: number;
  @IsInt() @Min(0) @Max(100) ageIntermediaire: number;
  @IsIn(POINTS_DEPART) pointDepart: PointDepart;
  @IsIn(SORTS_FINAUX_PLAN) sortFinal: SortFinalPlan;
}

// Les cellules du classeur arrivent brutes : le service les contrôle une à
// une et renvoie les anomalies ligne par ligne.
class ImportPlanDto {
  @IsOptional() @IsString() nomFichier?: string;
  @IsArray() @ArrayMaxSize(5000) @IsObject({ each: true }) lignes: LignePlanBrute[];
}

class CreerDossierDto implements CreerDossierData {
  @IsString() code: string;
  @IsString() libelle: string;
  @IsOptional() @IsUUID() entiteId?: string | null;
  @IsOptional() @IsUUID() parentDossierId?: string | null;
  @IsOptional() @IsUUID() categorieId?: string | null;
  @IsOptional() @IsString() description?: string | null;
  @IsOptional() @IsString() icone?: string | null;
  @IsOptional() @IsString() couleur?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() ordre?: number | null;
  @IsOptional() @IsString() exemples?: string | null;
  @IsOptional() @IsString() serviceProducteur?: string | null;
  @IsOptional() @IsString() observations?: string | null;
  @IsOptional() @ValidateNested() @Type(() => RegleTroisAgesDto) regle?: RegleTroisAgesDto | null;
}

class ModifierDossierDto implements ModifierDossierData {
  @IsOptional() @IsString() code?: string;
  @IsOptional() @IsString() libelle?: string;
  @IsOptional() @IsString() description?: string | null;
  @IsOptional() @IsUUID() categorieId?: string | null;
  @IsOptional() @IsString() icone?: string | null;
  @IsOptional() @IsString() couleur?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() ordre?: number | null;
  @IsOptional() @IsBoolean() actif?: boolean;
  @IsOptional() @IsBoolean() deplacer?: boolean;
  @IsOptional() @IsUUID() parentDossierId?: string | null;
  @IsOptional() @IsString() exemples?: string | null;
  @IsOptional() @IsString() serviceProducteur?: string | null;
  @IsOptional() @IsString() observations?: string | null;
  @IsOptional() @ValidateNested() @Type(() => RegleTroisAgesDto) regle?: RegleTroisAgesDto | null;
}

class EntitesProductricesDto {
  @IsArray() @IsUUID('all', { each: true }) entiteIds: string[];
}

@Controller('ged/dossiers')
export class GedDossiersController {
  constructor(
    private readonly dossiersService: GedDossiersService,
    private readonly planService: GedPlanService,
  ) {}

  // Le plan de classement est visible de toute l'organisation (choix du
  // dossier au dépôt, explorateur Archives).
  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser, @Query('organisationId') _organisationId?: string) {
    return this.dossiersService.findAll(user.organisationId);
  }

  @Post()
  create(@Body() dto: CreerDossierDto, @CurrentUser() user: AuthenticatedUser) {
    return this.dossiersService.create(dto, user);
  }

  // Import du plan depuis le classeur Excel (administrateur) : contrôle seul,
  // puis import effectif ; historique des imports.
  @Post('import/verifier')
  verifierImport(@Body() dto: ImportPlanDto, @CurrentUser() user: AuthenticatedUser) {
    return this.planService.verifier(dto.lignes, user);
  }

  @Post('import')
  importer(@Body() dto: ImportPlanDto, @CurrentUser() user: AuthenticatedUser) {
    return this.planService.importer(dto.nomFichier ?? 'plan.xlsx', dto.lignes, user);
  }

  @Get('imports')
  historiqueImports(@CurrentUser() user: AuthenticatedUser) {
    return this.planService.historique(user);
  }

  // Nombre de documents concernés par une modification de la règle (affiché
  // avant l'enregistrement).
  @Get(':id/impact-regle')
  impactRegle(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.planService.impactRegle(id, user);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: ModifierDossierDto, @CurrentUser() user: AuthenticatedUser) {
    return this.dossiersService.update(id, dto, user);
  }

  @Put(':id/entites-productrices')
  definirEntites(@Param('id') id: string, @Body() dto: EntitesProductricesDto, @CurrentUser() user: AuthenticatedUser) {
    return this.dossiersService.definirEntitesProductrices(id, dto.entiteIds, user);
  }

  @Delete(':id')
  supprimer(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.dossiersService.supprimer(id, user);
  }
}
