import type { NextConfig } from "next";

const config: NextConfig = {
  output: process.env.VERCEL ? undefined : "standalone",
  poweredByHeader: false,
  turbopack: { root: import.meta.dirname },
  outputFileTracingRoot: import.meta.dirname,
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // Read from disk while running, so the build has to be told to bring them along.
  outputFileTracingIncludes: { "/*": ["./db/migrations/*.sql", "./node_modules/@electric-sql/pglite/dist/**/*.{wasm,data,js,gz}"] },
  headers: async () => [
    {
      source: "/(.*)",
      headers: [
        { key: "x-content-type-options", value: "nosniff" },
        { key: "referrer-policy", value: "same-origin" },
        { key: "permissions-policy", value: "camera=(), microphone=(), geolocation=()" },
        { key: "strict-transport-security", value: "max-age=31536000" },
      ],
    },
  ],
};
export default config;
