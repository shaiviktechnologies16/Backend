import test from "node:test";
import assert from "node:assert/strict";
import createPlatformStorageRoutes from "./platform-storage.routes.js";

test("storage API applies platform authorization middleware before handlers", () => {
  let handlerCalled = false;
  const controller = Object.fromEntries(
    [
      "overview",
      "listFiles",
      "uploadFile",
      "detail",
      "download",
      "deleteFile",
      "settings",
      "backups",
    ].map((key) => [
      key,
      (_req, res) => {
        handlerCalled = true;
        res.json({ success: true });
      },
    ]),
  );
  const deny = (_req, res) => res.status(403).json({ success: false });
  const router = createPlatformStorageRoutes({
    controller,
    middleware: [deny],
  });
  for (const layer of router.stack) {
    assert.equal(layer.route.stack[0].handle, deny);
  }
  assert.equal(handlerCalled, false);
});
