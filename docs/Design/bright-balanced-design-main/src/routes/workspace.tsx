import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Files, GitBranch, Bug, Brain, History, Puzzle, Settings, Search, Send, ChevronRight, FileCode2, Folder, TerminalSquare, Undo2, Check, X } from "lucide-react";
import { GhostMark, Shield } from "@/components/ghost/ui";

export const Route = createFileRoute("/workspace")({
  head: () => ({
    meta: [
      { title: "Рабочее пространство — LocalGhost IDE" },
      { name: "description", content: "Редактор, чат с локальным агентом, diff и терминал на одном экране." },
      { property: "og:title", content: "Рабочее пространство — LocalGhost IDE" },
      { property: "og:description", content: "Код, агент и терминал в одном окне — полностью офлайн." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Workspace,
});

const rail = [Files, Search, GitBranch, Bug, Brain, History, Puzzle];
const tree = [
  { d: 0, n: "src", f: true }, { d: 1, n: "payments", f: true }, { d: 2, n: "charge.ts", a: true },
  { d: 2, n: "refund.ts" }, { d: 1, n: "utils", f: true }, { d: 2, n: "money.ts" }, { d: 0, n: "tests", f: true }, { d: 0, n: "package.json" },
];
type Tok = [string, string];
const K = "text-violet", S = "text-sun", F = "text-primary", C = "text-muted-foreground", T = "text-accent", N = "";
const code: { t: Tok[]; add?: boolean; del?: boolean }[] = [
  { t: [[K, "import"], [N, " dayjs "], [K, "from"], [S, " \"dayjs\""], [N, ";"]] },
  { t: [[K, "import"], [N, " { toCents } "], [K, "from"], [S, " \"../utils/money\""], [N, ";"]] },
  { t: [] },
  { t: [[C, "// Создаёт платёж и фиксирует время по UTC"]] },
  { t: [[K, "export async function"], [F, " charge"], [N, "(amount: "], [T, "number"], [N, ", userId: "], [T, "string"], [N, ") {"]] },
  { t: [[N, "  "], [K, "const"], [N, " at = "], [K, "new"], [F, " Date"], [N, "();"]], del: true },
  { t: [[N, "  "], [K, "const"], [N, " at = "], [F, "dayjs"], [N, "().utc();"]], add: true },
  { t: [[N, "  "], [K, "const"], [N, " cents = "], [F, "toCents"], [N, "(amount);"]] },
  { t: [[N, "  "], [K, "if"], [N, " (cents <= "], [T, "0"], [N, ") "], [K, "throw new"], [F, " Error"], [N, "("], [S, "\"bad amount\""], [N, ");"]] },
  { t: [[N, "  "], [K, "return"], [N, " db.payments."], [F, "insert"], [N, "({ userId, cents, at });"]] },
  { t: [[N, "}"]] },
];

function Workspace() {
  const [active, setActive] = useState(0);
  const [applied, setApplied] = useState<null | boolean>(null);
  return (
    <div className="flex h-screen flex-col bg-background text-sm">
      <div className="flex flex-1 overflow-hidden">
        <aside className="flex w-14 flex-col items-center gap-1 bg-sidebar py-3">
          <Link to="/" className="mb-3"><GhostMark size={28} /></Link>
          {rail.map((I, i) => (
            <button key={i} onClick={() => setActive(i)} className={`relative grid h-10 w-10 place-items-center rounded-xl transition-colors ${active === i ? "bg-sidebar-accent text-primary" : "text-muted-foreground hover:text-foreground"}`}>
              {active === i && <span className="absolute -left-2 h-5 w-1 rounded-full bg-primary" />}
              <I className="h-[18px] w-[18px]" />
            </button>
          ))}
          <button className="mt-auto grid h-10 w-10 place-items-center rounded-xl text-muted-foreground hover:text-foreground"><Settings className="h-[18px] w-[18px]" /></button>
        </aside>

        <aside className="hidden w-60 flex-col border-r border-sidebar-border bg-sidebar md:flex">
          <div className="px-4 py-3 text-[11px] uppercase tracking-widest text-muted-foreground">payments-core</div>
          {tree.map((t) => (
            <div key={t.n} style={{ paddingLeft: 12 + t.d * 14 }} className={`mx-2 flex cursor-pointer items-center gap-2 rounded-lg py-1.5 pr-2 ${t.a ? "bg-sidebar-accent text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
              {t.f ? <><ChevronRight className="h-3.5 w-3.5 rotate-90" /><Folder className="h-4 w-4 text-sun" /></> : <FileCode2 className={`ml-5 h-4 w-4 ${t.a ? "text-primary" : ""}`} />}
              {t.n}
            </div>
          ))}
        </aside>

        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-1 border-b border-border bg-sidebar px-2">
            {["charge.ts", "money.ts"].map((t, i) => (
              <div key={t} className={`flex items-center gap-2 rounded-t-xl px-4 py-2.5 ${i === 0 ? "bg-background text-foreground" : "text-muted-foreground"}`}>
                <FileCode2 className={`h-3.5 w-3.5 ${i === 0 ? "text-primary" : ""}`} />{t}
              </div>
            ))}
            <div className="ml-auto flex items-center gap-2 pr-2">
              <kbd className="rounded-lg bg-muted px-2 py-1 font-mono text-[11px] text-muted-foreground">Ctrl+K</kbd>
              <span className="text-xs text-muted-foreground">инлайн-генерация</span>
            </div>
          </div>
          <div className="flex-1 overflow-auto py-4 font-mono text-[13px] leading-7">
            {code.map((l, i) => {
              if (applied === true && l.del) return null;
              if (applied === false && l.add) return null;
              const tone = applied === null ? (l.add ? "bg-primary/10" : l.del ? "bg-destructive/10 line-through decoration-destructive/50" : "") : "";
              return (
                <div key={i} className={`flex ${tone}`}>
                  <span className="w-14 select-none pr-4 text-right text-muted-foreground/50">{i + 1}</span>
                  <span className="w-4 text-muted-foreground">{applied === null && (l.add ? <span className="text-primary">+</span> : l.del ? <span className="text-destructive">−</span> : "")}</span>
                  <span className="whitespace-pre">{l.t.map(([c, s], j) => <span key={j} className={c}>{s}</span>)}</span>
                </div>
              );
            })}
          </div>
          <div className="h-44 border-t border-border bg-sidebar">
            <div className="flex items-center gap-2 px-4 py-2 text-xs text-muted-foreground"><TerminalSquare className="h-3.5 w-3.5" /> Терминал</div>
            <pre className="px-4 font-mono text-xs leading-6 text-muted-foreground">
<span className="text-primary">➜</span> <span className="text-violet">payments-core</span> bun test{"\n"}<span className="text-primary">✓</span> charge › rejects zero amount  <span className="opacity-60">3ms</span>{"\n"}<span className="text-primary">✓</span> charge › stores utc timestamp <span className="opacity-60">5ms</span>{"\n"}<span className="text-foreground">2 passed</span> · 0 failed <span className="animate-blink">▍</span>
            </pre>
          </div>
        </section>

        <aside className="hidden w-[360px] flex-col border-l border-border bg-sidebar lg:flex">
          <div className="flex items-center justify-between px-5 py-3.5">
            <div className="flex items-center gap-2 font-semibold"><span className="h-2 w-2 rounded-full bg-primary animate-pulse-ring" /> Агент</div>
            <span className="rounded-full bg-muted px-2.5 py-1 font-mono text-[11px] text-muted-foreground">Qwen 7B · Кодер + Ревьюер</span>
          </div>
          <div className="flex-1 space-y-4 overflow-auto px-5 pb-4">
            <div className="ml-8 rounded-2xl rounded-br-md bg-secondary px-4 py-3">Используй dayjs вместо Date в платежах</div>
            <div className="rounded-2xl bg-violet/10 px-4 py-3 text-xs text-violet"><Brain className="mr-1.5 inline h-3.5 w-3.5" />Запомнил правило: «dayjs вместо Date»</div>
            <div className="rounded-2xl rounded-bl-md glass px-4 py-3">
              <p>Заменил <code className="font-mono text-accent">new Date()</code> на <code className="font-mono text-primary">dayjs().utc()</code> в <span className="font-mono">charge.ts</span>. Ревьюер подтвердил — тесты проходят.</p>
              {applied === null ? (
                <div className="mt-3 flex gap-2">
                  <button onClick={() => setApplied(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground"><Check className="h-3.5 w-3.5" />Принять</button>
                  <button onClick={() => setApplied(false)} className="inline-flex items-center gap-1.5 rounded-xl bg-muted px-3 py-2 text-xs"><X className="h-3.5 w-3.5" />Отклонить</button>
                </div>
              ) : (
                <button onClick={() => setApplied(null)} className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><Undo2 className="h-3.5 w-3.5" />{applied ? "Принято · откатить к чекпоинту" : "Отклонено · вернуть"}</button>
              )}
            </div>
          </div>
          <div className="p-4">
            <div className="flex items-end gap-2 rounded-2xl bg-muted/70 p-2 ring-1 ring-border focus-within:ring-primary/50">
              <textarea rows={2} placeholder="Спросите агента… @rules @file" className="flex-1 resize-none bg-transparent px-2 py-1 outline-none placeholder:text-muted-foreground" />
              <button className="grid h-9 w-9 place-items-center rounded-xl bg-primary text-primary-foreground"><Send className="h-4 w-4" /></button>
            </div>
          </div>
        </aside>
      </div>

      <footer className="flex items-center gap-5 border-t border-border bg-sidebar px-4 py-1.5 font-mono text-[11px] text-muted-foreground">
        <Shield />
        <span className="flex items-center gap-1.5"><GitBranch className="h-3 w-3" />main</span>
        <span className="ml-auto">RX 580 · VRAM 6.1/8 ГБ</span>
        <span>RAM 9.4/24 ГБ</span>
        <span className="text-primary">31 ток/с</span>
      </footer>
    </div>
  );
}
