import type { RecognitionData } from "@open-accounting/ontology";
import { isdoc } from "./isdoc.js";
import { createOpenAIReader, RecognitionTransientError } from "./openai.js";

export { RecognitionTransientError };

// Keep the complete operation within Cloud's two-minute worker lease.
export const recognitionTimeoutMs = 90_000;

export type DocumentFile = { name: string; contents: Buffer };
export type PassResult =
  | { status: "recognized"; data: RecognitionData; method: "ai" | "isdoc" }
  | { status: "unsupported" | "unconfigured" };

export function createRecognitionPass(env = process.env, request: typeof fetch = fetch) {
  const read = createOpenAIReader(env, request);
  return async (file: DocumentFile, signal?: AbortSignal): Promise<PassResult> => {
    if (!file.contents.length || file.contents.length > 5 * 1024 * 1024) return { status: "unsupported" };
    try {
      if (/\.(isdoc|xml)$/i.test(file.name)) return isdoc(file.contents);
      return await read(file, signal ?? AbortSignal.timeout(recognitionTimeoutMs));
    } catch (error) {
      if (error instanceof RecognitionTransientError) throw error;
      // Do not leak document text, credentials, parsing diagnostics or the upstream response to the worker.
      throw new Error("recognition-failed");
    }
  };
}
