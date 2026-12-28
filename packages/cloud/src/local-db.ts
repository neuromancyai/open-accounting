import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

// Optional portable development server. Never install a service or initialize the data directory.
async function startLocalDatabase(binary: string, ini: string, url: string) {
  const dsn = new URL(url);
  if (dsn.protocol !== "mariadb:" || dsn.hostname !== "127.0.0.1" || !dsn.port) {
    throw new Error("Portable MariaDB requires an explicit loopback DATABASE_URL and port");
  }
  const listening = () => new Promise<boolean>((resolve) => {
    const client = createConnection({ port: Number(dsn.port), host: "127.0.0.1", timeout: 500 });
    client.once("connect", () => { client.destroy(); resolve(true); });
    client.once("timeout", () => { client.destroy(); resolve(false); });
    client.once("error", () => resolve(false));
  });
  if (await listening()) return;
  // The detached database process outlives Cloud and needs no model credentials.
  const { OPENAI_API_KEY, ...env } = process.env;
  const server = spawn(resolve(binary), [
    "--defaults-file=" + resolve(ini), "--bind-address=127.0.0.1", "--port=" + dsn.port,
  ], { detached: true, stdio: "ignore", windowsHide: true, env });
  await new Promise<void>((resolve, reject) => {
    server.once("spawn", resolve);
    server.once("error", reject);
  });
  server.unref();
  for (let attempt = 0; attempt < 60 && server.exitCode === null; attempt++) {
    await wait(250);
    if (await listening()) return;
  }
  throw new Error("Local MariaDB did not start. Check the MariaDB data directory error log.");
}

const { LOCAL_MARIADB_BIN, LOCAL_MARIADB_INI, DATABASE_URL, NODE_ENV } = process.env;
if (NODE_ENV !== "production" && LOCAL_MARIADB_BIN && LOCAL_MARIADB_INI && DATABASE_URL) {
  await startLocalDatabase(LOCAL_MARIADB_BIN, LOCAL_MARIADB_INI, DATABASE_URL);
}
