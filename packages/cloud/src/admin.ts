import { connect, Membership, Recovery, User, check, lock, upgradeProfiles } from "./db.js";

const testing = ["init-test", "upgrade-test"].includes(process.argv[2]);
const dsn = testing ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL;
if (!dsn || (testing && (!new URL(dsn).pathname.endsWith("_test") || dsn === process.env.DATABASE_URL))) {
  throw new Error("Provide DATABASE_URL and a separate TEST_DATABASE_URL ending in _test");
}
const orm = await connect(dsn);
try {
  const [operation, id] = process.argv.slice(2);
  if (operation === "upgrade" || operation === "upgrade-test") {
    await upgradeProfiles(orm);
    console.log("Account profiles, contacts, document files and evidence history are ready.");
  } else if (operation === "init" || operation === "init-test") {
    // Bootstrap an empty database only. Never drop or synchronize a populated schema.
    await orm.schema.create();
    console.log("Created the initial MariaDB schema.");
  } else if (operation === "pending") {
    const em = orm.em.fork();
    for (const r of await em.find(Recovery, { approved: false, expires: { $gt: Date.now() } })) {
      const account = await em.findOneOrFail(User, { id: r.user });
      if (await em.count(Membership, { user: r.user, role: "owner" }))
        console.log(r.id, account.email, new Date(r.readyAt));
    }
  } else if (operation === "approve" && /^[a-f0-9]{64}$/.test(id)) {
    await orm.em.fork().transactional(async (tx) => {
      const r = await tx.findOne(Recovery, { id, expires: { $gt: Date.now() } }, lock);
      check(r, 404, "Invalid or expired request");
      r.approved = true;
      console.log("Approved request", id, "after independent owner verification. The waiting period still applies.");
    });
  } else throw new Error("Use init, init-test, pending, or approve <request-id>");
} finally {
  await orm.close();
}
