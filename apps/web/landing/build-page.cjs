const fs = require("node:fs/promises");
const { createHash } = require("node:crypto");
const { transform } = require("esbuild");

async function buildPage() {
  const source = await fs.readFile("landing/payeven.html", "utf8");
  await fs.mkdir("public/landing-assets", { recursive: true });
  const writes = [];
  function asset(ext, bytes) {
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
    const url = "/landing-assets/" + hash + "." + ext;
    writes.push(fs.writeFile("public" + url, bytes));
    return url;
  }

  const css = source.match(/<style>([\s\S]*?)<\/style>/)[1].replace(
    /data:font\/woff2;base64,([A-Za-z0-9+/=]+)/g,
    (_, data) => asset("woff2", Buffer.from(data, "base64"))
  );
  // Keep both scripts together: the scene shares the page's scroll and motion state.
  const scripts = Array.from(source.matchAll(/<script>([\s\S]*?)<\/script>/g), match => match[1]);
  const [style, script] = await Promise.all([
    transform(css, { loader: "css", minify: true }),
    transform(scripts.join("\n;\n"), { format: "iife", target: "es2020", minify: true }),
  ]);
  const styleUrl = asset("css", style.code);
  const scriptUrl = asset("js", script.code);
  const html = source
    .replace(/<style>[\s\S]*?<\/style>/, '<link rel="stylesheet" href="' + styleUrl + '">')
    .replace(/<script>[\s\S]*?<\/script>/g, "")
    .replace("</body>", '<script defer src="' + scriptUrl + '"></script>\n</body>');
  await Promise.all(writes);
  await fs.writeFile("public/payeven.html", html);
}

buildPage().catch(error => { console.error(error); process.exitCode = 1; });
