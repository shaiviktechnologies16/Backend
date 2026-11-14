import { KnowledgeChunkRepository } from "../../domain/repositories/knowledge-chunk.repository.js";
import { KnowledgeChunk } from "../../domain/entities/knowledge-chunk.entity.js";
import { KnowledgeChunkOrmEntity } from "../database/knowledge-chunk.orm-entity.js";
import { expandKnowledgeSearchQuery } from "../../application/services/knowledge-query-expansion.util.js";

export class KnowledgeChunkRepositoryImpl extends KnowledgeChunkRepository {
  constructor(dataSource) {
    super();

    this.repository = dataSource.getRepository(KnowledgeChunkOrmEntity);
  }

  getRepository(manager = null) {
    return manager
      ? manager.getRepository(KnowledgeChunkOrmEntity)
      : this.repository;
  }

  toDomain(entity) {
    if (!entity) {
      return null;
    }

    return new KnowledgeChunk({
      id: entity.id,
      knowledgeSourceId: entity.knowledgeSourceId,
      projectId: entity.projectId,
      content: entity.content,
      chunkIndex: entity.chunkIndex,
      metadata: entity.metadata,
      embedding: entity.embedding,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    });
  }

  async createMany(chunks, manager = null) {
    if (!chunks.length) {
      return [];
    }

    const repository = this.getRepository(manager);

    if (chunks.every((chunk) => !chunk.embedding)) {
      const values = [];
      const valueGroups = chunks.map((chunk, index) => {
        const firstParameter = index * 5;
        values.push(
          chunk.knowledgeSourceId,
          chunk.projectId,
          chunk.content,
          chunk.chunkIndex,
          JSON.stringify(chunk.metadata || {}),
        );
        return `($${firstParameter + 1}, $${firstParameter + 2}, $${firstParameter + 3}, $${firstParameter + 4}, $${firstParameter + 5}::jsonb)`;
      });

      const rows = await repository.query(
        `
          INSERT INTO knowledge_chunks (
            knowledge_source_id,
            project_id,
            content,
            chunk_index,
            metadata
          )
          VALUES ${valueGroups.join(", ")}
          RETURNING
            id,
            knowledge_source_id AS "knowledgeSourceId",
            project_id AS "projectId",
            content,
            chunk_index AS "chunkIndex",
            metadata,
            created_at AS "createdAt",
            updated_at AS "updatedAt"
        `,
        values,
      );

      return rows.map((entity) => this.toDomain(entity));
    }

    const entities = chunks.map((chunk) =>
      repository.create({
        knowledgeSourceId: chunk.knowledgeSourceId,
        projectId: chunk.projectId,
        content: chunk.content,
        chunkIndex: chunk.chunkIndex,
        metadata: chunk.metadata,
        embedding: chunk.embedding,
      }),
    );

    const saved = await repository.save(entities);

    return saved.map((entity) => this.toDomain(entity));
  }

  async findByKnowledgeSourceId(knowledgeSourceId, manager = null) {
    const repository = this.getRepository(manager);

    const entities = await repository.find({
      where: {
        knowledgeSourceId,
      },
      order: {
        chunkIndex: "ASC",
      },
    });

    return entities.map((entity) => this.toDomain(entity));
  }

  async searchSimilar({
    projectId,
    embedding,
    embeddingModelId,
    limit = 5,
    similarityThreshold,
    manager = null,
  }) {
    const repository = this.getRepository(manager);

    const rows = await repository.query(
      `
        SELECT
          kc.id,
          kc.knowledge_source_id AS "knowledgeSourceId",
          ks.name AS "knowledgeSourceName",
          kc.project_id AS "projectId",
          kc.content,
          kc.chunk_index AS "chunkIndex",
          kc.metadata,
          kc.created_at AS "createdAt",
          kc.updated_at AS "updatedAt",
          1 - (kc.embedding <=> $1::vector) AS similarity
        FROM knowledge_chunks kc
        INNER JOIN knowledge_sources ks
          ON ks.id = kc.knowledge_source_id
        WHERE kc.project_id = $2
          AND ks.project_id = $2
          AND ks.status = 'READY'
          AND ks.deleted_at IS NULL
          AND kc.embedding IS NOT NULL
          AND kc.metadata->>'embeddingModelId' = $5
          AND 1 - (kc.embedding <=> $1::vector) >= $4
        ORDER BY kc.embedding <=> $1::vector
        LIMIT $3
      `,
      [
        JSON.stringify(embedding),
        projectId,
        limit,
        similarityThreshold,
        embeddingModelId,
      ],
    );

    return rows;
  }

  async searchFullText({ projectId, query, limit = 5, manager = null }) {
    if (!query?.trim()) return [];
    const repository = this.getRepository(manager);
    const expandedQuery = expandKnowledgeSearchQuery(query);

    const rows = await repository.query(
      `
        SELECT
          result.id,
          result."knowledgeSourceId",
          result."knowledgeSourceName",
          result."projectId",
          result.content,
          result."chunkIndex",
          result.metadata,
          result."createdAt",
          result."updatedAt",
          result.text_rank
        FROM (
          SELECT
            kc.id,
            kc.knowledge_source_id AS "knowledgeSourceId",
            ks.name AS "knowledgeSourceName",
            kc.project_id AS "projectId",
            kc.content,
            kc.chunk_index AS "chunkIndex",
            kc.metadata,
            kc.created_at AS "createdAt",
            kc.updated_at AS "updatedAt",
            to_tsvector('english', kc.content) @@ search_query.exact_query AS exact_match,
            ts_rank_cd(to_tsvector('english', kc.content), search_query.exact_query)
              + (ts_rank_cd(to_tsvector('english', kc.content), search_query.expanded_query) * 0.25) AS text_rank
          FROM knowledge_chunks kc
          INNER JOIN knowledge_sources ks
            ON ks.id = kc.knowledge_source_id
          CROSS JOIN LATERAL (
            SELECT
              websearch_to_tsquery('english', $1) AS exact_query,
              CASE
                WHEN $2::text IS NULL THEN ''::tsquery
                ELSE to_tsquery('english', $2)
              END AS expanded_query
          ) AS search_query
          WHERE kc.project_id = $3
            AND ks.project_id = $3
            AND ks.status = 'READY'
            AND ks.deleted_at IS NULL
            AND (
              to_tsvector('english', kc.content) @@ search_query.exact_query
              OR (
                numnode(search_query.expanded_query) > 0
                AND to_tsvector('english', kc.content) @@ search_query.expanded_query
              )
            )
        ) AS result
        ORDER BY result.exact_match DESC, result.text_rank DESC
        LIMIT $4
      `,
      [query.trim(), expandedQuery, projectId, limit],
    );

    return rows;
  }

  async searchHybrid({
    projectId,
    embedding,
    embeddingModelId,
    query,
    limit = 5,
    similarityThreshold = 0.3,
    rrfK = 60,
    manager = null,
    onRetrievalStatus = null,
  }) {
    const fetchLimit = limit * 2;
    const vectorSearch =
      embedding && embeddingModelId
        ? this.searchSimilar({
            projectId,
            embedding,
            embeddingModelId,
            limit: fetchLimit,
            similarityThreshold,
            manager,
          })
        : Promise.resolve(null);
    const textSearch = query
      ? this.searchFullText({
          projectId,
          query,
          limit: fetchLimit,
          manager,
        })
      : Promise.resolve(null);

    const [vectorOutcome, textOutcome] = await Promise.allSettled([
      vectorSearch,
      textSearch,
    ]);
    const vectorResults =
      vectorOutcome.status === "fulfilled" ? vectorOutcome.value || [] : [];
    const textResults =
      textOutcome.status === "fulfilled" ? textOutcome.value || [] : [];
    const vectorRequested = Boolean(embedding && embeddingModelId);
    const textRequested = Boolean(query?.trim());

    onRetrievalStatus?.({
      strategy: "vector",
      status:
        vectorOutcome.status === "rejected"
          ? "failed"
          : vectorOutcome.value === null
            ? "unavailable"
            : vectorResults.length
              ? "matched"
              : "empty",
      ...(vectorOutcome.status === "fulfilled"
        ? { count: vectorResults.length }
        : { errorCode: "VECTOR_QUERY_FAILED" }),
    });
    onRetrievalStatus?.({
      strategy: "full_text",
      status:
        textOutcome.status === "rejected"
          ? "failed"
          : textOutcome.value === null
            ? "unavailable"
            : textResults.length
              ? "matched"
              : "empty",
      ...(textOutcome.status === "fulfilled"
        ? { count: textResults.length }
        : { errorCode: "FULL_TEXT_QUERY_FAILED" }),
    });

    const vectorFailed =
      vectorRequested && vectorOutcome.status === "rejected";
    const textFailed = textRequested && textOutcome.status === "rejected";
    if (
      (vectorRequested || textRequested) &&
      (!vectorRequested || vectorFailed) &&
      (!textRequested || textFailed)
    ) {
      const error = new Error("Knowledge retrieval failed for all strategies.");
      error.code = "KNOWLEDGE_RETRIEVAL_FAILED";
      throw error;
    }

    const rrfScores = new Map();
    const itemMap = new Map();

    vectorResults.forEach((item, index) => {
      const rank = index + 1;
      const score = 1 / (rrfK + rank);
      rrfScores.set(item.id, (rrfScores.get(item.id) || 0) + score);
      if (!itemMap.has(item.id)) {
        itemMap.set(item.id, { ...item, rrfScore: 0 });
      }
    });

    textResults.forEach((item, index) => {
      const rank = index + 1;
      const score = 1 / (rrfK + rank);
      rrfScores.set(item.id, (rrfScores.get(item.id) || 0) + score);
      if (!itemMap.has(item.id)) {
        itemMap.set(item.id, { ...item, rrfScore: 0 });
      }
    });

    const fusedResults = Array.from(rrfScores.entries()).map(([id, score]) => {
      const item = itemMap.get(id);
      item.rrfScore = score;
      return item;
    });

    fusedResults.sort((a, b) => b.rrfScore - a.rrfScore);

    return fusedResults.slice(0, limit);
  }

  async deleteByKnowledgeSourceId(knowledgeSourceId, manager = null) {
    const repository = this.getRepository(manager);

    await repository.delete({
      knowledgeSourceId,
    });
  }
}
