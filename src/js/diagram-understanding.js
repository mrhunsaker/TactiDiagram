// Optional local vision-language analysis. No image is uploaded to a remote API.
// Florence-2 runs in the browser through the project's pinned Transformers.js runtime.
import { validateDiagramDescription, validateDiagramModelPayload } from './diagram-schema.js';

const MODEL_ID = 'onnx-community/Florence-2-base-ft';
let runtimePromise = null;

async function loadRuntime(onProgress) {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      const T = await import(new URL('../vendor/transformers/transformers.min.js', import.meta.url).href);
      // Unlike the segmentation loader, semantic analysis is opt-in and may
      // fetch the explicitly selected model from Hugging Face on first use.
      T.env.allowRemoteModels = true;
      T.env.allowLocalModels = true;
      T.env.backends.onnx.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
      const model = await T.Florence2ForConditionalGeneration.from_pretrained(MODEL_ID, {
        dtype: 'fp32',
        progress_callback: onProgress,
      });
      const processor = await T.AutoProcessor.from_pretrained(MODEL_ID, {
        progress_callback: onProgress,
      });
      return { model, processor };
    })().catch((error) => {
      runtimePromise = null;
      throw error;
    });
  }
  return runtimePromise;
}

function toCanvas(imageData) {
  const canvas = document.createElement('canvas');
  canvas.width = imageData.width;
  canvas.height = imageData.height;
  canvas.getContext('2d').putImageData(imageData, 0, 0);
  return canvas;
}

function normalizedBox(box, width, height) {
  if (!Array.isArray(box) || box.length < 4 || !box.every(Number.isFinite)) return null;
  const [x0, y0, x1, y1] = box;
  if (x1 <= x0 || y1 <= y0) return null;
  return {
    x: Math.max(0, Math.min(1, x0 / width)),
    y: Math.max(0, Math.min(1, y0 / height)),
    width: Math.max(0, Math.min(1, (x1 - x0) / width)),
    height: Math.max(0, Math.min(1, (y1 - y0) / height)),
  };
}

function denseRegionObjects(parsed, width, height) {
  const labels = Array.isArray(parsed?.labels) ? parsed.labels : [];
  const boxes = Array.isArray(parsed?.bboxes) ? parsed.bboxes : [];
  return labels.slice(0, 100).map((name, index) => ({
    id: 'region-' + (index + 1),
    name: String(name ?? '').trim(),
    label: '',
    box: normalizedBox(boxes[index], width, height),
    confidence: null,
    evidence: 'Florence-2 dense-region caption; requires human verification.',
  })).filter((item) => item.name);
}

export async function understandDiagram(imageData, { onProgress = () => {}, signal } = {}) {
  if (!imageData?.width || !imageData.width || !imageData?.height) {
    throw new TypeError('A decoded image is required for semantic analysis.');
  }
  if (signal?.aborted) throw new DOMException('Semantic analysis cancelled.', 'AbortError');
  onProgress({ status: 'loading', message: 'Loading local vision-language model…' });
  const { model, processor } = await loadRuntime((event) => onProgress({
    status: 'loading', message: 'Downloading semantic model…', detail: event,
  }));
  if (signal?.aborted) throw new DOMException('Semantic analysis cancelled.', 'AbortError');

  // One semantic model task returns region descriptions and their spatial boxes.
  // OCR remains authoritative for exact printed text; generated names are
  // explicitly unverified and are never silently promoted to tactile labels.
  const task = '<DENSE_REGION_CAPTION>';
  const canvas = toCanvas(imageData);
  const image = await createImageBitmap(canvas);
  onProgress({ status: 'inference', message: 'Identifying diagram regions and describing their contents…' });
  const prompts = processor.construct_prompts(task);
  let parsed;
  try {
    const inputs = await processor(image, prompts);
    const generated = await model.generate({ ...inputs, max_new_tokens: 768, num_beams: 3 });
    const decoded = processor.batch_decode(generated, { skip_special_tokens: false })[0];
    parsed = processor.post_process_generation(decoded, task, [imageData.width, imageData.height]);
  } finally {
    image.close?.();
  }
  const raw = validateDiagramModelPayload(parsed?.[task] ?? parsed);
  const objects = denseRegionObjects(raw, imageData.width, imageData.height);
  const description = typeof raw === 'string' ? raw : objects.map((object) => object.name).join('; ');
  const result = validateDiagramDescription({
    subject: '',
    diagramType: 'vision-model region analysis',
    description,
    objects,
    relationships: [],
  }, { width: imageData.width, height: imageData.height });
  onProgress({ status: 'complete', message: 'Semantic description ready for review.' });
  return result;
}

export function semanticModelInfo() {
  return { id: MODEL_ID, runtime: 'Transformers.js', execution: 'browser-local', task: 'dense-region-captioning' };
}
