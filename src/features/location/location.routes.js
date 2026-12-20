import { Router } from "express";

export function createLocationRoutes(controller) {
  const router = Router();
  router.get("/countries", controller.countries);
  router.get("/dialing-codes", controller.dialingCodes);
  router.get("/states", controller.states);
  router.get("/cities", controller.cities);
  return router;
}
