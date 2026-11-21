import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Check, Cpu, Gauge, HardDrive, Zap, PartyPopper } from "lucide-react";
import { Page, Meter } from "@/components/ghost/ui";

export const Route = createFileRoute("/setup")({
  head: () => ({
    meta: [
      { title: "Мастер настройки — LocalGhost IDE" },
      { name: "description", content: "Пошаговая автодиагностика GPU, расчёт VRAM и бенчмарк локальной модели." },
      { property: "og:title", content: "Мастер настройки — LocalGhost IDE" },
      { property: "og:description", content: "Автодиагностика Vulkan, калькулятор VRAM и smoke-бенчмарк." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Setup,
});

const steps = [
  { t: "Диагностика", i: Cpu },
  { t: "Модель", i: HardDrive },
  { t: "VRAM", i: Gauge },
  { t: "Бенчмарк", i: Zap },
  { t: "Готово", i: PartyPopper },
];
const models = [
  { n: "Qwen2.5-Coder-7B", q: "Q5_K_M", s: "5.4 ГБ", sp: "~31 ток/с", rec: true },
  { n: "Qwen2.5-Coder-14B", q: "Q4_K_M", s: "8.9 ГБ", sp: "~14 ток/с", rec: false },
  { n: "DeepSeek-Coder-6.7B", q: "Q5_K_M", s: "4.8 ГБ", sp: "~33 ток/с", rec: false },
];

function Setup() {
  const [step, setStep] = useState(1);
  const [model, setModel] = useState(0);
  return (
    <Page>
      <section className="mx-auto max-w-4xl px-6 pb-24 pt-6">
        <ol className="mb-10 flex items-center">
          {steps.map((s, idx) => {
            const done = idx < step, cur = idx === step;
            return (
              <li key={s.t} className="flex flex-1 items-center last:flex-none">
                <button onClick={() => setStep(idx)} className="flex flex-col items-center gap-2">
                  <span className={`grid h-11 w-11 place-items-center rounded-2xl transition-all ${done ? "bg-primary text-primary-foreground" : cur ? "bg-secondary text-primary shadow-glow" : "bg-muted text-muted-foreground"}`}>
                    {done ? <Check className="h-5 w-5" /> : <s.i className="h-5 w-5" />}
                  </span>
                  <span className={`text-xs ${cur ? "text-foreground" : "text-muted-foreground"}`}>{s.t}</span>
                </button>
                {idx < steps.length - 1 && <span className={`mx-2 mb-6 h-0.5 flex-1 rounded-full ${done ? "bg-primary" : "bg-muted"}`} />}
              </li>
            );
          })}
        </ol>

        <div key={step} className="glass animate-rise rounded-[2rem] p-8 shadow-soft md:p-10">
          {step === 0 && (
            <div>
              <h2 className="font-display text-3xl">Нашли ваше железо</h2>
              <p className="mt-2 text-muted-foreground">Всё совместимо — Vulkan Compute готов к работе.</p>
              <div className="mt-8 grid gap-3 md:grid-cols-3">
                {[["GPU", "Radeon RX 580", "8192 МБ · Vulkan 1.3"], ["CPU", "Xeon E5-2630 v4", "10C / 20T · AVX2"], ["RAM", "24 ГБ", "DDR4 · свободно 14 ГБ"]].map(([k, v, d]) => (
                  <div key={k} className="rounded-2xl bg-muted/60 p-5">
                    <div className="text-xs uppercase tracking-widest text-primary">{k}</div>
                    <div className="mt-2 font-semibold">{v}</div>
                    <div className="text-xs text-muted-foreground">{d}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {step === 1 && (
            <div>
              <h2 className="font-display text-3xl">Выберите модель</h2>
              <p className="mt-2 text-muted-foreground">Мы подобрали лучшую под 8 ГБ видеопамяти.</p>
              <div className="mt-8 space-y-3">
                {models.map((m, i) => (
                  <button key={m.n} onClick={() => setModel(i)} className={`flex w-full items-center gap-4 rounded-2xl p-5 text-left transition-all ${model === i ? "bg-primary/10 ring-1 ring-primary/50" : "bg-muted/50 hover:bg-muted"}`}>
                    <span className={`grid h-5 w-5 place-items-center rounded-full border-2 ${model === i ? "border-primary" : "border-muted-foreground/40"}`}>{model === i && <span className="h-2 w-2 rounded-full bg-primary" />}</span>
                    <div className="flex-1">
                      <div className="flex items-center gap-2 font-semibold">{m.n}{m.rec && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-accent">рекомендуем</span>}</div>
                      <div className="font-mono text-xs text-muted-foreground">{m.q} · {m.s}</div>
                    </div>
                    <span className="font-mono text-sm text-primary">{m.sp}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {step === 2 && (
            <div>
              <h2 className="font-display text-3xl">Распределение памяти</h2>
              <p className="mt-2 text-muted-foreground">Все 99 слоёв в GPU, KV-кэш квантован в q8_0.</p>
              <div className="mt-8 flex h-14 overflow-hidden rounded-2xl text-xs font-medium">
                <div className="grid place-items-center bg-primary text-primary-foreground" style={{ width: "62%" }}>Веса 5.0 ГБ</div>
                <div className="grid place-items-center bg-violet text-primary-foreground" style={{ width: "16%" }}>KV 1.3</div>
                <div className="grid place-items-center bg-sun text-primary-foreground" style={{ width: "6%" }}>.5</div>
                <div className="grid flex-1 place-items-center bg-muted text-muted-foreground">запас 1.2</div>
              </div>
              <div className="mt-8 grid gap-5 md:grid-cols-2">
                <Meter label="GPU слои" value={99} max={99} unit="" />
                <Meter label="Контекст" value={32} max={32} unit="k" tone="violet" />
                <Meter label="Потоки CPU" value={10} max={20} unit="" tone="sun" />
                <Meter label="Batch" value={512} max={1024} unit="" tone="accent" />
              </div>
            </div>
          )}
          {step === 3 && (
            <div className="text-center">
              <h2 className="font-display text-3xl">Пробный запуск</h2>
              <div className="mx-auto mt-8 grid h-44 w-44 place-items-center rounded-full bg-brand p-1.5 shadow-glow">
                <div className="grid h-full w-full place-items-center rounded-full bg-background">
                  <div><div className="font-display text-5xl">31.4</div><div className="text-xs text-muted-foreground">токенов / сек</div></div>
                </div>
              </div>
              <pre className="mx-auto mt-8 max-w-md rounded-2xl bg-muted/60 p-4 text-left font-mono text-xs text-muted-foreground">
<span className="text-primary">✓</span> prompt eval  412 ток/с{"\n"}<span className="text-primary">✓</span> generation   31.4 ток/с{"\n"}<span className="text-primary">✓</span> first token  180 мс<span className="animate-blink">▍</span>
              </pre>
            </div>
          )}
          {step === 4 && (
            <div className="py-6 text-center">
              <div className="mx-auto grid h-20 w-20 animate-float place-items-center rounded-3xl bg-primary/15 text-primary"><Check className="h-10 w-10" /></div>
              <h2 className="mt-6 font-display text-3xl">Всё готово</h2>
              <p className="mt-2 text-muted-foreground">{models[model]?.n} работает локально. Интернет больше не нужен.</p>
              <Link to="/workspace" className="mt-8 inline-flex rounded-2xl bg-primary px-6 py-3.5 font-semibold text-primary-foreground shadow-glow">Открыть рабочее пространство</Link>
            </div>
          )}
        </div>

        <div className="mt-6 flex justify-between">
          <button disabled={step === 0} onClick={() => setStep(step - 1)} className="rounded-2xl px-5 py-3 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-30">Назад</button>
          {step < 4 && <button onClick={() => setStep(step + 1)} className="rounded-2xl bg-secondary px-6 py-3 font-medium transition-colors hover:bg-muted">Далее</button>}
        </div>
      </section>
    </Page>
  );
}
