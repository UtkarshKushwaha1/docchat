import { config } from "../config.ts";

/**
 * Embeddings run locally (bge-small-en-v1.5, 384 dims) inside the API process.
 * Document text never leaves our server for indexing; only the passages retrieved
 * for a question are sent to the LLM.
 */
const MODEL = "Xenova/bge-small-en-v1.5";
export const EMBEDDING_DIMS = 384;
const QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";

type Extractor = (texts: string[], opts: { pooling: "cls"; normalize: boolean }) => Promise<{ tolist(): number[][] }>;
let extractorPromise: Promise<Extractor> | null = null;

async function getExtractor(): Promise<Extractor> {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const { pipeline, env } = await import("@huggingface/transformers");
      env.cacheDir = config.modelCacheDir;
      const pipe = await pipeline("feature-extraction", MODEL, { dtype: "fp32" });
      return pipe as unknown as Extractor;
    })();
    extractorPromise.catch(() => (extractorPromise = null));
  }
  return extractorPromise;
}

export async function warmUpEmbeddings() {
  const t = Date.now();
  await embedQuery("warm up");
  console.log(`[embed] model ready in ${Date.now() - t}ms`);
}

const BATCH = 16;

export async function embedPassages(texts: string[], onProgress?: (done: number, total: number) => void | Promise<void>): Promise<number[][]> {
  const extractor = await getExtractor();
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const res = await extractor(texts.slice(i, i + BATCH), { pooling: "cls", normalize: true });
    out.push(...res.tolist());
    await onProgress?.(out.length, texts.length);
  }
  return out;
}

export async function embedQuery(text: string): Promise<number[]> {
  const extractor = await getExtractor();
  const res = await extractor([QUERY_PREFIX + text], { pooling: "cls", normalize: true });
  return res.tolist()[0];
}
