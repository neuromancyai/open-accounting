import { createTransport } from "nodemailer";

export type SendMail = (to: string, subject: string, text: string) => Promise<void>;
export function mailTransport(origin: URL): SendMail {
  const { SMTP_URL, MAIL_FROM, NODE_ENV } = process.env;
  if (SMTP_URL && MAIL_FROM) {
    const dsn = new URL(SMTP_URL);
    if (!["smtp:", "smtps:"].includes(dsn.protocol)) throw new Error("Invalid SMTP_URL");
    const transport = createTransport({
      host: dsn.hostname,
      port: Number(dsn.port || (dsn.protocol === "smtps:" ? 465 : 587)),
      secure: dsn.protocol === "smtps:",
      requireTLS: true,
      disableFileAccess: true,
      disableUrlAccess: true,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 12000,
      auth: dsn.username
        ? { user: decodeURIComponent(dsn.username), pass: decodeURIComponent(dsn.password) }
        : undefined,
    });
    return async (to, subject, text) => {
      await transport.sendMail({ from: MAIL_FROM, to, subject, text });
    };
  }
  const development = !NODE_ENV || NODE_ENV === "development" || NODE_ENV === "test";
  if (development && origin.hostname === "localhost" && !SMTP_URL && !MAIL_FROM) {
    console.info("Development emails will appear in this terminal.");
    return async (to, subject, text) => {
      console.info(`\n[Dev mail] To: ${to}\nSubject: ${subject}\n\n${text}\n`);
    };
  }
  throw new Error("Configure both SMTP_URL and MAIL_FROM. Terminal mail is only available in localhost development.");
}
