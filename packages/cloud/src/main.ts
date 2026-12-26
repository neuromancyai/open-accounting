import { connect } from "./db.js";
import { createApp } from "./index.js";
import { mailTransport } from "./mail.js";

const port = Number(process.env.PORT ?? 4310);
const origin = process.env.APP_ORIGIN ?? "http://localhost:" + port;
if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL for MariaDB. See README.");
const db = await connect(process.env.DATABASE_URL);
const app = createApp({ db, origin, send: mailTransport(new URL(origin)) });
let close: () => unknown;
app.listen({ port, hostname: "127.0.0.1" }, (server) => {
  close = () => server.stop();
  console.log("Open Accounting", origin);
});
async function stop() {
  await close();
  await db.close();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
