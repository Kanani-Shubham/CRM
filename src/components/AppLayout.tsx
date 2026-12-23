import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Command,
  LogOut,
  Menu,
  Moon,
  Search,
  Sun,
  User,
  UserPlus,
  X,
} from "lucide-react";
import { collection, limit, onSnapshot, query, where } from "firebase/firestore";
import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { CommandPalette } from "@/components/CommandPalette";
import { Avatar, cn } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { apiRequest } from "@/lib/api";
import { getFirebaseClient } from "@/lib/firebase";
import { SIDEBAR_NAV } from "@/lib/navigation";
import type { NotificationItem } from "@/types/portal";

export function AppLayout({ children }: { children: ReactNode }) {
  const { user, logout, hasPermission } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    return localStorage.getItem("gs_sidebar_collapsed") === "true";
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    localStorage.setItem("gs_sidebar_collapsed", String(collapsed));
  }, [collapsed]);

  useEffect(() => {
    setMobileNavOpen(false);
    setNotifOpen(false);
    setUserMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!user) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }

    let unsub: (() => void) | undefined;
    try {
      const { db } = getFirebaseClient();
      const q = query(
        collection(db, "notifications"),
        where("userId", "==", user.uid),
        limit(30)
      );
      unsub = onSnapshot(
        q,
        (snap) => {
          const items: NotificationItem[] = snap.docs
            .map((d) => {
              const n = d.data() || {};
              const created = n.createdAt?.toDate ? n.createdAt.toDate().toISOString() : new Date().toISOString();
              return {
                id: d.id,
                type: String(n.type || "general"),
                title: String(n.title || ""),
                body: String(n.body || ""),
                link: String(n.link || ""),
                isRead: Boolean(n.isRead),
                created_at: created,
              };
            })
            .sort((a, b) => b.created_at.localeCompare(a.created_at));
          setNotifications(items);
          setUnreadCount(items.filter((x) => !x.isRead).length);
        },
        () => {
          // Fallback to authenticated API fetch if real-time listener is blocked/offline
          void apiRequest<{ notifications: NotificationItem[]; unreadCount: number }>("/api/notifications")
            .then((data) => {
              setNotifications(data.notifications);
              setUnreadCount(data.unreadCount);
            })
            .catch(() => {});
        }
      );
    } catch {
      void apiRequest<{ notifications: NotificationItem[]; unreadCount: number }>("/api/notifications")
        .then((data) => {
          setNotifications(data.notifications);
          setUnreadCount(data.unreadCount);
        })
        .catch(() => {});
    }

    return () => {
      if (unsub) unsub();
    };
  }, [user]);

  const markRead = async (id: string) => {
    await apiRequest(`/api/notifications/${id}/read`, { method: "PATCH" });
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    );
    setUnreadCount((c) => Math.max(0, c - 1));
  };

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  const sidebarContent = (isMobile = false) => (
    <div
      className={cn(
        "flex h-full flex-col bg-[var(--gs-sidebar)] text-[var(--gs-sidebar-text)] select-none backdrop-blur-xl overflow-hidden",
        !isMobile &&
          "rounded-2xl border border-[var(--gs-border)] shadow-[0_2px_12px_rgba(15,23,42,0.04)]"
      )}
    >
      <div
        className={cn(
          "flex h-15 shrink-0 items-center border-b border-[var(--gs-hairline)] px-4",
          collapsed && !isMobile ? "justify-center" : "justify-between"
        )}
      >
        <Link to="/" className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl bg-[var(--gs-forest)] text-white font-bold text-[13px] tracking-tight">
            GS
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <p className="truncate text-[14.5px] font-semibold tracking-tight text-[var(--gs-text)]">
                Grow Socialee
              </p>
              <p className="truncate text-[11px] text-[var(--gs-sidebar-muted)]">
                One workspace. Every workflow.
              </p>
            </div>
          )}
        </Link>
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="rounded-lg p-1.5 text-[var(--gs-muted)] hover:bg-black/[0.05] dark:hover:bg-white/10"
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className={cn(
              "hidden lg:flex h-7 w-7 items-center justify-center rounded-full text-[var(--gs-muted)] transition hover:bg-black/[0.05] dark:hover:bg-white/10 hover:text-[var(--gs-text)] cursor-pointer",
              collapsed && "hidden"
            )}
            aria-label="Collapse sidebar"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Expand button when collapsed */}
      {collapsed && !isMobile && (
        <div className="flex justify-center py-2 border-b border-[var(--gs-hairline)]">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--gs-muted)] hover:bg-black/[0.05] dark:hover:bg-white/10 hover:text-[var(--gs-text)] cursor-pointer"
            aria-label="Expand sidebar"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Navigation groups */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
        {SIDEBAR_NAV.map((section) => {
          const visibleItems = section.items.filter(
            (item) => !item.requiresPermission || hasPermission(item.requiresPermission)
          );
          if (visibleItems.length === 0) return null;

          return (
            <div key={section.group}>
              {(!collapsed || isMobile) && (
                <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--gs-muted)]">
                  {section.group}
                </p>
              )}
              <div className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const resolvedPath =
                    item.path === "/my-employee-profile" && user
                      ? `/employees/${user.id}`
                      : item.path;

                  return (
                    <NavLink
                      key={item.id}
                      to={resolvedPath}
                      end={resolvedPath === "/" || resolvedPath === "/employees" || resolvedPath === "/tasks" || resolvedPath === "/projects" || resolvedPath === "/attendance"}
                      title={collapsed && !isMobile ? item.label : undefined}
                      className={({ isActive }) =>
                        cn(
                          "relative group flex items-center justify-between rounded-xl px-2.5 py-2 text-[13.5px] font-medium transition-colors duration-150 ease-out",
                          collapsed && !isMobile && "justify-center px-2",
                          isActive
                            ? "text-[var(--gs-text)] font-semibold"
                            : "text-[var(--gs-sidebar-muted)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] hover:text-[var(--gs-text)]"
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && (
                            <motion.span
                              layoutId={isMobile ? "gs-sidebar-active-mobile" : "gs-sidebar-active"}
                              transition={{ duration: 0.2, ease: "easeOut" }}
                              className="absolute inset-0 rounded-xl border border-[var(--gs-border)] bg-white dark:bg-white/[0.12] shadow-xs"
                            />
                          )}
                          <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={cn(
                                "h-4 w-4 shrink-0 transition-colors",
                                isActive ? "text-[var(--gs-forest)]" : "text-[var(--gs-muted)] group-hover:text-[var(--gs-text)]"
                              )}
                            />
                            {(!collapsed || isMobile) && (
                              <span className="truncate">{item.label}</span>
                            )}
                          </div>
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Sidebar footer user pill */}
      {user && (
        <div className="border-t border-[var(--gs-hairline)] p-3">
          <Link
            to="/profile"
            className={cn(
              "flex items-center gap-2.5 rounded-xl p-1.5 transition hover:bg-black/[0.045] dark:hover:bg-white/[0.08]",
              collapsed && !isMobile && "justify-center"
            )}
          >
            <Avatar
              name={user.profile.fullName}
              src={user.profile.avatarUrl}
              size="sm"
            />
            {(!collapsed || isMobile) && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-[var(--gs-text)]">
                  {user.profile.fullName}
                </p>
                <p className="truncate text-[11px] text-[var(--gs-sidebar-muted)]">
                  {user.roleName}
                </p>
              </div>
            )}
          </Link>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen text-[var(--gs-text)]">
      {/* Floating macOS Liquid Glass Sidebar */}
      <aside
        style={{ width: collapsed ? 84 : 264 }}
        className="hidden lg:block shrink-0 transition-[width] duration-[220ms] ease-out sticky top-0 h-screen z-30 p-3 pr-0"
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Sidebar Drawer */}
      <AnimatePresence>
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileNavOpen(false)}
              className="fixed inset-0 bg-black/45"
            />
            <motion.aside
              initial={{ x: -260 }}
              animate={{ x: 0 }}
              exit={{ x: -260 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="relative z-10 h-full w-[260px]"
            >
              {sidebarContent(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Glass Toolbar */}
        <header className="sticky top-3 z-20 mx-4 sm:mx-6 lg:mx-7 mt-3 flex h-14 items-center justify-between gap-4 rounded-2xl border border-[var(--gs-border)] bg-[var(--gs-card)] px-4 sm:px-5 backdrop-blur-xl shadow-[0_2px_10px_rgba(15,23,42,0.04)]">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="shrink-0 rounded-xl p-2 text-[var(--gs-muted)] hover:bg-black/[0.05] dark:hover:bg-white/10 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex min-w-0 flex-1 max-w-md items-center justify-between gap-3 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-bg)]/80 px-3.5 py-1.5 text-left text-[13.5px] text-[var(--gs-muted)] transition hover:border-[var(--gs-forest)]/40 cursor-pointer"
            >
              <span className="flex min-w-0 items-center gap-2 truncate">
                <Search className="h-4 w-4 shrink-0" />
                <span className="truncate">Search workspace...</span>
              </span>
              <kbd className="hidden sm:inline-flex shrink-0 items-center gap-0.5 rounded-md border border-[var(--gs-border)] bg-[var(--gs-card-solid)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--gs-muted)]">
                <Command className="h-3 w-3" />K
              </kbd>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {hasPermission("employees.manage") && (
              <button
                type="button"
                onClick={() => navigate("/employees?new=1")}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-[var(--gs-sage)] px-3 py-1.5 text-[13px] font-medium text-[var(--gs-accent-text)] transition hover:bg-[#007AFF]/16 cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Add Employee
              </button>
            )}

            {/* Theme toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-8.5 w-8.5 items-center justify-center rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card-solid)] text-[var(--gs-muted)] transition hover:text-[var(--gs-text)] cursor-pointer"
              aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
              title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
            >
              {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>

            {/* Notifications popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setUserMenuOpen(false);
                }}
                className="relative flex h-8.5 w-8.5 items-center justify-center rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card-solid)] text-[var(--gs-muted)] transition hover:text-[var(--gs-text)] cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--gs-forest)] px-1 text-[10px] font-semibold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: "easeOut" }}
                    className="absolute right-0 mt-2 w-80 rounded-2xl border border-[var(--gs-border)] bg-[var(--gs-card-solid)] p-3.5 shadow-xl z-40"
                  >
                    <div className="flex items-center justify-between px-1 pb-2 border-b border-[var(--gs-border)]">
                      <span className="text-[13.5px] font-semibold">Notifications</span>
                      <Link
                        to="/notifications"
                        className="text-[12px] font-medium text-[var(--gs-accent-text)] hover:underline"
                      >
                        View all
                      </Link>
                    </div>
                    <div className="mt-2 max-h-64 overflow-y-auto space-y-1">
                      {notifications.length === 0 ? (
                        <p className="py-6 text-center text-[13px] text-[var(--gs-muted)]">
                          You are all caught up.
                        </p>
                      ) : (
                        notifications.slice(0, 5).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              if (!n.isRead) void markRead(n.id);
                              setNotifOpen(false);
                              if (n.link) navigate(n.link);
                            }}
                            className={cn(
                              "w-full rounded-xl p-2.5 text-left transition hover:bg-[var(--gs-sage-soft)] cursor-pointer",
                              !n.isRead && "bg-[var(--gs-sage-soft)]/70"
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[13px] font-medium text-[var(--gs-text)]">
                                {n.title}
                              </p>
                              {!n.isRead && (
                                <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--gs-forest)]" />
                              )}
                            </div>
                            <p className="mt-0.5 line-clamp-2 text-[12px] text-[var(--gs-muted)]">
                              {n.body}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* User profile menu */}
            {user && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen((o) => !o);
                    setNotifOpen(false);
                  }}
                  className="flex items-center gap-2 rounded-xl border border-[var(--gs-border)] bg-[var(--gs-card-solid)] py-1 pl-1.5 pr-3 transition hover:bg-black/[0.03] dark:hover:bg-white/[0.06] cursor-pointer"
                >
                  <Avatar
                    name={user.profile.fullName}
                    src={user.profile.avatarUrl}
                    size="sm"
                  />
                  <div className="hidden md:block text-left">
                    <p className="text-[13px] font-medium leading-tight text-[var(--gs-text)]">
                      {user.profile.fullName}
                    </p>
                    <p className="text-[11px] leading-tight text-[var(--gs-muted)]">
                      {user.profile.employeeCode}
                    </p>
                  </div>
                </button>

                <AnimatePresence>
                  {userMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.98 }}
                      transition={{ duration: 0.16, ease: "easeOut" }}
                      className="absolute right-0 mt-2 w-56 rounded-2xl border border-[var(--gs-border)] bg-[var(--gs-card-solid)] p-2 shadow-xl z-40"
                    >
                      <div className="px-2.5 py-2 border-b border-[var(--gs-border)]">
                        <p className="text-[13px] font-semibold text-[var(--gs-text)]">
                          {user.profile.fullName}
                        </p>
                        <p className="text-[12px] text-[var(--gs-muted)] truncate">
                          {user.email}
                        </p>
                      </div>
                      <div className="mt-1 space-y-0.5">
                        <Link
                          to="/profile"
                          className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-[13px] text-[var(--gs-text)] hover:bg-[var(--gs-sage-soft)]"
                        >
                          <User className="h-4 w-4 text-[var(--gs-muted)]" />
                          My Profile & Security
                        </Link>
                        <button
                          type="button"
                          onClick={handleLogout}
                          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] text-[var(--gs-error)] hover:bg-[var(--gs-error)]/10 cursor-pointer"
                        >
                          <LogOut className="h-4 w-4" />
                          Sign Out
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        </header>

        {/* Main Workspace */}
        <main className="mx-auto w-full max-w-[1500px] flex-1 p-5 sm:p-7 lg:p-8">
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
          >
            {children}
          </motion.div>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
