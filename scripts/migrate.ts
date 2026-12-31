import { migrate, serverDatabase } from "../src/platform/db.ts";

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (url) {
  const db = await serverDatabase(url);
  const applied = await migrate(db);
  console.log(applied.length ? `Applied ${applied.join(", ")}` : "The database is up to date");
  await db.close();
} else {
  console.log("No DATABASE_URL. The app will use a database inside its own process.");
}
