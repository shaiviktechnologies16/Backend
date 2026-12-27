import { OrganizationInvitationRepositoryImpl } from "./infrastructure/repositories/organization-invitation.repository.impl.js";
import { OrganizationInvitationPermissionRepositoryImpl } from "./infrastructure/repositories/organization-invitation-permission.repository.impl.js";
import { WorkspaceMemberPermissionRepositoryImpl } from "../workspace/members/infrastructure/repositories/workspace-member-permission.repository.impl.js";

import { CreateOrganizationInvitationUseCase } from "./application/use-cases/create-organization-invitation.usecase.js";
import { ValidateOrganizationInvitationUseCase } from "./application/use-cases/validate-organization-invitation.usecase.js";
import { AcceptOrganizationInvitationUseCase } from "./application/use-cases/accept-organization-invitation.usecase.js";
import { ListOrganizationInvitationsUseCase } from "./application/use-cases/list-organization-invitations.usecase.js";
import { ResendOrganizationInvitationUseCase } from "./application/use-cases/resend-organization-invitation.usecase.js";
import { DeleteOrganizationInvitationUseCase } from "./application/use-cases/delete-organization-invitation.usecase.js";

import { OrganizationInvitationController } from "./presentation/controllers/organization-invitation.controller.js";

export const createOrganizationInvitationModule = ({
  dataSource,
  organizationRepository,
  organizationMemberRepository,
  userRepository,
  passwordService,
  rbacRepository,
  emailService,
  getPlatformConfigUseCase,
}) => {
  const organizationInvitationRepository =
    new OrganizationInvitationRepositoryImpl(dataSource);

  const organizationInvitationPermissionRepository =
    new OrganizationInvitationPermissionRepositoryImpl(dataSource);

  const workspaceMemberPermissionRepository =
    new WorkspaceMemberPermissionRepositoryImpl(dataSource);

  const createOrganizationInvitationUseCase =
    new CreateOrganizationInvitationUseCase({
      organizationRepository,
      organizationMemberRepository,
      organizationInvitationRepository,
      organizationInvitationPermissionRepository,
      userRepository,
      emailService,
      getPlatformConfigUseCase,
    });

  const validateOrganizationInvitationUseCase =
    new ValidateOrganizationInvitationUseCase({
      organizationInvitationRepository,
      organizationRepository,
      userRepository,
    });

  const acceptOrganizationInvitationUseCase =
    new AcceptOrganizationInvitationUseCase({
      dataSource,
      userRepository,
      rbacRepository,
      organizationRepository,
      organizationMemberRepository,
      organizationInvitationRepository,
      organizationInvitationPermissionRepository,
      workspaceMemberPermissionRepository,
      passwordService,
    });

  const listOrganizationInvitationsUseCase =
    new ListOrganizationInvitationsUseCase({
      organizationInvitationRepository,
    });

  const resendOrganizationInvitationUseCase =
    new ResendOrganizationInvitationUseCase({
      dataSource,
      organizationRepository,
      organizationInvitationRepository,
      organizationInvitationPermissionRepository,
      userRepository,
      emailService,
      getPlatformConfigUseCase,
    });

  const deleteOrganizationInvitationUseCase =
    new DeleteOrganizationInvitationUseCase({
      organizationInvitationRepository,
      organizationInvitationPermissionRepository,
    });

  const organizationInvitationController = new OrganizationInvitationController(
    createOrganizationInvitationUseCase,
    validateOrganizationInvitationUseCase,
    acceptOrganizationInvitationUseCase,
    listOrganizationInvitationsUseCase,
    resendOrganizationInvitationUseCase,
    deleteOrganizationInvitationUseCase,
  );

  return {
    organizationInvitationRepository,
    organizationInvitationPermissionRepository,
    workspaceMemberPermissionRepository,
    createOrganizationInvitationUseCase,
    validateOrganizationInvitationUseCase,
    acceptOrganizationInvitationUseCase,
    listOrganizationInvitationsUseCase,
    resendOrganizationInvitationUseCase,
    deleteOrganizationInvitationUseCase,
    organizationInvitationController,
  };
};
