import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = join(fileURLToPath(new URL(".", import.meta.url)));
const root = normalize(join(here, ".."));
const profileModules = process.env.DSH_PROFILE_DIR
  ? join(process.env.DSH_PROFILE_DIR, "node_modules")
  : join(process.env.USERPROFILE || process.env.HOME || "", ".dsh", "profiles", "desktop", "node_modules");

const routes = new Map([
  ["/", join(here, "ui-harness.html")],
  ["/turn-tail", join(here, "turn-tail-harness.html")],
  ["/client.js", join(root, "client.js")],
  ["/vendor/react.development.js", join(profileModules, "react", "umd", "react.development.js")],
  ["/vendor/react-dom.development.js", join(profileModules, "react-dom", "umd", "react-dom.development.js")],
]);

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

const port = Number(process.env.SKILL_AIRLOCK_HARNESS_PORT || 8776);
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const file = routes.get(url.pathname);
    if (!file) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("not found");
      return;
    }
    const content = await readFile(file);
    res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream", "cache-control": "no-store" });
    res.end(content);
  } catch (error) {
    res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    res.end(String(error?.message || error));
  }
});
server.listen(port, "127.0.0.1", () => {
  process.stdout.write(`Skill Airlock UI harness ready on http://127.0.0.1:${port}/\n`);
});
