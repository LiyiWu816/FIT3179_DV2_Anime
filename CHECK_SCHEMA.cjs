/* Validate against the schema shipped with the same Vega-Lite version as the site. */
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const Ajv = require("ajv");

const schemaPath = process.argv[2] || path.join(path.dirname(require.resolve("vega-lite")), "vega-lite-schema.json");
const schemaText = fs.readFileSync(schemaPath);
// This digest identifies the official 5.23.0 schema even when a file is supplied explicitly.
const hash = require("node:crypto").createHash("sha256").update(JSON.stringify(JSON.parse(schemaText))).digest("hex");
assert.equal(hash, "c41e69d4f9b4319243cd991296b8a9be4e0062f5518503d5412eea10e4318a07", "Schema differs from Vega-Lite 5.23.0");
const ajv = new Ajv({strict: false, allErrors: true});
ajv.addFormat("color-hex", /^#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i);
ajv.addFormat("uri", value => URL.canParse(value));
ajv.addFormat("uri-reference", value => URL.canParse(value, "https://example.test/"));
const validate = ajv.compile(JSON.parse(schemaText));
const folder = path.join(__dirname, "specs");
const files = fs.readdirSync(folder).filter(name => name.endsWith(".json")).sort();
assert.equal(files.length, 16);
for (const file of files) {
  const specification = JSON.parse(fs.readFileSync(path.join(folder, file), "utf8"));
  if (!validate(specification)) {
    console.error(file, ajv.errorsText(validate.errors));
    process.exitCode = 1;
  }
}
if (!process.exitCode) console.log("PASS · All 16 specifications match the Vega-Lite 5.23.0 schema");
