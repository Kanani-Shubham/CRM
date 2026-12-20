import { createApp } from "./app.js";
import { createDatabase } from "./db.js";
import { seedDemoData } from "./seed.js";

const port = Number(process.env.PORT || 3001);
const db = createDatabase();

if (process.env.NODE_ENV !== "production" && process.env.ALLOW_DEMO_SEED !== "false") {
  const res = seedDemoData(db, false);
  if (res.seeded) {
    console.log(`[Grow Socialee] Seeded ${res.count} development demo team members.`);
  }
}

const app = createApp(db);

app.listen(port, () => {
  console.log(`[Grow Socialee] API server listening on http://localhost:${port}`);
});
