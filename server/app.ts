import type { DatabaseSync } from "node:sqlite";
import cookieParser from "cookie-parser";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { attachSession } from "./auth.js";
import { createAttendanceRouter } from "./routes/attendance.js";
import { createAuthRouter } from "./routes/auth.js";
import { createDashboardRouter } from "./routes/dashboard.js";
import { createEmployeesRouter } from "./routes/employees.js";
import { createHrRouter } from "./routes/hr.js";
import { createMiscRouter } from "./routes/misc.js";
import { createProjectsRouter } from "./routes/projects.js";
import { createTasksRouter } from "./routes/tasks.js";
import { createWorkspaceRouter } from "./routes/workspace.js";

export function createApp(db: DatabaseSync) {
  const app = express();

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });

  app.use(express.json({ limit: "35mb" }));
  app.use(cookieParser());
  app.use(attachSession(db));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "grow-socialee-portal", timestamp: new Date().toISOString() });
  });

  app.use("/api/auth", createAuthRouter(db));
  app.use("/api/dashboard", createDashboardRouter(db));
  app.use("/api/employees", createEmployeesRouter(db));
  app.use("/api/attendance", createAttendanceRouter(db));
  app.use("/api/tasks", createTasksRouter(db));
  app.use("/api/projects", createProjectsRouter(db));
  app.use("/api", createHrRouter(db));
  app.use("/api", createWorkspaceRouter(db));
  app.use("/api", createMiscRouter(db));

  // Serve built Vite client in production (or when dist exists and not using Vite dev server)
  const distDir = path.resolve(process.cwd(), "dist");
  if (process.env.NODE_ENV === "production" && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api")) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  return app;
}
