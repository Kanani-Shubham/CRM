import { createApp } from "./app.js";
import { loadEnv } from "./env.js";
import { getFirebaseAdmin } from "./firebase/admin.js";
import { ensureSystemTaxonomy } from "./firebase/taxonomy.js";

async function start() {
  loadEnv();
  const port = Number(process.env.PORT || 3001);

  const services = getFirebaseAdmin();
  await ensureSystemTaxonomy(services.db);

  const app = createApp(services);
  app.listen(port, () => {
    console.log(
      `[Grow Socialee] API listening on http://localhost:${port} (Firebase project: ${services.projectId}, emulator: ${services.useEmulator})`
    );
  });
}

start().catch((err) => {
  console.error("[Grow Socialee] Fatal startup error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
