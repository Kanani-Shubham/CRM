import { MotionConfig } from "framer-motion";
import { Component, Suspense, lazy, type ErrorInfo, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { Button, Card, Skeleton } from "@/components/ui/Primitives";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { ThemeProvider } from "@/context/ThemeContext";
import { ToastProvider } from "@/context/ToastContext";
import { LoginPage } from "@/pages/LoginPage";

// Lazy-loaded pages for clean code-splitting
const DashboardPage = lazy(() =>
  import("@/pages/DashboardPage").then((m) => ({ default: m.DashboardPage }))
);
const DirectoryPage = lazy(() =>
  import("@/pages/DirectoryPage").then((m) => ({ default: m.DirectoryPage }))
);
const EmployeeProfilePage = lazy(() =>
  import("@/pages/EmployeeProfilePage").then((m) => ({ default: m.EmployeeProfilePage }))
);
const TasksPage = lazy(() =>
  import("@/pages/TasksPage").then((m) => ({ default: m.TasksPage }))
);
const TaskDetailsPage = lazy(() =>
  import("@/pages/TaskDetailsPage").then((m) => ({ default: m.TaskDetailsPage }))
);
const ProjectsPage = lazy(() =>
  import("@/pages/ProjectsPage").then((m) => ({ default: m.ProjectsPage }))
);
const ProjectDetailsPage = lazy(() =>
  import("@/pages/ProjectDetailsPage").then((m) => ({ default: m.ProjectDetailsPage }))
);
const AttendancePage = lazy(() =>
  import("@/pages/AttendancePage").then((m) => ({ default: m.AttendancePage }))
);
const AttendanceHistoryPage = lazy(() =>
  import("@/pages/AttendanceHistoryPage").then((m) => ({ default: m.AttendanceHistoryPage }))
);
const LeavesPage = lazy(() =>
  import("@/pages/LeavesPage").then((m) => ({ default: m.LeavesPage }))
);
const CalendarPage = lazy(() =>
  import("@/pages/CalendarPage").then((m) => ({ default: m.CalendarPage }))
);
const HrDocumentsPage = lazy(() =>
  import("@/pages/HrDocumentsPage").then((m) => ({ default: m.HrDocumentsPage }))
);
const AnnouncementsPage = lazy(() =>
  import("@/pages/AnnouncementsPage").then((m) => ({ default: m.AnnouncementsPage }))
);
const CommunicationPage = lazy(() =>
  import("@/pages/CommunicationPage").then((m) => ({ default: m.CommunicationPage }))
);
const FilesPage = lazy(() =>
  import("@/pages/FilesPage").then((m) => ({ default: m.FilesPage }))
);
const PerformancePage = lazy(() =>
  import("@/pages/PerformancePage").then((m) => ({ default: m.PerformancePage }))
);
const ReportsPage = lazy(() =>
  import("@/pages/ReportsPage").then((m) => ({ default: m.ReportsPage }))
);
const NotificationsPage = lazy(() =>
  import("@/pages/NotificationsPage").then((m) => ({ default: m.NotificationsPage }))
);
const MyProfilePage = lazy(() =>
  import("@/pages/MyProfilePage").then((m) => ({ default: m.MyProfilePage }))
);
const SettingsPage = lazy(() =>
  import("@/pages/SettingsPage").then((m) => ({ default: m.SettingsPage }))
);

class ErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || "Unexpected rendering error" };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[UI ErrorBoundary]", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[var(--gs-bg)] flex items-center justify-center p-6">
          <Card className="max-w-md w-full text-center p-7 space-y-4">
            <h1 className="text-[20px] font-semibold text-[var(--gs-text)]">
              Something went wrong
            </h1>
            <p className="text-[13.5px] text-[var(--gs-muted)]">{this.state.message}</p>
            <Button onClick={() => window.location.reload()} className="w-full">
              Reload Portal
            </Button>
          </Card>
        </div>
      );
    }
    return this.props.children;
  }
}

function PageFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-9 w-56" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Skeleton className="h-32 rounded-[14px]" />
        <Skeleton className="h-32 rounded-[14px]" />
        <Skeleton className="h-32 rounded-[14px]" />
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, authState, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--gs-bg)] p-8">
        <PageFallback />
      </div>
    );
  }

  if (authState !== "approved" || !user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <AppLayout>
      <Suspense fallback={<PageFallback />}>{children}</Suspense>
    </AppLayout>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <ThemeProvider>
          <ToastProvider>
            <AuthProvider>
              <BrowserRouter>
                <Routes>
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/auth/action" element={<LoginPage />} />
                  <Route path="/" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
                  <Route path="/employees" element={<ProtectedRoute><DirectoryPage /></ProtectedRoute>} />
                  <Route path="/employees/:id" element={<ProtectedRoute><EmployeeProfilePage /></ProtectedRoute>} />
                  <Route path="/tasks" element={<ProtectedRoute><TasksPage /></ProtectedRoute>} />
                  <Route path="/tasks/:id" element={<ProtectedRoute><TaskDetailsPage /></ProtectedRoute>} />
                  <Route path="/projects" element={<ProtectedRoute><ProjectsPage /></ProtectedRoute>} />
                  <Route path="/projects/:id" element={<ProtectedRoute><ProjectDetailsPage /></ProtectedRoute>} />
                  <Route path="/attendance" element={<ProtectedRoute><AttendancePage /></ProtectedRoute>} />
                  <Route path="/attendance/history" element={<ProtectedRoute><AttendanceHistoryPage /></ProtectedRoute>} />
                  <Route path="/leaves" element={<ProtectedRoute><LeavesPage /></ProtectedRoute>} />
                  <Route path="/calendar" element={<ProtectedRoute><CalendarPage /></ProtectedRoute>} />
                  <Route path="/hr-documents" element={<ProtectedRoute><HrDocumentsPage /></ProtectedRoute>} />
                  <Route path="/announcements" element={<ProtectedRoute><AnnouncementsPage /></ProtectedRoute>} />
                  <Route path="/communication" element={<ProtectedRoute><CommunicationPage /></ProtectedRoute>} />
                  <Route path="/files" element={<ProtectedRoute><FilesPage /></ProtectedRoute>} />
                  <Route path="/performance" element={<ProtectedRoute><PerformancePage /></ProtectedRoute>} />
                  <Route path="/reports" element={<ProtectedRoute><ReportsPage /></ProtectedRoute>} />
                  <Route path="/notifications" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
                  <Route path="/profile" element={<ProtectedRoute><MyProfilePage /></ProtectedRoute>} />
                  <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </BrowserRouter>
            </AuthProvider>
          </ToastProvider>
        </ThemeProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}

export default App;
