import { asyncHandler } from "../../common/utils/asyncHandler.js";

export class LocationController {
  constructor(locationCatalogService) {
    this.locationCatalogService = locationCatalogService;
  }

  countries = asyncHandler(async (_req, res) => {
    const data = await this.locationCatalogService.listCountries();
    res.json({ success: true, data });
  });

  dialingCodes = asyncHandler(async (_req, res) => {
    const data = await this.locationCatalogService.listDialingCodes();
    res.json({ success: true, data });
  });

  states = asyncHandler(async (req, res) => {
    const country = String(req.query.country || "").trim();
    if (!country || country.length > 100) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_COUNTRY", message: "A valid country is required." },
      });
    }
    const data = await this.locationCatalogService.listStates(country);
    res.json({ success: true, data });
  });

  cities = asyncHandler(async (req, res) => {
    const country = String(req.query.country || "").trim();
    const state = String(req.query.state || "").trim();
    if (!country || country.length > 100 || !state || state.length > 100) {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_LOCATION",
          message: "Valid country and state values are required.",
        },
      });
    }
    const data = await this.locationCatalogService.listCities(country, state);
    res.json({ success: true, data });
  });
}
