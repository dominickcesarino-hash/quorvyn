// Builds the downloadable app: download/Quorvyn.html = app/quorvyn.html with Quorvyn's brain (lib/prompt.js) baked in.
// Run after changing either file:  node scripts/build-file.mjs
import fs from "node:fs";
const root = new URL("..", import.meta.url).pathname;
const app = fs.readFileSync(root + "app/quorvyn.html", "utf8");
const lib = fs.readFileSync(root + "lib/prompt.js", "utf8").replace(/^export /gm, "");
const names = [...lib.matchAll(/^(?:async )?(?:function|const) ([A-Za-z_]\w*)/gm)].map(m => m[1]).filter(n => !["MAX_TOKENS", "MAX_MESSAGES", "MAX_CHARS", "SYSTEM"].includes(n));
const inline = `\n// Quorvyn's brain (built from lib/prompt.js, shared with the server)\nconst QPrompt = (() => {\n${lib}\nreturn { ${names.join(", ")} };\n})();\n`;
if (!app.includes("/*@@QPROMPT@@*/")) throw new Error("marker missing");
const out = app.replace("/*@@QPROMPT@@*/", () => inline.replace(/<\/script/gi, "<\\/script"));
fs.writeFileSync(root + "download/Quorvyn.html", out);
console.log("Built download/Quorvyn.html", (out.length / 1024).toFixed(0) + " KB, exports:", names.join(", "));
