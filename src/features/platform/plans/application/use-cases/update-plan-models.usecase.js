export class UpdatePlanModelsUseCase {
  constructor(planRepository) {
    this.planRepository = planRepository;
  }

  async execute(planId, aiModelIds = []) {
    if (!planId) {
      throw new Error("Plan ID is required.");
    }

    const aiModels = await this.planRepository.updatePlanModels(
      planId,
      aiModelIds,
    );

    const plan = await this.planRepository.findById(planId);
    const usageLimit = await this.planRepository.findUsageLimit(planId);

    return {
      ...plan,
      usageLimit,
      aiModels,
      aiModelIds: aiModels.map((m) => m.id),
    };
  }
}
