import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import fs from "node:fs";
import path from "node:path";
import { getAllowedOrigins } from "./env.js";
import type { FirebaseAdminServices } from "./firebase/admin.js";
import { attachFirebaseAuth } from "./middleware/firebaseAuth.js";
import { createAttendanceRouter } from "./routes/attendance.js";
import { createAuthRouter } from "./routes/auth.js";
import { createDashboardRouter } from "./routes/dashboard.js";
import { createEmployeesRouter } from "./routes/employees.js";
import { createHrRouter } from "./routes/hr.js";
import { createMiscRouter } from "./routes/misc.js";
import { createProjectsRouter } from "./routes/projects.js";
import { createTasksRouter } from "./routes/tasks.js";
import { createWorkspaceRouter } from "./routes/workspace.js";

export function createApp(services: FirebaseAdminServices) {
  const app = express();
  app.set("trust proxy", 1);

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (process.env.NODE_ENV === "production") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  });

  // Strict CORS allowlist
  const allowedOrigins = new Set(getAllowedOrigins());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true); // Same-origin or server-to-server request
          return;
        }
        const normalized = origin.replace(/\/+$/, "");
        if (allowedOrigins.has(normalized)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      allowedHeaders: ["Content-Type", "Authorization"],
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    })
  );

  // Rate limiting on API routes (relaxed outside production for tests/emulators)
  if (process.env.NODE_ENV === "production") {
    const apiLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 600,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "Too many requests. Please slow down and try again." },
    });
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 60,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "Too many authentication requests. Please wait a few minutes." },
    });
    app.use("/api/auth", authLimiter);
    app.use("/api", apiLimiter);
  }

  app.use(express.json({ limit: "35mb" }));
  app.use(attachFirebaseAuth(services));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      service: "grow-socialee-portal",
      backend: "firebase",
      projectId: services.projectId,
      emulator: services.useEmulator,
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api/auth", createAuthRouter(services));
  app.use("/api/dashboard", createDashboardRouter(services));
  app.use("/api/employees", createEmployeesRouter(services));
  app.use("/api/attendance", createAttendanceRouter(services));
  app.use("/api/tasks", createTasksRouter(services));
  app.use("/api/projects", createProjectsRouter(services));
  app.use("/api", createHrRouter(services));
  app.use("/api", createWorkspaceRouter(services));
  app.use("/api", createMiscRouter(services));

  // Unknown API routes return clean JSON 404
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });

  // Serve built Vite client when running unified container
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

  // Centralized error handler (never expose raw stack traces to clients)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const code = (err as { code?: string | number })?.code;
    const msg = err instanceof Error ? err.message : "Internal server error";
    console.error("[API Error]", code || "", msg);
    if (code === 9 || String(msg).includes("requires an index")) {
      res.status(503).json({
        error: "A required Firestore index is missing. Deploy firestore.indexes.json and try again.",
      });
      return;
    }
    if (code === "UNAVAILABLE" || String(msg).includes("UNAVAILABLE")) {
      res.status(503).json({ error: "Database service is temporarily unavailable. Please retry." });
      return;
    }
    res.status(500).json({ error: "An unexpected server error occurred. Please try again." });
  });

  return app;
}
