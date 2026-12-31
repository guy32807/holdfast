import { randomBytes } from "node:crypto";
import { afterAll, beforeAll } from "vitest";
import { openWorkspace } from "../src/modules/identity/workspace.ts";
import { type Database, inProcessDatabase, migrate, serverDatabase } from "../src/platform/db.ts";

export const onServer = Boolean(process.env.TEST_DATABASE_URL);

/** A fresh database for one test file: inside the process by default, on a real server if TEST_DATABASE_URL is set. */
export function freshDatabase(): { workspace: () => string } {
  let workspace = "";
  let db: Database;
  let drop = async () => {};
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (url) {
      const name = `test_${randomBytes(6).toString("hex")}`;
      const admin = await serverDatabase(url);
      await admin.script(`create database ${name}`);
      const own = new URL(url);
      own.pathname = `/${name}`;
      db = await serverDatabase(own.toString());
      drop = async () => {
        await admin.script(`drop database ${name}`);
        await admin.close();
      };
    } else db = await inProcessDatabase();
    await migrate(db);
    (globalThis as { holdfastDb?: unknown }).holdfastDb = Promise.resolve(db);
    workspace = await openWorkspace();
  });
  afterAll(async () => {
    await db.close();
    await drop();
  });
  return { workspace: () => workspace };
}
