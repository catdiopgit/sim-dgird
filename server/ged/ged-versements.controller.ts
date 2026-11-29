import { Body, Controller, Get, Param, Patch, Post, Query, Delete } from '@nestjs/common';
import { IsDateString, IsOptional, IsString, IsUUID } from 'class-validator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import {
  GedVersementsService,
  type CreerVersementData,
  type ModifierVersementData,
} from './ged-versements.service';

class CreerVersementDto implements CreerVersementData {
  @IsString() objet: string;
  @IsOptional() @IsUUID() entiteId?: string | null;
  @IsOptional() @IsUUID() dossierCibleId?: string | null;
  @IsOptional() @IsString() description?: string | null;
  @IsOptional() @IsDateString() dateDebutExtreme?: string | null;
  @IsOptional() @IsDateString() dateFinExtreme?: string | null;
}

class ModifierVersementDto implements ModifierVersementData {
  @IsOptional() @IsString() objet?: string;
  @IsOptional() @IsString() description?: string | null;
  @IsOptional() @IsUUID() entiteId?: string | null;
  @IsOptional() @IsUUID() dossierCibleId?: string | null;
  @IsOptional() @IsDateString() dateDebutExtreme?: string | null;
  @IsOptional() @IsDateString() dateFinExtreme?: string | null;
}

class ClasserVersementDto {
  @IsString() codeArchivage: string;
  @IsUUID() dossierParentId: string;
  @IsOptional() @IsUUID() categorieConservationId?: string | null;
}

@Controller('ged/versements')
export class GedVersementsController {
  constructor(private readonly versementsService: GedVersementsService) {}

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser, @Query('brouillons') brouillons?: string) {
    return this.versementsService.findAll(user, brouillons === 'true');
  }

  // v8.6.11 : direction versante proposée et, pour l'archiviste, liste des directions.
  @Get('options/creation')
  options(@CurrentUser() user: AuthenticatedUser) {
    return this.versementsService.optionsVersement(user);
  }

  @Get('bannette/a-traiter')
  findATraiter(@CurrentUser() user: AuthenticatedUser) {
    return this.versementsService.findATraiter(user);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.versementsService.findOne(id, user);
  }

  @Post()
  create(@Body() dto: CreerVersementDto, @CurrentUser() user: AuthenticatedUser) {
    return this.versementsService.create(dto, user);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: ModifierVersementDto, @CurrentUser() user: AuthenticatedUser) {
    return this.versementsService.update(id, dto, user);
  }

  @Post(':id/soumettre')
  soumettre(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.versementsService.soumettre(id, user);
  }

  @Post(':id/classer')
  classer(@Param('id') id: string, @Body() dto: ClasserVersementDto, @CurrentUser() user: AuthenticatedUser) {
    return this.versementsService.classer(id, dto, user);
  }

  @Post(':id/annuler')
  annuler(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.versementsService.annuler(id, user);
  }

  @Delete(':id/documents/:documentId')
  retirerDocument(
    @Param('id') id: string,
    @Param('documentId') documentId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.versementsService.retirerDocument(id, documentId, user);
  }
}
