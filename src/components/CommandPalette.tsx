import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  CheckSquare,
  CornerDownLeft,
  FolderKanban,
  Moon,
  Search,
  Sun,
  User,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { cn } from "@/components/ui/Primitives";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { apiRequest } from "@/lib/api";
import { SIDEBAR_NAV } from "@/lib/navigation";

interface SearchResult {
  employees: Array<{
    id: string;
    full_name: string;
    designation: string;
    employee_code: string;
    department_name: string;
  }>;
  tasks: Array<{
    id: string;
    title: string;
    status: string;
    project_name: string | null;
  }>;
  projects: Array<{
    id: string;
    name: string;
    client_name: string;
    status: string;
  }>;
}

interface PaletteEntry {
  id: string;
  section: string;
  title: string;
  subtitle?: string;
  badge?: string;
  icon: ReactNode;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult>({
    employees: [],
    tasks: [],
    projects: [],
  });
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const navigate = useNavigate();
  const { user, hasPermission } = useAuth();
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    if (!open) {
      setQuery("");
      setResults({ employees: [], tasks: [], projects: [] });
      setActiveIndex(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !query.trim()) {
      setResults({ employees: [], tasks: [], projects: [] });
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await apiRequest<SearchResult>(
          `/api/search?q=${encodeURIComponent(query.trim())}`
        );
        setResults(data);
      } catch {
        setResults({ employees: [], tasks: [], projects: [] });
      } finally {
        setLoading(false);
      }
    }, 160);
    return () => clearTimeout(timer);
  }, [open, query]);

  const goTo = (path: string) => {
    const resolved =
      path === "/my-employee-profile" && user ? `/employees/${user.id}` : path;
    navigate(resolved);
    onClose();
  };

  const entries = useMemo<PaletteEntry[]>(() => {
    const list: PaletteEntry[] = [];
    const q = query.trim().toLowerCase();

    for (const emp of results.employees) {
      list.push({
        id: `emp-${emp.id}`,
        section: "Employees",
        title: emp.full_name,
        subtitle: `${emp.designation} · ${emp.department_name}`,
        badge: emp.employee_code,
        icon: <User className="h-4 w-4 text-[var(--gs-accent-text)]" />,
        onSelect: () => goTo(`/employees/${emp.id}`),
      });
    }

    for (const t of results.tasks) {
      list.push({
        id: `task-${t.id}`,
        section: "Tasks",
        title: t.title,
        subtitle: t.project_name || "General",
        badge: t.status.replace("_", " "),
        icon: <CheckSquare className="h-4 w-4 text-[var(--gs-accent-text)]" />,
        onSelect: () => goTo(`/tasks/${t.id}`),
      });
    }

    for (const p of results.projects) {
      list.push({
        id: `proj-${p.id}`,
        section: "Projects",
        title: p.name,
        subtitle: p.client_name,
        badge: p.status,
        icon: <FolderKanban className="h-4 w-4 text-[var(--gs-accent-text)]" />,
        onSelect: () => goTo(`/projects/${p.id}`),
      });
    }

    // Quick actions
    const themeTitle = theme === "light" ? "Switch to Dark Mode" : "Switch to Light Mode";
    if (!q || themeTitle.toLowerCase().includes(q) || "theme".includes(q)) {
      list.push({
        id: "action-theme",
        section: "Quick Actions",
        title: themeTitle,
        subtitle: "Appearance preference",
        icon: theme === "light" ? <Moon className="h-4 w-4 text-[var(--gs-muted)]" /> : <Sun className="h-4 w-4 text-[var(--gs-muted)]" />,
        onSelect: () => {
          toggleTheme();
          onClose();
        },
      });
    }

    const allPages = SIDEBAR_NAV.flatMap((g) => g.items).filter(
      (item) => !item.requiresPermission || hasPermission(item.requiresPermission)
    );
    for (const page of allPages) {
      if (!q || page.label.toLowerCase().includes(q)) {
        const Icon = page.icon;
        list.push({
          id: `page-${page.id}`,
          section: "Navigation",
          title: page.label,
          badge: page.phase > 1 ? `Phase ${page.phase}` : undefined,
          icon: <Icon className="h-4 w-4 text-[var(--gs-muted)]" />,
          onSelect: () => goTo(page.path),
        });
      }
    }

    return list.slice(0, 14);
  }, [results, query, theme, hasPermission, user]);

  useEffect(() => {
    setActiveIndex(0);
  }, [entries.length, query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (entries.length === 0 ? 0 : (i + 1) % entries.length));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) =>
          entries.length === 0 ? 0 : (i - 1 + entries.length) % entries.length
        );
      } else if (e.key === "Enter" && entries[activeIndex]) {
        e.preventDefault();
        entries[activeIndex].onSelect();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, entries, activeIndex, onClose]);

  const sections = Array.from(new Set(entries.map((e) => e.section)));

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[11vh] px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
          />
          <motion.div
            role="dialog"
            aria-label="Command palette and global search"
            initial={{ opacity: 0, scale: 0.98, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -8 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--gs-border)] bg-[var(--gs-card-solid)] shadow-2xl"
          >
            <div className="flex items-center gap-3 border-b border-[var(--gs-border)] px-4 py-3.5">
              <Search className="h-4.5 w-4.5 text-[var(--gs-muted)]" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type a command or search employees, tasks, projects..."
                className="w-full bg-transparent text-[14px] text-[var(--gs-text)] placeholder:text-[var(--gs-muted)] focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                className="rounded-md p-1 text-[var(--gs-muted)] hover:bg-[var(--gs-sage-soft)] cursor-pointer"
                aria-label="Close search"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[56vh] overflow-y-auto p-2.5 space-y-3">
              {loading && (
                <p className="px-2.5 py-1.5 text-xs text-[var(--gs-muted)]">Searching workspace...</p>
              )}

              {entries.length === 0 && !loading && (
                <p className="py-8 text-center text-[13px] text-[var(--gs-muted)]">
                  No matching commands or workspace items.
                </p>
              )}

              {sections.map((sec) => (
                <div key={sec}>
                  <p className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--gs-muted)]">
                    {sec}
                  </p>
                  <div className="space-y-0.5">
                    {entries
                      .filter((e) => e.section === sec)
                      .map((entry) => {
                        const idx = entries.findIndex((x) => x.id === entry.id);
                        const isSelected = idx === activeIndex;
                        return (
                          <button
                            key={entry.id}
                            type="button"
                            onMouseEnter={() => setActiveIndex(idx)}
                            onClick={entry.onSelect}
                            className={cn(
                              "flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition-colors duration-100 cursor-pointer",
                              isSelected
                                ? "bg-[var(--gs-sage-soft)] text-[var(--gs-text)]"
                                : "hover:bg-[var(--gs-sage-soft)]/60"
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              {entry.icon}
                              <div className="min-w-0">
                                <p className="truncate text-[13.5px] font-medium text-[var(--gs-text)]">
                                  {entry.title}
                                </p>
                                {entry.subtitle && (
                                  <p className="truncate text-[12px] text-[var(--gs-muted)]">
                                    {entry.subtitle}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2 pl-3">
                              {entry.badge && (
                                <span className="rounded-md bg-[var(--gs-bg)] px-1.5 py-0.5 text-[11px] font-medium capitalize text-[var(--gs-muted)]">
                                  {entry.badge}
                                </span>
                              )}
                              {isSelected ? (
                                <CornerDownLeft className="h-3.5 w-3.5 text-[var(--gs-accent-text)]" />
                              ) : (
                                <ArrowRight className="h-3.5 w-3.5 text-[var(--gs-muted)]/60" />
                              )}
                            </div>
                          </button>
                        );
                      })}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-[var(--gs-border)] bg-[var(--gs-bg)]/70 px-4 py-2 text-[11.5px] text-[var(--gs-muted)]">
              <span>↑↓ Navigate · ↵ Open · Esc Close</span>
              <span>Grow Socialee Command</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
