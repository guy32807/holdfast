/** The process runs. It says nothing about the database, so a slow database doesn't restart every copy of the app. */
export const GET = () => Response.json({ ok: true });
