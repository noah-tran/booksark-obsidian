// Runs with "npm version": writes the new version to manifest.json and versions.json.
import { readFileSync, writeFileSync } from "node:fs";

const version = process.env.npm_package_version;
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const write = (file, data) => writeFileSync(file, `${JSON.stringify(data, null, "\t")}\n`);

const manifest = { ...read("manifest.json"), version };
write("manifest.json", manifest);
write("versions.json", { ...read("versions.json"), [version]: manifest.minAppVersion });
