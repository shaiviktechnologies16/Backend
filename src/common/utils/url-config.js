export const isProductionRuntime = () =>
  String(process.env.NODE_ENV || "").trim().toLowerCase() === "production";

export const resolveFrontendBaseUrl = (dbFrontendUrl = null) => {
  const envUrl = String(process.env.FRONTEND_URL || "").trim();
  const dbUrl = String(dbFrontendUrl || "").trim();
  const resolved = isProductionRuntime()
    ? dbUrl || envUrl || "https://admin.shaiviktechnologies.in"
    : envUrl || "http://localhost:3001";
  return resolved.replace(/\/+$/, "");
};

export const resolveBackendBaseUrl = () => {
  const envUrl = String(
    process.env.BACKEND_PUBLIC_URL ||
      process.env.BACKEND_URL ||
      process.env.API_BASE_URL ||
      "",
  ).trim();
  if (envUrl) return envUrl.replace(/\/+$/, "");
  const port = Number(process.env.PORT || 3000);
  return isProductionRuntime()
    ? "https://shaivik-ai.onrender.com"
    : `http://localhost:${port}`;
};

export const resolveCheckoutBaseUrl = (explicitBaseUrl = null) => {
  const explicit = String(explicitBaseUrl || "").trim();
  const payUrl = String(process.env.SHAIVIK_PAY_BASE_URL || "").trim();
  const resolved = explicit || payUrl || resolveFrontendBaseUrl();
  return resolved.replace(/\/+$/, "");
};
