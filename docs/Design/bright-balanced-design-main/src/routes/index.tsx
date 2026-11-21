import { createFileRoute, Link } from "@tanstack/react-router";
import { FolderOpen, Plus, Cpu, Sparkles, Clock, ArrowRight, Boxes } from "lucide-react";
import { Page, GhostMark, Meter } from "@/components/ghost/ui";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "LocalGhost IDE — Старт" },
      { name: "description", content: "Офлайн AI-IDE: откройте проект и работайте с локальным агентом без облака." },
      { property: "og:title", content: "LocalGhost IDE — Старт" },
      { property: "og:description", content: "Офлайн AI-IDE с локальным агентом на вашем железе." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Welcome,
});

const recent = [
  { name: "payments-core", path: "K:/work/payments-core", lang: "Rust", time: "2 ч назад", tone: "bg-accent" },
  { name: "ghost-ui", path: "K:/New project IDE/ui", lang: "TypeScript", time: "вчера", tone: "bg-primary" },
  { name: "ml-sandbox", path: "D:/lab/ml-sandbox", lang: "Python", time: "3 дня назад", tone: "bg-sun" },
  { name: "infra-scripts", path: "D:/ops/infra", lang: "Go", time: "неделю назад", tone: "bg-violet" },
];

function Welcome() {
  return (
    <Page>
      <section className="mx-auto grid max-w-6xl gap-10 px-6 pb-20 pt-10 lg:grid-cols-[1.2fr_1fr]">
        <div className="animate-rise">
          <div className="mb-8 inline-block animate-float"><GhostMark size={72} /></div>
          <h1 className="font-display text-5xl leading-[1.05] tracking-tight md:text-6xl">
            Ваш код.<br /><span className="text-brand">Ваш агент.</span><br />Ни байта наружу.
          </h1>
          <p className="mt-6 max-w-md text-lg text-muted-foreground">
            Локальный AI-помощник на вашей видеокарте. Без интернета, без подписки, без компромиссов.
          </p>
          <div className="mt-10 flex flex-wrap gap-3">
            <Link to="/workspace" className="group inline-flex items-center gap-2 rounded-2xl bg-primary px-6 py-3.5 font-semibold text-primary-foreground shadow-glow transition-transform hover:-translate-y-0.5">
              <FolderOpen className="h-5 w-5" /> Открыть проект
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Link>
            <button className="inline-flex items-center gap-2 rounded-2xl glass px-6 py-3.5 font-medium transition-colors hover:bg-secondary">
              <Plus className="h-5 w-5" /> Новый из шаблона
            </button>
          </div>
          <div className="mt-6 flex gap-5 text-sm text-muted-foreground">
            <span><kbd className="font-mono text-foreground">Ctrl+O</kbd> открыть</span>
            <span><kbd className="font-mono text-foreground">Ctrl+P</kbd> поиск</span>
          </div>
        </div>

        <div className="space-y-4 animate-rise" style={{ animationDelay: ".1s" }}>
          <div className="glass rounded-3xl p-6 shadow-soft">
            <div className="mb-5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/15 text-primary"><Cpu className="h-5 w-5" /></span>
                <div>
                  <div className="font-semibold">Radeon RX 580</div>
                  <div className="text-xs text-muted-foreground">Vulkan 1.3 · Xeon E5-2630 v4</div>
                </div>
              </div>
              <Link to="/setup" className="text-xs text-primary hover:underline">Тюнер →</Link>
            </div>
            <div className="space-y-4">
              <Meter label="VRAM" value={6.1} max={8} unit="ГБ" />
              <Meter label="ОЗУ" value={9.4} max={24} unit="ГБ" tone="violet" />
            </div>
            <div className="mt-5 grid grid-cols-3 gap-2 text-center">
              {[["31", "ток/с"], ["32k", "контекст"], ["7B", "Qwen Coder"]].map(([v, l]) => (
                <div key={l} className="rounded-xl bg-muted/60 py-3">
                  <div className="font-display text-lg">{v}</div>
                  <div className="text-[11px] text-muted-foreground">{l}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="glass rounded-3xl p-2 shadow-soft">
            <div className="flex items-center gap-2 px-4 pb-2 pt-3 text-xs uppercase tracking-widest text-muted-foreground"><Clock className="h-3.5 w-3.5" /> Недавние</div>
            {recent.map((r) => (
              <Link key={r.name} to="/workspace" className="group flex items-center gap-4 rounded-2xl px-4 py-3 transition-colors hover:bg-secondary">
                <span className={`h-8 w-1 rounded-full ${r.tone}`} />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{r.name}</div>
                  <div className="truncate font-mono text-xs text-muted-foreground">{r.path}</div>
                </div>
                <span className="text-xs text-muted-foreground">{r.time}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-6 pb-24 md:grid-cols-3">
        {[
          { i: Sparkles, t: "Адаптивная память", d: "Агент помнит ваши правила и стиль проекта.", c: "text-violet bg-violet/15" },
          { i: Cpu, t: "Авто-тюнер железа", d: "Оптимум для GPU за одну кнопку.", c: "text-primary bg-primary/15" },
          { i: Boxes, t: "Откат в один клик", d: "Каждый шаг агента — чекпоинт.", c: "text-accent bg-accent/15" },
        ].map(({ i: I, t, d, c }) => (
          <div key={t} className="glass rounded-3xl p-6 transition-transform hover:-translate-y-1">
            <span className={`mb-4 grid h-10 w-10 place-items-center rounded-xl ${c}`}><I className="h-5 w-5" /></span>
            <div className="font-semibold">{t}</div>
            <p className="mt-1 text-sm text-muted-foreground">{d}</p>
          </div>
        ))}
      </section>
    </Page>
  );
}
