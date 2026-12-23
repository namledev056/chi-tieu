// Copies the OCR engine (Tesseract) and its Vietnamese data into public/ocr so the app serves
// them itself: receipt photos are read in the browser, nothing is fetched from a CDN, and the
// service worker can cache them for offline use. Runs before `dev` and `build`.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const out = join(process.cwd(), "public", "ocr");
mkdirSync(out, { recursive: true });

const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`));

copyFileSync(join(pkgDir("tesseract.js"), "dist", "worker.min.js"), join(out, "worker.min.js"));

// LSTM-only builds: the browser picks the SIMD variant it supports.
const core = pkgDir("tesseract.js-core");
for (const f of readdirSync(core).filter((f) => /^tesseract-core(-simd|-relaxedsimd)?-lstm\.wasm\.js$/.test(f))) {
  copyFileSync(join(core, f), join(out, f));
}

// Vietnamese, "best_int" model: accurate and small (~1.4 MB).
copyFileSync(join(pkgDir("@tesseract.js-data/vie"), "4.0.0_best_int", "vie.traineddata.gz"), join(out, "vie.traineddata.gz"));
console.log("OCR assets copied to public/ocr");
