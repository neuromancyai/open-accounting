import type { RecognitionData } from "@open-accounting/ontology";
import { compareRecognition, type RecognitionResult } from "./comparison.js";
import { createRecognitionPass, recognitionTimeoutMs, type DocumentFile } from "./pass.js";

export * from "./comparison.js";
export { createRecognitionPass, RecognitionTransientError, type DocumentFile } from "./pass.js";
export type Recognizer = ReturnType<typeof createRecognizer>;

export type DocumentRecognition =
  | RecognitionResult
  | { type: "isdoc"; data: RecognitionData }
  | { type: "unsupported" | "unconfigured" };

/** Each AI pass classifies the original independently. Only two complete reads can agree. */
export function createRecognizer(env = process.env, request: typeof fetch = fetch) {
  const read = createRecognitionPass(env, request);
  return async (file: DocumentFile): Promise<DocumentRecognition> => {
    const signal = AbortSignal.timeout(recognitionTimeoutMs);
    const first = await read(file, signal);
    if (first.status !== "recognized") return { type: first.status };
    if (first.method === "isdoc") return { type: "isdoc", data: first.data };

    const second = await read(file, signal);
    if (second.status !== "recognized") return { type: second.status };
    return compareRecognition(first.data, second.data);
  };
}
