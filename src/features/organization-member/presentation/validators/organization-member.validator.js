import Joi from "joi";
import { validate } from "../../../../common/middleware/validate.middleware.js";

const organizationMemberRoles = ["ADMIN", "MEMBER", "VIEWER"];

export const addMemberValidator = validate(
  Joi.object({
    organizationId: Joi.string().uuid().optional(),
    email: Joi.string().trim().email().required(),
    role: Joi.string()
      .valid(...organizationMemberRoles)
      .default("MEMBER"),
  }),
);

export const updateMemberRoleValidator = validate(
  Joi.object({
    organizationId: Joi.string().uuid().optional(),
    role: Joi.string()
      .valid(...organizationMemberRoles)
      .required(),
  }),
);
