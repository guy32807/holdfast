import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";

export interface Tx {
  // biome-ignore lint/suspicious/noExplicitAny: rows are typed where the SQL is written
  query<Row = any>(sql: string, params?: unknown[]): Promise<Row[]>;
}

/** The two places a transaction can run: a real PostgreSQL server, or PostgreSQL inside this process. */
export interface Database {
  transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
  script(sql: string): Promise<void>;
  close(): Promise<void>;
  readonly kind: "server" | "in-process";
}

export async function serverDatabase(url: string): Promise<Database> {
  const pg = await import("pg");
  // Dates stay text ("2027-03-14"). An event's date has no time zone, and a Date object would give it one.
  pg.default.types.setTypeParser(1082, (value) => value);
  const pool: Pool = new pg.default.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000 });
  pool.on("error", () => {}); // an idle connection dropped by the server; the pool opens a new one
  return {
    kind: "server",
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const result = await work({ query: async (sql, params) => (await client.query(sql, params)).rows });
        await client.query("commit");
        return result;
      } catch (error) {
        await client.query("rollback").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
    async script(sql) {
      await pool.query(sql);
    },
    close: () => pool.end(),
  };
}

export async function inProcessDatabase(): Promise<Database> {
  const { PGlite, types } = await import("@electric-sql/pglite");
  const { btree_gist } = await import("@electric-sql/pglite/contrib/btree_gist");
  const lite: PGlite = await PGlite.create({
    extensions: { btree_gist },
    parsers: { [types.DATE]: (value: string) => value },
  });
  return {
    kind: "in-process",
    transaction: (work) =>
      lite.transaction((tx) =>
        // biome-ignore lint/suspicious/noExplicitAny: the caller names the row type
        work({ query: async (sql, params) => (await tx.query<any>(sql, params)).rows }),
      ) as ReturnType<typeof work>,
    async script(sql) {
      await lite.exec(sql);
    },
    close: () => lite.close(),
  };
}

const MIGRATIONS = path.join(process.cwd(), "db", "migrations");

/** Applies each file once, in order, in one transaction with its own record. Never edit an applied file. */
export async function migrate(db: Database): Promise<string[]> {
  await db.script("create table if not exists migrations (name text primary key, at timestamptz not null default now())");
  const files = (await readdir(MIGRATIONS)).filter((name) => name.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const name of files) {
    const sql = await readFile(path.join(MIGRATIONS, name), "utf8");
    // The lock makes two deployments at once wait for each other.
    // Several statements sent as one script are one transaction in PostgreSQL.
    await db
      .script(`
      select pg_advisory_xact_lock(7203);
      do $guard$ begin
        if exists (select from migrations where name = '${name}') then raise exception 'already applied'; end if;
      end $guard$;
      ${sql}
      insert into migrations (name) values ('${name}');`)
      .then(
        () => applied.push(name),
        (error: Error) => {
          if (!error.message.includes("already applied")) throw new Error(`${name}: ${error.message}`);
        },
      );
  }
  return applied;
}

// One database per process, also when the dev server reloads this file.
const shared = globalThis as unknown as { holdfastDb?: Promise<Database> };

export function database(): Promise<Database> {
  shared.holdfastDb ??= open().catch((error) => {
    shared.holdfastDb = undefined; // try again on the next request
    throw error;
  });
  return shared.holdfastDb;
}

async function open(): Promise<Database> {
  const url = process.env.DATABASE_URL;
  if (url) return serverDatabase(url); // migrated by the release step, not by a request
  const db = await inProcessDatabase();
  await migrate(db);
  return db;
}

/**
 * For everything a person or an agent does. The database itself hides other workspaces.
 * `snapshot` lets a long job see one moment in time, whatever others save meanwhile.
 */
export async function inWorkspace<T>(workspace: string, work: (tx: Tx) => Promise<T>, options: { snapshot?: boolean } = {}): Promise<T> {
  return (await database()).transaction(async (tx) => {
    if (options.snapshot) await tx.query("set transaction isolation level repeatable read");
    await tx.query("select set_config('app.workspace', $1, true), set_config('role', 'holdfast_app', true)", [workspace]);
    return work(tx);
  });
}

/** Only for jobs that serve every workspace. */
export async function asSystem<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  return (await database()).transaction(work);
}

export async function one<Row>(rows: Promise<Row[]>): Promise<Row | undefined> {
  return (await rows)[0];
}

export function isRoomTaken(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "23P01";
}
