// Puts the web page together in web/dist. Wrangler runs this before every dev start and deploy.
import { build } from "esbuild";
import { cp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const web = (path: string) => fileURLToPath(new URL(`../web/${path}`, import.meta.url));

await rm(web("dist"), { recursive: true, force: true });
await cp(web("public"), web("dist"), { recursive: true });
await build({
  entryPoints: [web("src/app.ts"), web("src/style.css")],
  outdir: web("dist"),
  bundle: true,
  minify: true,
  target: ["es2022", "safari16.4"],
  external: ["/fonts/*"],
});
