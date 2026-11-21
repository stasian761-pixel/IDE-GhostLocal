import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

export function GhostMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      <defs>
        <linearGradient id="gg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--primary)" />
          <stop offset=".6" stopColor="var(--violet)" />
          <stop offset="1" stopColor="var(--accent)" />
        </linearGradient>
      </defs>
      <path d="M20 4c-7.2 0-12 5.3-12 12.5V34l4-3 4 3 4-3 4 3 4-3 4 3V16.5C32 9.3 27.2 4 20 4z" fill="url(#gg)" />
      <circle cx="15.5" cy="17" r="2.4" fill="var(--background)" />
      <circle cx="24.5" cy="17" r="2.4" fill="var(--background)" />
    </svg>
  );
}

export function Shield({ compact }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
      <span className="h-2 w-2 rounded-full bg-primary animate-pulse-ring" />
      {compact ? "100% Local" : "Air-Gapped Shield · 100% Local"}
    </span>
  );
}

export function Meter({ label, value, max, unit, tone = "primary" }: { label: string; value: number; max: number; unit: string; tone?: "primary" | "accent" | "violet" | "sun" }) {
  const pct = Math.round((value / max) * 100);
  const bar = { primary: "bg-primary", accent: "bg-accent", violet: "bg-violet", sun: "bg-sun" }[tone];
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono text-foreground">{value}<span className="text-muted-foreground">/{max} {unit}</span></span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function TopNav() {
  const items = [
    { to: "/", label: "Старт" },
    { to: "/setup", label: "Настройка" },
    { to: "/workspace", label: "Рабочее пространство" },
  ] as const;
  return (
    <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
      <Link to="/" className="flex items-center gap-3">
        <GhostMark size={30} />
        <span className="font-display text-base tracking-tight">LocalGhost</span>
      </Link>
      <nav className="glass flex gap-1 rounded-full p-1 text-sm">
        {items.map((i) => (
          <Link key={i.to} to={i.to} activeOptions={{ exact: true }}
            className="rounded-full px-4 py-1.5 text-muted-foreground transition-colors hover:text-foreground"
            activeProps={{ className: "bg-secondary text-foreground" }}>
            {i.label}
          </Link>
        ))}
      </nav>
      <Shield compact />
    </header>
  );
}

export function Page({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen overflow-hidden bg-background bg-aurora">
      <div className="pointer-events-none absolute inset-0 grid-dots opacity-60" />
      <TopNav />
      <main className="relative z-10">{children}</main>
    </div>
  );
}
