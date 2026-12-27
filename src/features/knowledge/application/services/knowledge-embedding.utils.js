export const KNOWLEDGE_EMBEDDING_DIMENSIONS = 768;

export function getActiveKnowledgeEmbeddingModel(models = []) {
  const candidates = models.filter(
    (model) =>
      model.capability === "EMBEDDING" &&
      model.status === "ACTIVE" &&
      model.id &&
      model.provider &&
      model.model,
  );

  return (
    candidates.find(
      (model) => String(model.provider).toLowerCase() !== "ollama",
    ) ||
    candidates[0] ||
    null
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
