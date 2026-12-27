import Joi from "joi";

export const updateOrganizationFeatureAccessValidator = Joi.object({
  feature: Joi.string()
    .valid("WHATSAPP", "WHITE_LABEL_BRANDING")
    .required(),

  enabled: Joi.boolean().required(),
});
