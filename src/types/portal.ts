export type RoleSlug = "admin" | "manager" | "employee";
export type EmploymentStatus = "active" | "on_leave" | "inactive";
export type AccountStatus = "pending" | "approved" | "rejected" | "disabled";
export type AuthState =
  | "loading"
  | "unauthenticated"
  | "needs_profile"
  | "unverified"
  | "pending"
  | "rejected"
  | "disabled"
  | "approved";
export type TaskStatus = "todo" | "in_progress" | "under_review" | "revision_required" | "completed";

export interface AuthUser {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  roleSlug: RoleSlug;
  roleName: string;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  authProviders: string[];
  permissions: string[];
  profile: {
    id: string;
    employeeCode: string;
    fullName: string;
    designation: string;
    departmentId: string | null;
    departmentName: string;
    avatarUrl: string;
    employmentStatus: EmploymentStatus;
  };
}

export interface PendingRegistrationItem {
  id: string;
  email: string;
  fullName: string;
  photoURL: string;
  emailVerified: boolean;
  accountStatus: AccountStatus;
  authProviders: string[];
  createdAt: string;
}

export interface InvitationItem {
  id: string;
  email: string;
  fullName: string;
  designation: string;
  departmentId: string | null;
  departmentName: string;
  roleSlug: RoleSlug;
  employeeCode: string;
  status: string;
  createdAt: string;
  expiresAt: string | null;
}

export interface EmployeeListItem {
  id: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  departmentId: string | null;
  departmentName: string;
  roleSlug: RoleSlug;
  roleName: string;
  joiningDate: string;
  workEmail: string;
  phone: string;
  phoneRestricted: boolean;
  skills: string[];
  avatarUrl: string;
  employmentStatus: EmploymentStatus;
  accountStatus: AccountStatus;
  isActive: boolean;
  reportingManagerName: string | null;
}

export interface EmployeeProfileResponse {
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    designation: string;
    departmentId: string | null;
    departmentName: string;
    roleSlug: RoleSlug;
    roleName: string;
    reportingManagerId: string | null;
    reportingManagerName: string | null;
    joiningDate: string;
    workEmail: string;
    phone: string;
    skills: string[];
    avatarUrl: string;
    bio: string;
    employmentStatus: EmploymentStatus;
    accountStatus: AccountStatus;
    isActive: boolean;
    confidential: {
      personalEmail: string;
      emergencyContact: string;
      address: string;
      dateOfBirth?: string;
      hrNotes: string | null;
    } | null;
  };
  tabs: {
    attendanceRestricted: boolean;
    attendance: Array<{
      id: string;
      work_date: string;
      check_in_at: string | null;
      check_out_at: string | null;
      status: string;
      late_minutes: number;
      total_minutes: number;
      note: string;
    }> | null;
    tasksRestricted?: boolean;
    tasks: Array<{
      id: string;
      title: string;
      priority: string;
      status: TaskStatus;
      due_date: string | null;
      project_name: string | null;
    }>;
    projects: Array<{
      id: string;
      name: string;
      client_name: string;
      status: string;
      deadline: string;
      role_in_project: string;
      total_tasks: number;
      completed_tasks: number;
      progressPercent: number;
    }>;
    documents: Array<{
      id: string;
      title: string;
      category: string;
      description: string;
      access_level: string;
      version: string;
      created_at: string;
    }>;
  };
}

export interface DashboardResponse {
  personal: {
    today: string;
    serverNow: string;
    attendance: {
      id: string;
      work_date: string;
      check_in_at: string | null;
      check_out_at: string | null;
      status: string;
      late_minutes: number;
      total_minutes: number;
      liveMinutesToday: number;
    } | null;
    tasksDueToday: Array<{
      id: string;
      title: string;
      priority: string;
      status: TaskStatus;
      due_date: string | null;
      aspect_ratio: string;
      export_format: string;
      project_id: string | null;
      project_name: string | null;
    }>;
    pendingTasks: Array<{
      id: string;
      title: string;
      priority: string;
      status: TaskStatus;
      due_date: string | null;
      aspect_ratio: string;
      export_format: string;
      project_id: string | null;
      project_name: string | null;
    }>;
    upcomingDeadlines: Array<{
      id: string;
      title: string;
      priority: string;
      status: TaskStatus;
      due_date: string | null;
      project_name: string | null;
    }>;
    assignedProjects: Array<{
      id: string;
      name: string;
      client_name: string;
      is_internal: number;
      status: string;
      start_date: string;
      deadline: string;
      total_tasks: number;
      completed_tasks: number;
      progressPercent: number;
    }>;
    recentAnnouncements: Array<{
      id: string;
      title: string;
      body: string;
      category: string;
      is_pinned: number;
      created_at: string;
      author_name: string | null;
      author_designation: string | null;
    }>;
    upcomingHolidays: Array<{
      id: string;
      title: string;
      holiday_date: string;
      type: string;
      description: string;
    }>;
  };
  manager: {
    stats: {
      totalEmployees: number;
      presentToday: number;
      absentToday: number;
      onLeaveToday: number;
      pendingTasks: number;
      overdueTasks: number;
      activeProjects: number;
      avgProjectCompletion: number;
      pendingApprovalsCount: number;
      pendingRegistrationsCount?: number;
    };
    projects: Array<{
      id: string;
      name: string;
      client_name: string;
      is_internal: number;
      status: string;
      deadline: string;
      total_tasks: number;
      completed_tasks: number;
      progressPercent: number;
    }>;
    teamWorkload: Array<{
      user_id: string;
      full_name: string;
      designation: string;
      department_name: string;
      active_tasks: number;
      completed_tasks: number;
      review_tasks: number;
    }>;
    attendanceSnapshot: Array<{
      userId: string;
      employeeCode: string;
      fullName: string;
      designation: string;
      departmentName: string;
      status: string;
      checkInAt: string | null;
      checkOutAt: string | null;
      lateMinutes: number;
    }>;
    pendingApprovals: Array<{
      id: string;
      user_id: string;
      leave_type: string;
      start_date: string;
      end_date: string;
      days_count: number;
      reason: string;
      created_at: string;
      full_name: string;
      designation: string;
      department_name: string;
    }>;
    recentAuditLogs: Array<{
      id: string;
      action: string;
      target_type: string;
      target_id: string;
      created_at: string;
      actor_name: string | null;
    }>;
  } | null;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string;
  isRead: boolean;
  created_at: string;
}
