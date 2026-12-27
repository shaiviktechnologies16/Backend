export class GetPlansUseCase {
  constructor(planRepository) {
    this.planRepository = planRepository;
  }

  async execute() {
    const plans = await this.planRepository.findAll();

    const result = [];
    for (const plan of plans) {
      const usageLimit = await this.planRepository.findUsageLimit(plan.id);
      const aiModels = await this.planRepository.findModelsByPlan(plan.id);

      result.push({
        ...plan,
        usageLimit,
        aiModels,
        aiModelIds: aiModels.map((m) => m.id),
      });
    }

    return result;
  }
}
