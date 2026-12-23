/**
 * Read the text in a photo, in the browser, with Tesseract (Vietnamese model).
 * The engine and language data are served by the app from /ocr (scripts/copy-ocr-assets.mjs),
 * so the image never leaves the device and nothing is fetched from a CDN.
 */

/** Phone photos are 12+ MP; ~2000px on the long side reads just as well and much faster. */
const MAX_SIDE = 2000;

async function downscale(file: File): Promise<HTMLCanvasElement | File> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas;
  } catch {
    return file; // let Tesseract try the original
  }
}

/** Text in the image. `onProgress` gets 0..1 while the model loads and reads. */
export async function readImageText(file: File, onProgress?: (p: number) => void): Promise<string> {
  const { createWorker, OEM } = await import("tesseract.js");
  const worker = await createWorker("vie", OEM.LSTM_ONLY, {
    workerPath: "/ocr/worker.min.js",
    corePath: "/ocr",
    langPath: "/ocr",
    workerBlobURL: false,
    logger: (m) => {
      // Loading the model is roughly the first fifth, reading the rest.
      if (m.status === "recognizing text") onProgress?.(0.2 + m.progress * 0.8);
      else if (m.status.startsWith("loading")) onProgress?.(m.progress * 0.2);
    },
  });
  try {
    const { data } = await worker.recognize(await downscale(file));
    return data.text;
  } finally {
    await worker.terminate();
  }
}
