export class OrganizationFeatureAccessController {
  constructor({
    getOrganizationFeatureAccessUseCase,
    updateOrganizationFeatureAccessUseCase,
  }) {
    this.getOrganizationFeatureAccessUseCase =
      getOrganizationFeatureAccessUseCase;

    this.updateOrganizationFeatureAccessUseCase =
      updateOrganizationFeatureAccessUseCase;
  }

  async get(req, res, next) {
    try {
      const { organizationId } = req.params;

      const result =
        await this.getOrganizationFeatureAccessUseCase.execute(organizationId);

      return res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  async update(req, res, next) {
    try {
      const { organizationId } = req.params;

      const result = await this.updateOrganizationFeatureAccessUseCase.execute({
        ...req.body,
        // Authorization is checked against the route organization. Do not let
        // request JSON retarget the update to another organization.
        organizationId,
      });

      return res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }
}
