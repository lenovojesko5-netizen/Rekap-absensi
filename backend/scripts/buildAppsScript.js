const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const frontend = path.join(root, "frontend");
const output = path.join(root, "google-apps-script");

function replaceExactlyOnce(source, search, replacement, description) {
  const firstIndex = source.indexOf(search);
  if (firstIndex < 0 || source.indexOf(search, firstIndex + search.length) >= 0) {
    throw new Error(`Tidak bisa menyiapkan Apps Script: ${description} tidak unik.`);
  }
  return source.replace(search, replacement);
}

let indexHtml = fs.readFileSync(path.join(frontend, "index.html"), "utf8");
indexHtml = replaceExactlyOnce(
  indexHtml,
  '<link rel="stylesheet" href="style.css" />',
  "<?!= include('Styles'); ?>",
  "referensi style.css",
);
indexHtml = replaceExactlyOnce(
  indexHtml,
  '    <script src="script.js" defer></script>',
  "",
  "referensi script.js",
);
indexHtml = replaceExactlyOnce(
  indexHtml,
  "<body>",
  '<body data-app-mode="google-apps-script">',
  "tag body",
);
indexHtml = replaceExactlyOnce(
  indexHtml,
  "  </body>",
  "    <?!= include('Script'); ?>\n  </body>",
  "penutup body",
);

const style = fs.readFileSync(path.join(frontend, "style.css"), "utf8");
const script = fs.readFileSync(path.join(frontend, "script.js"), "utf8");
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, "Index.html"), indexHtml, "utf8");
fs.writeFileSync(path.join(output, "Styles.html"), `<style>\n${style}\n</style>\n`, "utf8");
fs.writeFileSync(path.join(output, "Script.html"), `<script>\n${script}\n</script>\n`, "utf8");
console.log("Apps Script files generated in google-apps-script/.");
