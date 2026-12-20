import { preview } from "vite";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
});
process.env.APP_URL = "http://127.0.0.1:4173";
try {
  await import("./check.mjs");
} finally {
  await server.close();
}
