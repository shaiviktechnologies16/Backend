import { AppError } from "../errors/AppError.js";

export function createOrganizationRequestScopeMiddleware(
  organizationContextMiddleware,
) {
  const bindOrganizationId = (req, res, next) => {
    const organizationIds = [
      req.params?.organizationId,
      req.body?.organizationId,
      req.query?.organizationId,
      req.headers?.["x-organization-id"],
    ]
      .filter((value) => value !== undefined && value !== null && value !== "")
      .map(String);

    if (organizationIds.length === 0) {
      return next(
        new AppError(
          "Organization context is required.",
          400,
          "ORGANIZATION_CONTEXT_REQUIRED",
        ),
      );
    }

    if (organizationIds.some((id) => id !== organizationIds[0])) {
      return next(
        new AppError(
          "The requested organization does not match the active organization context.",
          403,
          "ORGANIZATION_ACCESS_DENIED",
        ),
      );
    }

    req.params.organizationId = organizationIds[0];
    return next();
  };

  return [bindOrganizationId, organizationContextMiddleware];
}
