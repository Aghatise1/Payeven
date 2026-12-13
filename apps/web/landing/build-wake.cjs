// Landing HTML is static, so inject only the public API URL at build time.
require("esbuild").buildSync({
  entryPoints: ["landing/wake.js"],
  outfile: "public/wake.js",
  define: { "process.env.NEXT_PUBLIC_API_URL": JSON.stringify(process.env.NEXT_PUBLIC_API_URL || "") },
  minify: true,
  format: "iife",
});
