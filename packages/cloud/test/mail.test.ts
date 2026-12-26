import test from "node:test";
import assert from "node:assert/strict";
import { mailTransport } from "../src/mail.js";

test("localhost development prints the full email in one terminal message", async (t) => {
  // Node's test runner isolates this file in a separate process. Never send live mail.
  delete process.env.SMTP_URL;
  delete process.env.MAIL_FROM;
  const info = t.mock.method(console, "info", () => {});
  for (const env of [undefined, "development"]) {
    if (env) process.env.NODE_ENV = env;
    else delete process.env.NODE_ENV;
    const send = mailTransport(new URL("http://localhost:4310"));
    await send("test@example.test", "Registrace", "Ověřovací kód 12345678");
    assert.deepEqual(info.mock.calls.at(-1)?.arguments, [
      "\n[Dev mail] To: test@example.test\nSubject: Registrace\n\nOvěřovací kód 12345678\n",
    ]);
  }
});

test("production, remote origins and partial SMTP configuration cannot log mail", () => {
  const local = new URL("http://localhost:4310");
  delete process.env.SMTP_URL;
  delete process.env.MAIL_FROM;
  process.env.NODE_ENV = "production";
  assert.throws(() => mailTransport(local), /SMTP_URL/);
  process.env.NODE_ENV = "development";
  assert.throws(() => mailTransport(new URL("https://app.example.test")), /SMTP_URL/);
  process.env.MAIL_FROM = "sender@example.test";
  assert.throws(() => mailTransport(local), /SMTP_URL/);
});
