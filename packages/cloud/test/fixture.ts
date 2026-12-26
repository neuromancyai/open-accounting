import { connect } from "../src/db.js";

export function testDatabase() {
  const dsn = process.env.TEST_DATABASE_URL;
  if (!dsn || !new URL(dsn).pathname.endsWith("_test") || dsn === process.env.DATABASE_URL) {
    throw new Error("Provide a dedicated TEST_DATABASE_URL ending in _test");
  }
  return connect(dsn);
}
