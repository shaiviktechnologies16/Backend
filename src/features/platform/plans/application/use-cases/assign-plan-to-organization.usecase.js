export class AssignPlanToOrganizationUseCase {
  constructor(planRepository, organizationModelEntitlementService = null) {
    this.planRepository = planRepository;
    this.organizationModelEntitlementService =
      organizationModelEntitlementService;
  }

  async execute(organizationId, planId) {
    const plan = await this.planRepository.assignToOrganization(
      organizationId,
      planId,
    );

    if (this.organizationModelEntitlementService && plan?.id) {
      try {
        await this.organizationModelEntitlementService.syncOrganizationModelEntitlements(
          {
            organizationId,
            planId: plan.id,
            planCode: plan.code,
            strict: true,
          },
        );
      } catch (err) {
        console.error(
          "Failed to sync AI model entitlements on manual plan assignment:",
          err?.message || err,
        );
      }
    }

    return plan;
  }
}
