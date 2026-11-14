import { asyncHandler } from "../../../../common/utils/asyncHandler.js";
import { ValidationError } from "../../../../common/errors/ValidationError.js";
import { ProjectResponse } from "../../../project/application/dto/responses/project.response.js";

export const createPublicProjectRequestController = ({
  submitProjectRequestUseCase,
}) => {
  return {
    submit: asyncHandler(async (req, res) => {
      const {
        fullName,
        mobile,
        email,
        company,
        projectType,
        requirements,
      } = req.body || {};

      if (!fullName || typeof fullName !== "string" || !fullName.trim()) {
        throw new ValidationError("Full name is required.");
      }

      if (!mobile || typeof mobile !== "string" || !mobile.trim()) {
        throw new ValidationError("Mobile number is required.");
      }

      if (
        !requirements ||
        typeof requirements !== "string" ||
        !requirements.trim()
      ) {
        throw new ValidationError("Project requirements are required.");
      }

      if (fullName.trim().length > 120) {
        throw new ValidationError("Full name must be 120 characters or fewer.");
      }
      if (mobile.trim().length > 32) {
        throw new ValidationError("Mobile number must be 32 characters or fewer.");
      }
      if (requirements.trim().length > 5000) {
        throw new ValidationError("Project requirements must be 5,000 characters or fewer.");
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
      if (projectType && (typeof projectType !== "string" || projectType.trim().length > 120)) {
        throw new ValidationError("Project type must be 120 characters or fewer.");
      }

      const result = await submitProjectRequestUseCase.execute({
        fullName: fullName.trim(),
        mobile: mobile.trim(),
        email: email ? String(email).trim() : null,
        company: company ? String(company).trim() : null,
        projectType: projectType ? String(projectType).trim() : null,
        requirements: requirements.trim(),
      });

      res.status(201).json({
        success: true,
        message: "Project request submitted successfully.",
        data: {
          project: ProjectResponse.fromEntity(result.project),
          lead: result.lead
            ? {
                id: result.lead.id,
                status: result.lead.status,
                createdAt: result.lead.createdAt,
              }
            : null,
          whatsapp: result.whatsapp
            ? { sent: Boolean(result.whatsapp.sent) }
            : null,
        },
      });
    }),
  };
};

