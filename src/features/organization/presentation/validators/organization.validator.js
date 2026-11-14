import Joi from "joi";
import { validate } from "../../../../common/middleware/validate.middleware.js";

export const createOrganizationValidator = validate(
  Joi.object({
    name: Joi.string().trim().min(3).max(100).required(),
    ownerEmail: Joi.string().trim().email().required(),
    website: Joi.string().uri().allow("").optional(),
    logo: Joi.string().uri().allow("").optional(),
    description: Joi.string().max(500).allow("").optional(),
    permissions: Joi.array().items(Joi.string().uuid()).default([]),
  }),
);

export const updateOrganizationValidator = validate(
  Joi.object({
    name: Joi.string().trim().min(3).max(100).optional(),
    ownerId: Joi.string().uuid().allow(null).optional(),
    website: Joi.string().uri().allow("").optional(),
    logo: Joi.string().uri().allow("").optional(),
    description: Joi.string().max(500).allow("").optional(),
    status: Joi.string().valid("ACTIVE", "INACTIVE").optional(),
  }).min(1),
);
