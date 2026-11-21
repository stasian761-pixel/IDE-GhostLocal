/**
 * Пример React Email шаблона + функция отправки через Unisender Go.
 *
 * Куда положить:
 *   - emails/welcome.tsx (компонент)
 *   - src/server/email/send-welcome.ts (отправка)
 *
 * Зависимости:
 *   pnpm add @react-email/components @react-email/render
 *   pnpm add -D react-email   # CLI для превью
 *
 * Превью локально:
 *   pnpm exec email dev --dir ./emails
 *   # → http://localhost:3000 (или 3001)
 *
 * Этот подход лучше, чем хранить HTML на стороне Unisender Go template/set,
 * когда вёрстку меняют чаще, чем релизятся изменения копирайта.
 * Преимущества:
 *   - Типобезопасные props.
 *   - Можно превьюить локально (react-email dev).
 *   - Можно unit-тестировать как обычный React-компонент.
 *   - Кросс-клиентский HTML без танцев с table-вёрсткой.
 */

// =============================================================================
// emails/welcome.tsx
// =============================================================================

import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components";

export interface WelcomeEmailProps {
  name: string;
  confirmUrl: string;
  brandName: string;
}

export default function WelcomeEmail({
  name = "Друг",
  confirmUrl = "https://example.com/confirm",
  brandName = "Your Brand",
}: WelcomeEmailProps) {
  return (
    <Html lang="ru">
      <Head />
      <Preview>Добро пожаловать в {brandName}, {name}!</Preview>
      <Body style={main}>
        <Container style={container}>
          <Section style={logo}>
            <Img
              src={`https://${brandName.toLowerCase().replace(/\s/g, "-")}.ru/logo.png`}
              width="120"
              height="36"
              alt={brandName}
            />
          </Section>

          <Heading style={h1}>Привет, {name}!</Heading>

          <Text style={text}>
            Спасибо за регистрацию в <b>{brandName}</b>. Чтобы начать пользоваться сервисом,
            подтверди свой email — нажми на кнопку ниже.
          </Text>

          <Section style={buttonContainer}>
            <Button style={button} href={confirmUrl}>
              Подтвердить email
            </Button>
          </Section>

          <Text style={text}>
            Если кнопка не работает, скопируй и открой эту ссылку:
            <br />
            <Link href={confirmUrl} style={link}>
              {confirmUrl}
            </Link>
          </Text>

          <Hr style={hr} />

          <Text style={footer}>
            Если вы не регистрировались в {brandName} — просто проигнорируйте это письмо.
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

// Стили — обычный CSS-in-JS, React Email компилирует в inline styles
const main: React.CSSProperties = {
  backgroundColor: "#f6f9fc",
  fontFamily: '-apple-system, "Segoe UI", Roboto, sans-serif',
};
const container: React.CSSProperties = {
  backgroundColor: "#ffffff",
  margin: "40px auto",
  padding: "20px",
  maxWidth: "600px",
  borderRadius: "8px",
};
const logo: React.CSSProperties = { padding: "20px 0" };
const h1: React.CSSProperties = { color: "#1a1a1a", fontSize: "24px", margin: "30px 0 20px" };
const text: React.CSSProperties = { color: "#525f7f", fontSize: "16px", lineHeight: "1.5", margin: "0 0 20px" };
const buttonContainer: React.CSSProperties = { textAlign: "center", margin: "32px 0" };
const button: React.CSSProperties = {
  backgroundColor: "#0070f3",
  color: "#fff",
  fontSize: "16px",
  padding: "12px 24px",
  borderRadius: "6px",
  textDecoration: "none",
  fontWeight: "bold",
};
const link: React.CSSProperties = { color: "#0070f3", wordBreak: "break-all" };
const hr: React.CSSProperties = { borderColor: "#e6ebf1", margin: "40px 0 20px" };
const footer: React.CSSProperties = { color: "#8898aa", fontSize: "12px" };

// =============================================================================
// src/server/email/send-welcome.ts
// =============================================================================

/*
import "server-only";
import { render } from "@react-email/render";
import WelcomeEmail from "@/../emails/welcome";
import { unisenderGo } from "@/server/unisender-go/client";
import { env } from "@/env";

export async function sendWelcome(args: {
  userId: string;
  email: string;
  name: string;
  confirmUrl: string;
}) {
  // Рендерим HTML и plaintext-варианты ОДИН раз на нашей стороне
  const props = {
    name: args.name,
    confirmUrl: args.confirmUrl,
    brandName: env.UNISENDER_GO_FROM_NAME,
  };
  const html = await render(<WelcomeEmail {...props} />);
  const plaintext = await render(<WelcomeEmail {...props} />, { plainText: true });

  return unisenderGo.send({
    recipients: [{
      email: args.email,
      // Никаких подстановок не нужно — HTML уже отрендерен
      metadata: { user_id: args.userId, type: "welcome" },
    }],
    subject: `Добро пожаловать, ${args.name}!`,
    from_email: env.UNISENDER_GO_FROM_EMAIL,
    from_name: env.UNISENDER_GO_FROM_NAME,
    body: { html, plaintext },
    // template_engine "simple" для случая если subject содержит подстановки
    template_engine: "simple",
    tags: ["transactional", "welcome"],
    global_metadata: { campaign_id: "transactional:welcome" },
    idempotence_key: `welcome:${args.userId}`,
  });
}
*/

// =============================================================================
// Сравнение: React Email vs Unisender Go templates
// =============================================================================

/*
Когда выбирать React Email + render на нашей стороне:
- Письма меняются часто, релизы быстрые.
- Нужны типобезопасные props (TypeScript).
- Нужно превью локально без аккаунта Unisender Go.
- Нужны unit-тесты вёрстки.
- Не очень большие письма (< 50 КБ HTML).

Когда выбирать Unisender Go template_id:
- Письма редактирует маркетолог через визуальный редактор.
- Тяжёлые рассылки (миллионы) — экономишь трафик.
- A/B-тесты на уровне ESP (есть в UI Unisender Go).
- Шаблон не зависит от кода приложения.

Гибрид: можно держать шаблон и там, и там. В коде — fallback (отрендерить
React Email если по какой-то причине templateId отсутствует).
*/
