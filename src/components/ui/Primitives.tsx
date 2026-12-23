import { AnimatePresence, animate, motion, useReducedMotion } from "framer-motion";
import { Loader2, X } from "lucide-react";
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { fetchAuthorizedBlobUrl, getInitials } from "@/lib/api";

export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  icon?: ReactNode;
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  icon,
  children,
  className,
  disabled,
  ...props
}: ButtonProps) {
  const variants: Record<NonNullable<ButtonProps["variant"]>, string> = {
    primary:
      "bg-[var(--gs-forest)] text-white hover:bg-[var(--gs-forest-hover)] shadow-xs",
    secondary:
      "bg-[var(--gs-sage)] text-[var(--gs-accent-text)] hover:bg-[#007AFF]/16 dark:hover:bg-[#0A84FF]/24",
    outline:
      "border border-[var(--gs-border)] bg-[var(--gs-card-solid)] text-[var(--gs-text)] hover:bg-black/[0.03] dark:hover:bg-white/[0.06]",
    ghost:
      "bg-transparent text-[var(--gs-muted)] hover:bg-black/[0.045] dark:hover:bg-white/[0.08] hover:text-[var(--gs-text)]",
    danger:
      "bg-[var(--gs-error)] text-white hover:opacity-90 shadow-xs",
  };

  const sizes: Record<NonNullable<ButtonProps["size"]>, string> = {
    sm: "h-8 px-3 text-[13px] rounded-lg gap-1.5",
    md: "h-9.5 px-4 text-[13.5px] rounded-xl gap-2",
    lg: "h-10.5 px-5 text-[14px] rounded-xl gap-2",
  };

  return (
    <button
      disabled={disabled || loading}
      className={cn(
        "inline-flex items-center justify-center font-medium transition-all duration-150 ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-55 cursor-pointer",
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function Card({
  children,
  className,
  interactive = false,
  variant = "default",
}: {
  children: ReactNode;
  className?: string;
  interactive?: boolean;
  variant?: "default" | "glass";
}) {
  return (
    <div
      className={cn(
        variant === "glass"
          ? "rounded-2xl border border-[var(--gs-border)] bg-white/94 dark:bg-[#191E28]/92 backdrop-blur-md p-5 shadow-[0_2px_10px_rgba(15,23,42,0.04)]"
          : "rounded-2xl border border-[var(--gs-border)] bg-[var(--gs-card)] backdrop-blur-md p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)]",
        interactive &&
          "transition-all duration-150 ease-out hover:-translate-y-[1px] hover:border-[var(--gs-forest)]/30 hover:shadow-[0_6px_18px_rgba(15,23,42,0.06)]",
        className
      )}
    >
      {children}
    </div>
  );
}

export type BadgeTone = "success" | "warning" | "error" | "sage" | "neutral";

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  const tones: Record<BadgeTone, string> = {
    success:
      "bg-[#16794B]/12 text-[#115E3A] dark:bg-[#34D399]/16 dark:text-[#6EE7B7]",
    warning:
      "bg-[#D97706]/14 text-[#92400E] dark:bg-[#FBBF24]/16 dark:text-[#FCD34D]",
    error:
      "bg-[#DC2626]/12 text-[#991B1B] dark:bg-[#F87171]/16 dark:text-[#FCA5A5]",
    sage:
      "bg-[#007AFF]/10 text-[#0055B3] dark:bg-[#0A84FF]/18 dark:text-[#7CC0FF]",
    neutral:
      "bg-black/[0.05] text-[var(--gs-muted)] dark:bg-white/[0.08]",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium whitespace-nowrap",
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function Avatar({
  name,
  src,
  size = "md",
  className,
}: {
  name: string;
  src?: string;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const sizes = {
    sm: "h-8 w-8 text-xs",
    md: "h-10 w-10 text-sm",
    lg: "h-12 w-12 text-base",
    xl: "h-16 w-16 text-xl",
  };

  const [resolvedSrc, setResolvedSrc] = useState<string>("");

  useEffect(() => {
    let active = true;
    let revokeUrl = "";
    if (!src) {
      setResolvedSrc("");
      return;
    }
    if (src.startsWith("/api/")) {
      fetchAuthorizedBlobUrl(src)
        .then((blobUrl) => {
          if (!active) {
            URL.revokeObjectURL(blobUrl);
            return;
          }
          revokeUrl = blobUrl;
          setResolvedSrc(blobUrl);
        })
        .catch(() => {
          if (active) setResolvedSrc("");
        });
    } else {
      setResolvedSrc(src);
    }
    return () => {
      active = false;
      if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    };
  }, [src]);

  if (resolvedSrc) {
    return (
      <img
        src={resolvedSrc}
        alt={name}
        className={cn("rounded-full object-cover border border-[var(--gs-border)]", sizes[size], className)}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-[var(--gs-sage)] font-semibold text-[var(--gs-accent-text)]",
        sizes[size],
        className
      )}
    >
      {getInitials(name)}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-lg bg-[var(--gs-sage-soft)]",
        className
      )}
    />
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[14px] border border-dashed border-[var(--gs-border)] bg-[var(--gs-card)] px-6 py-12 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--gs-sage-soft)] text-[var(--gs-accent-text)]">
        {icon}
      </div>
      <h3 className="text-[16px] font-semibold text-[var(--gs-text)]">{title}</h3>
      <p className="mt-1 max-w-md text-[13px] text-[var(--gs-muted)]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  maxWidth?: string;
}) {
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            onClick={onClose}
            className="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className={cn(
              "relative z-10 w-full max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--gs-border)] bg-[var(--gs-card-solid)] p-6 shadow-2xl",
              maxWidth
            )}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-[18px] font-semibold text-[var(--gs-text)]">{title}</h2>
                {subtitle && (
                  <p className="mt-0.5 text-[13px] text-[var(--gs-muted)]">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-[var(--gs-muted)] transition hover:bg-[var(--gs-sage-soft)] hover:text-[var(--gs-text)]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-5">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  danger = false,
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth="max-w-md">
      <p className="text-[14px] leading-relaxed text-[var(--gs-muted)]">{description}</p>
      <div className="mt-6 flex items-center justify-end gap-2.5">
        <Button variant="outline" onClick={onClose} disabled={loading}>
          Cancel
        </Button>
        <Button
          variant={danger ? "danger" : "primary"}
          onClick={onConfirm}
          loading={loading}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            onClick={onClose}
            className="fixed inset-0 bg-black/35 backdrop-blur-[1.5px]"
          />
          <motion.aside
            role="dialog"
            aria-modal="true"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-[var(--gs-border)] bg-[var(--gs-card-solid)] shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[var(--gs-border)] px-6 py-4.5">
              <div className="min-w-0">
                <h2 className="truncate text-[17px] font-semibold text-[var(--gs-text)]">{title}</h2>
                {subtitle && (
                  <p className="mt-0.5 truncate text-[12.5px] text-[var(--gs-muted)]">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-[var(--gs-muted)] transition hover:bg-[var(--gs-sage-soft)] hover:text-[var(--gs-text)] cursor-pointer"
                aria-label="Close drawer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6">{children}</div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

export function AnimatedNumber({
  value,
  suffix = "",
}: {
  value: number;
  suffix?: string;
}) {
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = useState(prefersReduced ? value : 0);

  useEffect(() => {
    if (prefersReduced) {
      setDisplay(value);
      return;
    }
    const controls = animate(0, value, {
      duration: 0.45,
      ease: "easeOut",
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    });
    return () => controls.stop();
  }, [value, prefersReduced]);

  return (
    <span className="tabular-nums">
      {display}
      {suffix}
    </span>
  );
}

export function AnimatedProgress({
  percent,
  className,
}: {
  percent: number;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div
      className={cn(
        "h-1.5 w-full overflow-hidden rounded-full bg-[var(--gs-sage-soft)]",
        className
      )}
    >
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${clamped}%` }}
        transition={{ duration: 0.45, ease: "easeOut" }}
        className="h-full rounded-full bg-[image:var(--gs-primary-gradient)]"
      />
    </div>
  );
}

export function StaggerGrid({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: 0.045,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 6 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.22, ease: "easeOut" },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function Switch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}: {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        "relative inline-flex h-6 w-10.5 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ease-out cursor-pointer disabled:opacity-45 disabled:pointer-events-none",
        checked
          ? "bg-[var(--gs-forest)] shadow-[inset_0_1px_2px_rgba(0,0,0,0.12)]"
          : "bg-black/[0.14] dark:bg-white/[0.18]"
      )}
    >
      <span
        className={cn(
          "inline-block h-5 w-5 rounded-full bg-white shadow-[0_1.5px_4px_rgba(0,0,0,0.22)] transition-transform duration-200 ease-out",
          checked ? "translate-x-4.5" : "translate-x-0"
        )}
      />
    </button>
  );
}
