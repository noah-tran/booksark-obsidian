import { readFileSync } from "node:fs";
import esbuild from "esbuild";

const production = process.argv[2] === "production";

const context = await esbuild.context({
  // The licenses ask to travel with the code, and main.js is all that Obsidian installs.
  banner: {
    js: `/*
BooksArk for Obsidian. Built from https://github.com/noah-tran/booksark-obsidian

${readFileSync("THIRD-PARTY-NOTICES.md", "utf8").replaceAll("*/", "* /")}*/`,
  },
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian"],
  format: "cjs",
  target: "es2021",
  logLevel: "info",
  legalComments: "none",
  sourcemap: production ? false : "inline",
  treeShaking: true,
  // Stays readable, so that anyone can compare it with the source.
  minify: false,
  outfile: "main.js",
});

if (production) {
  await context.rebuild();
  await context.dispose();
} else await context.watch();
