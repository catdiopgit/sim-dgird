import { Body, Controller, ForbiddenException, Get, Param, Post, Put, Query } from '@nestjs/common';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import type { StatutConservation } from './entities/document.entity';
import { GedConservationService } from './ged-conservation.service';
import { GedAccesService } from './ged-acces.service';
import { GedEcheancierService, type FiltresEcheancier, type OngletEcheancier } from './ged-echeancier.service';

const SORTS = ['V', 'T', 'D'];
const ONGLETS = ['echus', 'a_echoir', 'intermediaire', 'a_renseigner', 'sans_regle', 'geles', 'traites', 'tous'];

class PreavisDto {
  @IsInt() @Min(1) @Max(60) mois: number;
}

class FiltresEcheancierDto implements FiltresEcheancier {
  @IsOptional() @IsIn(ONGLETS) onglet?: OngletEcheancier;
  @IsOptional() @Type(() => Number) @IsInt() horizonMois?: number;
  @IsOptional() @IsIn(SORTS) sortFinal?: string;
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

class DateDepartDto {
  @IsOptional() @IsDateString() date?: string | null;
}

// Conservation des archives : préavis des alertes (droits du plan de
// classement : archiviste ou administration/modifier, GedAccesService.peutGererPlan),
// échéancier et actions de sort final (archiviste). Les règles des trois âges
// sont portées par le plan (lot 4 : plus de tableau de gestion par catégories).
@Controller('ged/conservation')
export class GedConservationController {
  constructor(
    private readonly conservation: GedConservationService,
    private readonly echeancier: GedEcheancierService,
    private readonly acces: GedAccesService,
  ) {}

  private async exigerGestionPlan(user: AuthenticatedUser): Promise<void> {
    if (!(await this.acces.peutGererPlan(user.id))) {
      throw new ForbiddenException("Seul l'archiviste ou un administrateur peut modifier le préavis des alertes");
    }
  }

  private async exigerArchiviste(user: AuthenticatedUser): Promise<void> {
    if (!(await this.acces.estArchiviste(user.id))) {
      throw new ForbiddenException("L'échéancier est réservé à l'archiviste");
    }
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

  @Post('documents/:id/date-depart')
  async dateDepart(@Param('id') id: string, @Body() dto: DateDepartDto, @CurrentUser() user: AuthenticatedUser) {
    await this.exigerArchiviste(user);
    return this.echeancier.definirDateDepart(id, dto.date ?? null, user);
  }
}
