import { OrganizationFeatureAccessRepository } from "../../domain/repositories/organization-feature-access.repository.js";
import { OrganizationFeatureAccess } from "../../domain/entities/organization-feature-access.entity.js";
import { AppError } from "../../../../../common/errors/AppError.js";

export class OrganizationFeatureAccessRepositoryImpl extends OrganizationFeatureAccessRepository {
  constructor(dataSource) {
    super();

    this.repository = dataSource.getRepository("OrganizationFeatureAccess");
    this.organizationRepository = dataSource.getRepository("Organization");
  }

  async resolveOrganizationId(idOrSlug) {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idOrSlug)) {
      return idOrSlug;
    }
    const organization = await this.organizationRepository.findOne({
      select: { id: true },
      where: { slug: idOrSlug },
    });
    if (!organization) {
      throw new AppError("Organization not found.", 404, "ORGANIZATION_NOT_FOUND");
    }
    return organization.id;
  }

  toDomain(entity) {
    if (!entity) {
      return null;
    }

    return new OrganizationFeatureAccess({
      id: entity.id,
      organizationId: entity.organizationId,
      feature: entity.feature,
      enabled: entity.enabled,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    });
  }

  async findByOrganizationId(organizationId) {
    organizationId = await this.resolveOrganizationId(organizationId);
    const entities = await this.repository.find({
      where: {
        organizationId,
      },
      order: {
        createdAt: "ASC",
      },
    });

    return entities.map((entity) => this.toDomain(entity));
  }

  async findOne(organizationId, feature) {
    organizationId = await this.resolveOrganizationId(organizationId);
    const entity = await this.repository.findOne({
      where: {
        organizationId,
        feature,
      },
    });

    return this.toDomain(entity);
  }

  async isEnabled(organizationId, feature) {
    organizationId = await this.resolveOrganizationId(organizationId);
    const entity = await this.repository.findOne({
      where: {
        organizationId,
        feature,
        enabled: true,
      },
    });

    return !!entity;
  }

  async upsert(organizationId, feature, enabled) {
    organizationId = await this.resolveOrganizationId(organizationId);
    const existing = await this.repository.findOne({
      where: {
        organizationId,
        feature,
      },
    });

    if (existing) {
      existing.enabled = enabled;

      const saved = await this.repository.save(existing);

      return this.toDomain(saved);
    }

    const entity = this.repository.create({
      organizationId,
      feature,
      enabled,
    });

    const saved = await this.repository.save(entity);

    return this.toDomain(saved);
  }
}
