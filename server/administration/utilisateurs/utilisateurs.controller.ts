import { Body, Controller, Get, Param, Patch, Post, UseGuards, Req } from '@nestjs/common';
import type { Request } from 'express';
import { IsEmail, IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../auth/strategies/jwt.strategy';
import { AuthorizationService } from '../permissions/authorization.service';
import { PermissionsGuard } from '../permissions/permissions.guard';
import { RequirePermission } from '../permissions/require-permission.decorator';
import { CreerUtilisateurInput, UtilisateursService } from './utilisateurs.service';
import type { Utilisateur } from './entities/utilisateur.entity';

class CreerUtilisateurDto implements CreerUtilisateurInput {
  @IsString() email: string;
  @IsString() nom: string;
  @IsString() prenom: string;
  @IsOptional() @IsUUID() entiteId?: string | null;
  @IsOptional() @IsUUID() fonctionId?: string | null;
  @IsOptional() @IsString() matricule?: string | null;
  @IsOptional() @IsString() telephone?: string | null;
}

class UpdateUtilisateurDto {
  // v8.6.8 : l'adresse de connexion peut être corrigée par l'administrateur.
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsUUID() entiteId?: string | null;
  @IsOptional() @IsUUID() fonctionId?: string | null;
  @IsOptional() @IsString() matricule?: string | null;
  @IsOptional() @IsString() telephone?: string | null;
  @IsOptional() @IsString() nom?: string;
  @IsOptional() @IsString() prenom?: string;
  @IsOptional() @IsIn(['actif', 'inactif', 'suspendu']) statut?: string;
  @IsOptional() @IsString() photoUrl?: string | null;
}

@Controller('administration/utilisateurs')
@UseGuards(PermissionsGuard)
export class UtilisateursController {
  constructor(
    private readonly utilisateursService: UtilisateursService,
    private readonly authorization: AuthorizationService,
  ) {}

  // Liste des agents de l'organisation de l'appelant (jamais une autre : pas de
  // paramètre organisationId côté client).
  // - Avec 'utilisateurs/consulter' (administration) : fiches complètes.
  // - Sans : annuaire réduit (nom, prénom, entité, fonction, statut), sans
  //   e-mail, téléphone ni matricule. Les sélecteurs d'agents (imputation d'un
  //   courrier, participants d'une mission, viseurs…) n'ont besoin que de cela.
  //   Test de sécurité SENUM-CYB-SIM-2026-001, constat V1.
  @Get()
  async findByOrganisation(@CurrentUser() user: AuthenticatedUser) {
    const utilisateurs = await this.utilisateursService.findByOrganisation(user.organisationId);
    if (await this.authorization.hasPermission(user.id, 'utilisateurs', 'consulter', null)) return utilisateurs;
    return utilisateurs.map(({ id, nom, prenom, entiteId, fonctionId, statut }) => ({ id, nom, prenom, entiteId, fonctionId, statut }));
  }

  @Get('moi')
  moi(@CurrentUser() user: AuthenticatedUser) {
    return this.utilisateursService.findOne(user.id);
  }

  @Get(':id')
  @RequirePermission('utilisateurs', 'consulter')
  findOne(@Param('id') id: string) {
    return this.utilisateursService.findOne(id);
  }

  @Post()
  @RequirePermission('utilisateurs', 'creer', 'entiteId')
  creer(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreerUtilisateurDto) {
    return this.utilisateursService.creerUtilisateur(user.organisationId, dto);
  }

  @Post(':id/reinitialiser-mot-de-passe')
  @RequirePermission('utilisateurs', 'modifier')
  reinitialiserMotDePasse(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    return this.utilisateursService.reinitialiserMotDePasse(id, user.organisationId, { id: user.id, ip: req.ip });
  }

  @Patch(':id')
  @RequirePermission('utilisateurs', 'modifier')
  update(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpdateUtilisateurDto) {
    return this.utilisateursService.update(id, dto as Partial<Utilisateur>, user.organisationId);
  }
}
