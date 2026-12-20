import { AppError } from "../../common/errors/AppError.js";

const API_ROOT = "https://countriesnow.space/api/v0.1/countries";
const CALLING_CODES_API = `${API_ROOT}/codes`;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const cache = new Map();

async function cached(key, load) {
  const existing = cache.get(key);
  if (existing?.pending) return existing.pending;
  if (existing && existing.expiresAt > Date.now()) return existing.value;

  const pending = load()
    .then((value) => {
      cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
      return value;
    })
    .catch((error) => {
      cache.delete(key);
      throw error;
    });

  cache.set(key, { pending, expiresAt: Date.now() + CACHE_TTL_MS });
  return pending;
}

async function request(path, body) {
  let response;
  try {
    response = await fetch(`${API_ROOT}/${path}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new AppError(
      "Location data is temporarily unavailable.",
      502,
      "LOCATION_PROVIDER_UNAVAILABLE",
    );
  }

  if (!response.ok) {
    throw new AppError(
      "Location data is temporarily unavailable.",
      502,
      "LOCATION_PROVIDER_UNAVAILABLE",
    );
  }

  const result = await response.json();
  if (result?.error || result?.data === undefined || result?.data === null) {
    throw new AppError(
      "Location data is temporarily unavailable.",
      502,
      "LOCATION_PROVIDER_UNAVAILABLE",
    );
  }
  return result.data;
}

export const locationCatalogService = {
  listDialingCodes() {
    return cached("dialing-codes", async () => {
      let response;
      try {
        response = await fetch(CALLING_CODES_API, {
          signal: AbortSignal.timeout(10000),
        });
      } catch {
        throw new AppError(
          "Country calling codes are temporarily unavailable.",
          502,
          "DIALING_CODES_UNAVAILABLE",
        );
      }
      if (!response.ok) {
        throw new AppError(
          "Country calling codes are temporarily unavailable.",
          502,
          "DIALING_CODES_UNAVAILABLE",
        );
      }
      const result = await response.json();
      if (result?.error || !Array.isArray(result?.data)) {
        throw new AppError(
          "Country calling codes are temporarily unavailable.",
          502,
          "DIALING_CODES_UNAVAILABLE",
        );
      }
      return result.data
        .map((row) => ({
          name: row?.name,
          code: row?.code,
          callingCode: typeof row?.dial_code === "string"
            ? `+${row.dial_code.replace(/\D/g, "")}`
            : null,
        }))
        .filter((country) => country.name && country.code && country.callingCode)
        .sort((a, b) => a.name.localeCompare(b.name));
    });
  },

  listCountries() {
    return cached("countries", async () => {
      const rows = await request("positions");
      if (!Array.isArray(rows)) {
        throw new AppError(
          "Location data is temporarily unavailable.",
          502,
          "LOCATION_PROVIDER_UNAVAILABLE",
        );
      }
      return rows
        .filter((row) => typeof row?.name === "string" && row.name.trim())
        .map((row) => ({
          name: row.name.trim(),
          code: typeof row.iso2 === "string" ? row.iso2 : null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    });
  },

  listStates(country) {
    const normalizedCountry = String(country || "").trim();
    if (!normalizedCountry) return Promise.resolve([]);
    const key = `states:${normalizedCountry.toLowerCase()}`;
    return cached(key, async () => {
      const payload = await request("states", { country: normalizedCountry });
      const rows = Array.isArray(payload) ? payload : payload?.states;
      if (!Array.isArray(rows)) {
        throw new AppError(
          "Location data is temporarily unavailable.",
          502,
          "LOCATION_PROVIDER_UNAVAILABLE",
        );
      }
      return rows
        .map((row) => (typeof row === "string" ? row : row?.name))
        .filter((name) => typeof name === "string" && name.trim())
        .map((name) => name.trim())
        .sort((a, b) => a.localeCompare(b));
    });
  },

  listCities(country, state) {
    const normalizedCountry = String(country || "").trim();
    const normalizedState = String(state || "").trim();
    if (!normalizedCountry || !normalizedState) return Promise.resolve([]);
    const key = `cities:${normalizedCountry.toLowerCase()}:${normalizedState.toLowerCase()}`;
    return cached(key, async () => {
      const rows = await request("state/cities", {
        country: normalizedCountry,
        state: normalizedState,
      });
      if (!Array.isArray(rows)) {
        throw new AppError(
          "Location data is temporarily unavailable.",
          502,
          "LOCATION_PROVIDER_UNAVAILABLE",
        );
      }
      return rows
        .filter((name) => typeof name === "string" && name.trim())
        .map((name) => name.trim())
        .sort((a, b) => a.localeCompare(b));
    });
  },
};
