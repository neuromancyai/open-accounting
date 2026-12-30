import { runImport } from "./imports.js";
import { prepareRecognition, runRecognition } from "./recognition.js";
import { createRecognizer } from "@open-accounting/intelligence";
import { connect } from "./db.js";
import { createApp } from "./index.js";
import { mailTransport } from "./mail.js";

const port = Number(process.env.PORT ?? 4310);
const origin = process.env.APP_ORIGIN ?? "http://localhost:" + port;
if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL for MariaDB. See README.");
const db = await connect(process.env.DATABASE_URL);
const app = createApp({ db, origin, send: mailTransport(new URL(origin)) });
const recognize = createRecognizer();
await prepareRecognition(db.em.fork(), !!process.env.OPENAI_API_KEY?.trim());
const stopImports = startWorker(() => runImport(db));
const stopRecognition = startWorker(() => runRecognition(db, recognize));
let close: () => unknown;
app.listen({ port, hostname: "127.0.0.1" }, (server) => {
  close = () => server.stop();
  console.log("Open Accounting", origin);
});
async function stop() {
  await close();
  await Promise.all([stopImports(), stopRecognition()]);
  await db.close();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

function startWorker(run: () => Promise<boolean>) {
  let stopped = false;
  let current: Promise<boolean>;
  async function tick() {
    if (stopped) return;
    current = run();
    const more = await current.catch(() => false);
    if (!stopped) setTimeout(() => void tick(), more ? 30 : 1200).unref();
  }
  void tick();
  return async () => {
    stopped = true;
    await current.catch(() => false);
  };
}
