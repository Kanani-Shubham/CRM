export type RoleSlug = "admin" | "manager" | "employee";
export type EmploymentStatus = "active" | "on_leave" | "inactive";
export type TaskStatus = "todo" | "in_progress" | "under_review" | "revision_required" | "completed";

export interface AuthUser {
  id: number;
  email: string;
  roleSlug: RoleSlug;
  roleName: string;
  isDemo: boolean;
  permissions: string[];
  profile: {
    id: number;
    employeeCode: string;
    fullName: string;
    designation: string;
    departmentId: number | null;
    departmentName: string;
    avatarUrl: string;
    employmentStatus: EmploymentStatus;
  };
}

export interface DemoAccount {
  email: string;
  role_slug: RoleSlug;
  role_name: string;
  full_name: string;
  designation: string;
  department_name: string;
}

export interface EmployeeListItem {
  id: number;
  employeeCode: string;
  fullName: string;
  designation: string;
  departmentId: number | null;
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
  isActive: boolean;
  isDemo: boolean;
  reportingManagerName: string | null;
}

export interface EmployeeProfileResponse {
  employee: {
    id: number;
    employeeCode: string;
    fullName: string;
    designation: string;
    departmentId: number | null;
    departmentName: string;
    roleSlug: RoleSlug;
    roleName: string;
    reportingManagerId: number | null;
    reportingManagerName: string | null;
    joiningDate: string;
    workEmail: string;
    phone: string;
    skills: string[];
    avatarUrl: string;
    bio: string;
    employmentStatus: EmploymentStatus;
    isActive: boolean;
    isDemo: boolean;
    confidential: {
      personalEmail: string;
      emergencyContact: string;
      address: string;
      hrNotes: string | null;
    } | null;
  };
  tabs: {
    attendanceRestricted: boolean;
    attendance: Array<{
      id: number;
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
      id: number;
      title: string;
      priority: string;
      status: TaskStatus;
      due_date: string | null;
      project_name: string | null;
    }>;
    projects: Array<{
      id: number;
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
      id: number;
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
      id: number;
      work_date: string;
      check_in_at: string | null;
      check_out_at: string | null;
      status: string;
      late_minutes: number;
      total_minutes: number;
      liveMinutesToday: number;
    } | null;
    tasksDueToday: Array<{
      id: number;
      title: string;
      priority: string;
      status: TaskStatus;
      due_date: string | null;
      aspect_ratio: string;
      export_format: string;
      project_id: number | null;
      project_name: string | null;
    }>;
    pendingTasks: Array<{
      id: number;
      title: string;
      priority: string;
      status: TaskStatus;
      due_date: string | null;
      aspect_ratio: string;
      export_format: string;
      project_id: number | null;
      project_name: string | null;
    }>;
    upcomingDeadlines: Array<{
      id: number;
      title: string;
      priority: string;
      status: TaskStatus;
      due_date: string | null;
      project_name: string | null;
    }>;
    assignedProjects: Array<{
      id: number;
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
      id: number;
      title: string;
      body: string;
      category: string;
      is_pinned: number;
      created_at: string;
      author_name: string | null;
      author_designation: string | null;
    }>;
    upcomingHolidays: Array<{
      id: number;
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
    };
    projects: Array<{
      id: number;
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
      user_id: number;
      full_name: string;
      designation: string;
      department_name: string;
      active_tasks: number;
      completed_tasks: number;
      review_tasks: number;
    }>;
    attendanceSnapshot: Array<{
      userId: number;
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
      id: number;
      user_id: number;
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
      id: number;
      action: string;
      target_type: string;
      target_id: string;
      created_at: string;
      actor_name: string | null;
    }>;
  } | null;
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  body: string;
  link: string;
  isRead: boolean;
  created_at: string;
}
