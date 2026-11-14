import Joi from "joi";

const decimalInput = Joi.alternatives().try(
  Joi.string().trim().max(32),
  Joi.number().min(0),
);

const clientSchema = Joi.object({
  id: Joi.string().uuid().allow(null, ""),
  companyName: Joi.string().trim().min(1).max(255).required(),
  contactPerson: Joi.string().trim().allow("").max(255),
  email: Joi.string().trim().email({ tlds: { allow: false } }).allow(""),
  phone: Joi.string().trim().allow("").max(80),
  billingAddress: Joi.string().trim().allow("").max(4000),
  gstin: Joi.string().trim().allow("").max(30),
});

const itemSchema = Joi.object({
  serviceName: Joi.string().trim().min(1).max(255).required(),
  description: Joi.string().allow("").max(4000),
  quantity: decimalInput.required(),
  unitPrice: decimalInput.required(),
});

const milestoneSchema = Joi.object({
  label: Joi.string().trim().min(1).max(255).required(),
  paymentType: Joi.string().valid("PERCENTAGE", "FIXED").required(),
  percentage: decimalInput.allow(null, ""),
  amount: decimalInput.allow(null, ""),
});

export const quotationPayloadSchema = Joi.object({
  quotationDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  validUntil: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  projectTitle: Joi.string().trim().min(1).max(255).required(),
  projectDescription: Joi.string().allow("").max(8000),
  projectCategory: Joi.string().allow("").max(100),
  currency: Joi.string().uppercase().length(3).default("INR"),
  deliveryTimeline: Joi.string().allow("").max(255),
  companyDetails: Joi.object({
    companyName: Joi.string().allow("").max(255),
    address: Joi.string().allow("").max(2000),
    phone: Joi.string().allow("").max(80),
    email: Joi.string().allow("").max(255),
    website: Joi.string().allow("").max(255),
    gstin: Joi.string().allow("").max(30),
    authorizedSignatory: Joi.string().allow("").max(255),
    logo: Joi.string().allow("").max(1000),
  }).unknown(false),
  client: clientSchema.required(),
  projectScope: Joi.object({
    overview: Joi.string().allow("").max(8000),
    scopeOfWork: Joi.string().allow("").max(8000),
    websitePages: Joi.array().items(Joi.string()),
    includedFeatures: Joi.array().items(Joi.string()),
    technologyStack: Joi.array().items(Joi.string()),
    deliverables: Joi.string().allow("").max(8000),
    developmentTimeline: Joi.string().allow("").max(8000),
    clientResponsibilities: Joi.string().allow("").max(8000),
    exclusions: Joi.string().allow("").max(8000),
    supportAndMaintenance: Joi.string().allow("").max(8000),
    termsAndConditions: Joi.string().allow("").max(12000),
  }).unknown(false),
  items: Joi.array().items(itemSchema).min(1).max(100).required(),
  discountType: Joi.string().valid("NONE", "PERCENTAGE", "FIXED").default("NONE"),
  discountValue: decimalInput.default("0"),
  discountLabel: Joi.string().allow("").max(160),
  taxRate: decimalInput.default("0"),
  milestones: Joi.array().items(milestoneSchema).min(1).max(30).required(),
}).unknown(false);

export const quotationStatusSchema = Joi.object({
  status: Joi.string().valid("SENT", "ACCEPTED", "REJECTED").required(),
  note: Joi.string().allow("").max(500),
}).unknown(false);

export const quotationInvoiceRetrySchema = Joi.object({
  recipientPhone: Joi.string().trim().allow("").max(80),
}).unknown(false);

export const quotationPaymentSchema = Joi.object({
  amount: Joi.string().trim().max(32).pattern(/^\d+(?:\.\d{1,2})?$/).required(),
  paymentDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  paymentMethod: Joi.string().valid("UPI", "BANK_TRANSFER", "CASH", "CARD", "CHEQUE", "RAZORPAY", "OTHER").required(),
  milestoneLabel: Joi.string().trim().min(1).max(255).required(),
  referenceNumber: Joi.string().trim().allow("").max(255),
  recipientPhone: Joi.string().trim().allow("").max(80),
}).unknown(false);

export const validateQuotationPayload = (req, res, next) => {
  const { error, value } = quotationPayloadSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: false,
  });
  if (error) {
    return res.status(400).json({
      success: false,
      error: { code: "VALIDATION_ERROR", message: error.details.map((item) => item.message).join("; ") },
    });
  }
  req.body = value;
  return next();
};

export const validateQuotationStatus = (req, res, next) => {
  const { error, value } = quotationStatusSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: false,
  });
  if (error) {
    return res.status(400).json({
      success: false,
      error: { code: "VALIDATION_ERROR", message: error.details.map((item) => item.message).join("; ") },
    });
  }
  req.body = value;
  return next();
};

export const validateQuotationInvoiceRetry = (req, res, next) => {
  const { error, value } = quotationInvoiceRetrySchema.validate(req.body || {}, {
    abortEarly: false,
    stripUnknown: false,
  });
  if (error) {
    return res.status(400).json({
      success: false,
      error: { code: "VALIDATION_ERROR", message: error.details.map((item) => item.message).join("; ") },
    });
  }
  req.body = value;
  return next();
};

export const validateQuotationPayment = (req, res, next) => {
  const { error, value } = quotationPaymentSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: false,
  });
  if (error) {
    return res.status(400).json({
      success: false,
      error: { code: "VALIDATION_ERROR", message: error.details.map((item) => item.message).join("; ") },
    });
  }
  req.body = value;
  return next();
};
