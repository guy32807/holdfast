// The standalone server leaves its static files to a CDN. There is none on a laptop or in the browser tests.
import { cp } from "node:fs/promises";

if (!process.env.VERCEL) await cp(".next/static", ".next/standalone/.next/static", { recursive: true });
