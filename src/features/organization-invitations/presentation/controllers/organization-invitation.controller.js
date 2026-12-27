export class OrganizationInvitationController {
  constructor(
    createOrganizationInvitationUseCase,
    validateOrganizationInvitationUseCase,
    acceptOrganizationInvitationUseCase,
    listOrganizationInvitationsUseCase,
    resendOrganizationInvitationUseCase,
    deleteOrganizationInvitationUseCase,
  ) {
    this.createOrganizationInvitationUseCase =
      createOrganizationInvitationUseCase;

    this.validateOrganizationInvitationUseCase =
      validateOrganizationInvitationUseCase;

    this.acceptOrganizationInvitationUseCase =
      acceptOrganizationInvitationUseCase;

    this.listOrganizationInvitationsUseCase =
      listOrganizationInvitationsUseCase;

    this.resendOrganizationInvitationUseCase =
      resendOrganizationInvitationUseCase;

    this.deleteOrganizationInvitationUseCase =
      deleteOrganizationInvitationUseCase;
  }

  deleteInvitation = async (req, res, next) => {
    try {
      const result = await this.deleteOrganizationInvitationUseCase.execute({
        invitationId: req.params.invitationId,
        organizationId: req.context.organization.id,
      });

      return res.status(200).json({
        success: true,
        message: "Invitation deleted successfully.",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  listInvitations = async (req, res, next) => {
    try {
      const invitations =
        await this.listOrganizationInvitationsUseCase.execute(
          req.context.organization.id,
        );

      return res.status(200).json({
        success: true,
        data: invitations,
      });
    } catch (error) {
      next(error);
    }
  };

  resendInvitation = async (req, res, next) => {
    try {
      const invitation =
        await this.resendOrganizationInvitationUseCase.execute({
          invitationId: req.params.invitationId,
          organizationId: req.context.organization.id,
          requestedBy: req.user?.id,
        });

      return res.status(200).json({
        success: true,
        message: "Invitation email resent successfully.",
        data: invitation,
      });
    } catch (error) {
      next(error);
    }
  };

  createInvitation = async (req, res, next) => {
    try {
      const invitation = await this.createOrganizationInvitationUseCase.execute(
        {
          organizationId: req.context.organization.id,
          email: req.body.email,
          role: req.body.role,
          permissionIds: req.body.permissionIds || [],
          createdBy: req.user.id,
        },
      );

      return res.status(201).json({
        success: true,
        message: "Organization invitation created successfully.",
        data: invitation,
      });
    } catch (error) {
      next(error);
    }
  };

  validateInvitation = async (req, res, next) => {
    try {
      const invitation =
        await this.validateOrganizationInvitationUseCase.execute(
          req.params.token,
        );

      return res.status(200).json({
        success: true,
        data: invitation,
      });
    } catch (error) {
      next(error);
    }
  };

  acceptInvitation = async (req, res, next) => {
    try {
      const { name, password } = req.body || {};

      const userId = req.user?.id;

      const result = await this.acceptOrganizationInvitationUseCase.execute({
        token: req.params.token,
        name,
        password,
        userId,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };
}
