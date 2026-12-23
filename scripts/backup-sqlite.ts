import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Creates a consistent snapshot backup of the local SQLite database (flushing WAL state via VACUUM INTO)
 * and copies data/uploads/ into backups/<timestamp>/ without altering or deleting original files.
 */
function main() {
  const cwd = process.cwd();
  const sourceDbPath = path.resolve(
    cwd,
    process.env.DATABASE_PATH || path.join("data", "grow-socialee.db")
  );
  const sourceUploadsDir = path.resolve(cwd, "data", "uploads");

  if (!fs.existsSync(sourceDbPath)) {
    console.error(`[Backup] SQLite database not found at ${sourceDbPath}`);
    process.exit(1);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = path.resolve(cwd, "backups", `sqlite-backup-${stamp}`);
  fs.mkdirSync(backupDir, { recursive: true });

  const backupDbPath = path.join(backupDir, "grow-socialee.db");
  const db = new DatabaseSync(sourceDbPath, { readOnly: false });
  try {
    // Checkpoint WAL and write a single-file consistent snapshot
    db.exec("PRAGMA wal_checkpoint(PASSIVE);");
    const escaped = backupDbPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}';`);
  } finally {
    db.close();
  }

  let copiedUploads = 0;
  const backupUploadsDir = path.join(backupDir, "uploads");
  if (fs.existsSync(sourceUploadsDir)) {
    fs.mkdirSync(backupUploadsDir, { recursive: true });
    for (const entry of fs.readdirSync(sourceUploadsDir)) {
      const src = path.join(sourceUploadsDir, entry);
      const dst = path.join(backupUploadsDir, entry);
      if (fs.statSync(src).isFile()) {
        fs.copyFileSync(src, dst);
        copiedUploads++;
      }
    }
  }

  const verifyDb = new DatabaseSync(backupDbPath, { readOnly: true });
  const tables = verifyDb
    .prepare(
      `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
    )
    .all() as Array<{ name: string }>;
  const tableCounts: Record<string, number> = {};
  for (const t of tables) {
    const row = verifyDb.prepare(`SELECT COUNT(*) as c FROM "${t.name}"`).get() as { c: number };
    tableCounts[t.name] = row.c;
  }
  verifyDb.close();

  const manifest = {
    createdAt: new Date().toISOString(),
    sourceDbPath,
    backupDbPath,
    sourceUploadsDir,
    backupUploadsDir,
    copiedUploads,
    dbSizeBytes: fs.statSync(backupDbPath).size,
    tableCounts,
  };

  fs.writeFileSync(path.join(backupDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`[Backup] Consistent SQLite snapshot created at: ${backupDir}`);
  console.log(`[Backup] Snapshot DB size: ${manifest.dbSizeBytes} bytes, copied uploads: ${copiedUploads}`);
}

main();
