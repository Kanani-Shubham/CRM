import {
  Activity,
  BarChart3,
  Bell,
  Calendar,
  CalendarCheck,
  CheckSquare,
  Clock,
  FileText,
  FolderKanban,
  FolderOpen,
  LayoutDashboard,
  Megaphone,
  MessageSquare,
  Palmtree,
  Settings,
  ShieldCheck,
  UserCircle,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  id: string;
  number: string;
  label: string;
  path: string;
  icon: LucideIcon;
  phase: 1 | 2 | 3 | 4;
  requiresPermission?: string;
}

export interface NavGroup {
  group: string;
  items: NavItem[];
}

export const SIDEBAR_NAV: NavGroup[] = [
  {
    group: "Overview",
    items: [
      { id: "dashboard", number: "01", label: "Dashboard", path: "/", icon: LayoutDashboard, phase: 1 },
    ],
  },
  {
    group: "People",
    items: [
      { id: "directory", number: "02", label: "Employee Directory", path: "/employees", icon: Users, phase: 1 },
      { id: "employee-profile", number: "03", label: "Employee Profile", path: "/my-employee-profile", icon: UserCircle, phase: 1 },
    ],
  },
  {
    group: "Work Management",
    items: [
      { id: "tasks", number: "04", label: "Tasks", path: "/tasks", icon: CheckSquare, phase: 1 },
      { id: "projects", number: "06", label: "Projects", path: "/projects", icon: FolderKanban, phase: 1 },
    ],
  },
  {
    group: "Time & HR",
    items: [
      { id: "attendance", number: "08", label: "Attendance", path: "/attendance", icon: Clock, phase: 1 },
      { id: "attendance-history", number: "09", label: "Attendance History", path: "/attendance/history", icon: CalendarCheck, phase: 1 },
      { id: "leave-management", number: "10", label: "Leave Management", path: "/leaves", icon: Palmtree, phase: 1 },
      { id: "holidays-calendar", number: "11", label: "Holidays & Calendar", path: "/calendar", icon: Calendar, phase: 1 },
      { id: "hr-documents", number: "12", label: "HR Documents & Policies", path: "/hr-documents", icon: FileText, phase: 1 },
    ],
  },
  {
    group: "Communication",
    items: [
      { id: "announcements", number: "13", label: "Announcements", path: "/announcements", icon: Megaphone, phase: 1 },
      { id: "team-communication", number: "14", label: "Team Communication", path: "/communication", icon: MessageSquare, phase: 1 },
    ],
  },
  {
    group: "Resources",
    items: [
      { id: "file-management", number: "15", label: "File Management", path: "/files", icon: FolderOpen, phase: 1 },
    ],
  },
  {
    group: "Insights",
    items: [
      { id: "performance", number: "16", label: "Performance", path: "/performance", icon: Activity, phase: 1 },
      { id: "reports", number: "17", label: "Reports & Analytics", path: "/reports", icon: BarChart3, phase: 1, requiresPermission: "dashboard.manager" },
    ],
  },
  {
    group: "Personal & System",
    items: [
      { id: "notifications", number: "18", label: "Notifications", path: "/notifications", icon: Bell, phase: 1 },
      { id: "my-profile", number: "19", label: "My Profile", path: "/profile", icon: ShieldCheck, phase: 1 },
      { id: "settings", number: "20", label: "Settings", path: "/settings", icon: Settings, phase: 1, requiresPermission: "settings.manage" },
    ],
  },
];
