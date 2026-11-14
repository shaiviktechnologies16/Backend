const QUERY_STOP_WORDS = new Set([
  "a",
  "an",
  "are",
  "can",
  "could",
  "do",
  "does",
  "give",
  "how",
  "i",
  "is",
  "me",
  "my",
  "please",
  "provide",
  "tell",
  "the",
  "to",
  "what",
  "you",
  "your",
]);

const QUERY_SYNONYM_GROUPS = [
  ["mobile", "phone", "telephone", "cell", "cellphone"],
  ["contact", "reach", "call", "phone", "mobile", "telephone"],
  ["email", "mail"],
  ["website", "site", "url", "domain"],
  ["owner", "owns", "founder", "proprietor", "ceo"],
  ["address", "location", "office"],
  ["support", "help", "customer", "care"],
];

const SYNONYMS_BY_TERM = new Map();
for (const group of QUERY_SYNONYM_GROUPS) {
  const mergedGroup = [
    ...new Set([
      ...group,
      ...group.flatMap((term) => SYNONYMS_BY_TERM.get(term) || []),
    ]),
  ];
  for (const term of mergedGroup) {
    SYNONYMS_BY_TERM.set(term, mergedGroup);
  }
}

/**
 * Build a parameter value for PostgreSQL to_tsquery using only sanitized
 * lexemes. Exact web-search matching remains preferred; this OR query is the
 * recall fallback for short questions and contact-information synonyms.
 */
export function expandKnowledgeSearchQuery(query) {
  const tokens = String(query || "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) || [];
  const terms = new Set();

  for (const token of tokens) {
    if (token.length > 1 && !QUERY_STOP_WORDS.has(token)) {
      terms.add(token);
    }

    for (const synonym of SYNONYMS_BY_TERM.get(token) || []) {
      terms.add(synonym);
    }

    if (terms.size >= 24) break;
  }

  if (terms.size === 0) return null;

  return [...terms].slice(0, 24).map((term) => `'${term}'`).join(" | ");
}
