import { AgentDomain } from "../constants/agent-domain.js";

const DOMAIN_DEFINITIONS = Object.freeze({
  [AgentDomain.GENERAL]: {
    key: AgentDomain.GENERAL,
    label: "General assistant",
    capabilityPrompt:
      "Use the configured knowledge and tools for this agent. Do not invent domain data.",
    responseCardTypes: ["text", "source"],
  },
  [AgentDomain.FOOD]: {
    key: AgentDomain.FOOD,
    label: "Food and restaurant assistant",
    capabilityPrompt:
      "When food tools are enabled, use real availability, pricing, restaurant, offer, and cart data. Never claim an item was added or ordered unless the tool confirms it. Checkout and payment remain outside the assistant unless an explicitly enabled tool supports them.",
    responseCardTypes: ["text", "product", "restaurant", "offer", "cart", "source"],
  },
  [AgentDomain.SERVICES]: {
    key: AgentDomain.SERVICES,
    label: "Services assistant",
    capabilityPrompt:
      "Use service catalog, availability, pricing, booking, and lead tools when enabled. Never confirm a booking or payment without a successful tool result.",
    responseCardTypes: ["text", "service", "provider", "booking", "lead", "source"],
  },
  [AgentDomain.ECOMMERCE]: {
    key: AgentDomain.ECOMMERCE,
    label: "E-commerce assistant",
    capabilityPrompt:
      "Use real catalog, inventory, pricing, promotion, and cart tools when enabled. Never promise stock, discounts, or order completion without tool confirmation.",
    responseCardTypes: ["text", "product", "promotion", "cart", "order", "source"],
  },
  [AgentDomain.REAL_ESTATE]: {
    key: AgentDomain.REAL_ESTATE,
    label: "Real-estate assistant",
    capabilityPrompt:
      "Use real property, availability, pricing, and enquiry tools when enabled. Do not invent listings, availability, legal terms, or transaction status.",
    responseCardTypes: ["text", "property", "agent", "enquiry", "source"],
  },
});

export class AgentDomainRegistry {
  static resolve(domainKey) {
    return DOMAIN_DEFINITIONS[domainKey] ?? DOMAIN_DEFINITIONS[AgentDomain.GENERAL];
  }

  static has(domainKey) {
    return Boolean(DOMAIN_DEFINITIONS[domainKey]);
  }

  static list() {
    return Object.values(DOMAIN_DEFINITIONS);
  }
}
