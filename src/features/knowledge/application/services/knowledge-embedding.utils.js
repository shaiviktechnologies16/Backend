export const KNOWLEDGE_EMBEDDING_DIMENSIONS = 768;

export function getActiveKnowledgeEmbeddingModel(models = []) {
  return (
    models.find(
      (model) =>
        model.capability === "EMBEDDING" &&
        model.status === "ACTIVE" &&
        model.id &&
        model.provider &&
        model.model,
    ) || null
  );
}

export function normalizeKnowledgeEmbedding(embedding) {
  if (!Array.isArray(embedding) && !ArrayBuffer.isView(embedding)) {
    return null;
  }

  const values = Array.from(embedding);
  if (
    values.length !== KNOWLEDGE_EMBEDDING_DIMENSIONS ||
    values.some((value) => typeof value !== "number" || !Number.isFinite(value))
  ) {
    return null;
  }

  return values;
}
