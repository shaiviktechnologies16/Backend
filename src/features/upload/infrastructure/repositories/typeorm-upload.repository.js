import { UploadRepository } from "../../domain/repositories/upload.repository.js";
import { Upload } from "../../domain/entities/upload.entity.js";
import { UploadOrmEntity } from "../database/upload.orm-entity.js";

export class TypeOrmUploadRepository extends UploadRepository {
  constructor(dataSource) {
    super();

    this.dataSource = dataSource;
    this.repository = dataSource.getRepository(UploadOrmEntity);
  }

  async nextImageSerial() {
    try {
      const [row] = await this.dataSource.query(
        "SELECT nextval('uploaded_image_serial_seq') AS serial",
      );
      return String(row.serial);
    } catch (error) {
      const databaseCode = error?.driverError?.code || error?.code;
      if (databaseCode !== "42P01") throw error;

      // A deployment with RUN_MIGRATIONS=false may reach uploads before its
      // migration runner. Create only this non-data sequence as a safe fallback.
      await this.dataSource.query(`
        CREATE SEQUENCE IF NOT EXISTS uploaded_image_serial_seq
        START WITH 1000000000
        INCREMENT BY 1
        MINVALUE 1000000000
        MAXVALUE 9999999999
        CACHE 1
      `);
      const [row] = await this.dataSource.query(
        "SELECT nextval('uploaded_image_serial_seq') AS serial",
      );
      return String(row.serial);
    }
  }

  getRepository(manager = null) {
    return manager ? manager.getRepository(UploadOrmEntity) : this.repository;
  }

  toDomain(entity) {
    if (!entity) {
      return null;
    }

    return new Upload({
      id: entity.id,
      purpose: entity.purpose,
      uploadedBy: entity.uploadedBy,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      originalName: entity.originalName,
      mimeType: entity.mimeType,
      size: entity.size,
      storageProvider: entity.storageProvider,
      storageKey: entity.storageKey,
      storageUrl: entity.storageUrl,
      sourceUrl: entity.sourceUrl,
      status: entity.status,
      metadata: entity.metadata,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    });
  }

  async create(upload, manager = null) {
    const repository = this.getRepository(manager);

    const entity = repository.create({
      purpose: upload.purpose,
      uploadedBy: upload.uploadedBy,
      organizationId: upload.organizationId,
      projectId: upload.projectId,
      originalName: upload.originalName,
      mimeType: upload.mimeType,
      size: upload.size,
      storageProvider: upload.storageProvider,
      storageKey: upload.storageKey,
      storageUrl: upload.storageUrl,
      sourceUrl: upload.sourceUrl,
      status: upload.status,
      metadata: upload.metadata,
    });

    const saved = await repository.save(entity);

    return this.toDomain(saved);
  }

  async findById(id, manager = null) {
    const repository = this.getRepository(manager);

    const entity = await repository.findOne({
      where: {
        id,
      },
    });

    return this.toDomain(entity);
  }

  async update(upload, manager = null) {
    const repository = this.getRepository(manager);

    await repository.update(upload.id, {
      purpose: upload.purpose,
      uploadedBy: upload.uploadedBy,
      organizationId: upload.organizationId,
      projectId: upload.projectId,
      originalName: upload.originalName,
      mimeType: upload.mimeType,
      size: upload.size,
      storageProvider: upload.storageProvider,
      storageKey: upload.storageKey,
      storageUrl: upload.storageUrl,
      sourceUrl: upload.sourceUrl,
      status: upload.status,
      metadata: upload.metadata,
    });

    return this.findById(upload.id, manager);
  }

  async findByPurpose(
    { purpose, uploadedBy = null, limit = 50, offset = 0 },
    manager = null,
  ) {
    const repository = this.getRepository(manager);

    const where = { purpose };
    if (uploadedBy) {
      where.uploadedBy = uploadedBy;
    }

    const [entities, total] = await repository.findAndCount({
      where,
      order: { createdAt: "DESC" },
      take: limit,
      skip: offset,
    });

    return {
      uploads: entities.map((entity) => this.toDomain(entity)),
      total,
    };
  }

  async listManaged({
    page = 1,
    limit = 25,
    search = "",
    kind = "all",
    organizationId = null,
    dateFrom = null,
    dateToExclusive = null,
  } = {}) {
    const query = this.repository
      .createQueryBuilder("upload")
      .leftJoin(
        "organizations",
        "organization",
        "organization.id = upload.organization_id",
      )
      .leftJoin("users", "uploader", "uploader.id = upload.uploaded_by")
      .where("upload.status = :status", { status: "UPLOADED" })
      .andWhere("upload.source_url IS NULL");

    if (search)
      query.andWhere("upload.original_name ILIKE :search", {
        search: `%${search}%`,
      });
    if (organizationId)
      query.andWhere("upload.organization_id = :organizationId", {
        organizationId,
      });
    if (kind === "images") query.andWhere("upload.mime_type ILIKE 'image/%'");
    if (kind === "files")
      query.andWhere(
        "(upload.mime_type IS NULL OR upload.mime_type NOT ILIKE 'image/%')",
      );
    if (kind === "videos") query.andWhere("upload.mime_type ILIKE 'video/%'");
    if (kind === "audio") query.andWhere("upload.mime_type ILIKE 'audio/%'");
    if (kind === "documents")
      query.andWhere("upload.mime_type IN (:...documentTypes)", {
        documentTypes: [
          "application/pdf",
          "application/msword",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "application/vnd.ms-excel",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "application/vnd.ms-powerpoint",
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          "text/plain",
          "text/csv",
        ],
      });
    if (dateFrom)
      query.andWhere("upload.created_at >= :dateFrom", { dateFrom });
    if (dateToExclusive)
      query.andWhere("upload.created_at < :dateToExclusive", {
        dateToExclusive,
      });

    const total = await query.getCount();
    const entities = await query
      .select([
        "upload.id AS id",
        "upload.purpose AS purpose",
        'upload.uploaded_by AS "uploadedBy"',
        'upload.organization_id AS "organizationId"',
        'upload.project_id AS "projectId"',
        'upload.original_name AS "originalName"',
        'upload.mime_type AS "mimeType"',
        "upload.size AS size",
        'upload.storage_provider AS "storageProvider"',
        'upload.storage_key AS "storageKey"',
        'upload.storage_url AS "storageUrl"',
        'upload.created_at AS "createdAt"',
        'upload.updated_at AS "updatedAt"',
        'organization.name AS "organizationName"',
        'uploader.name AS "uploadedByName"',
      ])
      .orderBy("upload.created_at", "DESC")
      .skip((page - 1) * limit)
      .take(limit)
      .getRawMany();
    return { items: entities, total };
  }

  async getManagedSummary() {
    const rows = await this.repository
      .createQueryBuilder("upload")
      .select("COUNT(*)", "count")
      .addSelect("COALESCE(SUM(upload.size::bigint), 0)", "bytes")
      .addSelect(
        "COUNT(*) FILTER (WHERE upload.mime_type ILIKE 'image/%')",
        "images",
      )
      .addSelect(
        "COALESCE(SUM(upload.size::bigint) FILTER (WHERE upload.mime_type ILIKE 'image/%'), 0)",
        "imageBytes",
      )
      .addSelect("upload.mime_type", "mimeType")
      .where("upload.status = :status", { status: "UPLOADED" })
      .andWhere("upload.source_url IS NULL")
      .groupBy("upload.mime_type")
      .getRawMany();
    const totals = rows.reduce(
      (result, row) => ({
        count: result.count + Number(row.count || 0),
        bytes: result.bytes + Number(row.bytes || 0),
        images: result.images + Number(row.images || 0),
        imageBytes: result.imageBytes + Number(row.imageBytes || 0),
      }),
      { count: 0, bytes: 0, images: 0, imageBytes: 0 },
    );
    return { ...totals, byType: rows };
  }

  async deleteManaged(id) {
    const result = await this.repository.update(
      { id, status: "UPLOADED" },
      { status: "DELETED" },
    );
    return Boolean(result.affected);
  }
}
