import { asyncHandler } from "../../../../common/utils/asyncHandler.js";
import { ValidationError } from "../../../../common/errors/ValidationError.js";

export const createPublicEnquiryController = ({
  createPublicEnquiryUseCase,
}) => {
  return {
    create: asyncHandler(async (req, res) => {
      const {
        projectId,
        name,
        phone,
        email,
        company,
        requirement,
        metadata,
      } = req.body || {};

      if (
        typeof projectId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          projectId,
        )
      ) {
        throw new ValidationError("A valid project ID is required.");
      }

      if (typeof name !== "string" || !name.trim()) {
        throw new ValidationError("Name is required.");
      }

      if (typeof phone !== "string" || !phone.trim()) {
        throw new ValidationError("Phone number is required.");
      }

      if (name.trim().length > 120 || phone.trim().length > 32) {
        throw new ValidationError(
          "Name or phone number exceeds the allowed length.",
        );
      }
      if (
        email &&
        (typeof email !== "string" ||
          email.trim().length > 254 ||
          !/^\S+@\S+\.\S+$/.test(email.trim()))
      ) {
        throw new ValidationError("Enter a valid email address.");
      }
      if (company && (typeof company !== "string" || company.trim().length > 160)) {
        throw new ValidationError("Company name must be 160 characters or fewer.");
      }
      if (
        requirement &&
        (typeof requirement !== "string" || requirement.trim().length > 5000)
      ) {
        throw new ValidationError(
          "Requirement must be 5,000 characters or fewer.",
        );
      }

      const safeMetadata = {};
      const allowedMetadataKeys = new Set([
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "pageUrl",
        "referrer",
      ]);
      if (metadata && typeof metadata === "object" && !Array.isArray(metadata)) {
        for (const [key, value] of Object.entries(metadata)) {
          if (allowedMetadataKeys.has(key) && typeof value === "string") {
            safeMetadata[key] = value.slice(0, 300);
          }
        }
      }

      const result = await createPublicEnquiryUseCase.execute({
        projectId,
        name: name.trim(),
        phone: phone.trim(),
        email: email ? email.trim() : null,
        company: company ? company.trim() : null,
        requirement: requirement ? requirement.trim() : null,
        metadata: safeMetadata,
      });

      res.status(201).json({
        success: true,
        data: {
          lead: result.lead,
          whatsapp: result.whatsapp
            ? { sent: Boolean(result.whatsapp.sent) }
            : null,
        },
      });
    }),
  };
};
