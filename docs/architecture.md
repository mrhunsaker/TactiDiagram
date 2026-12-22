# Architecture and design theory

## The problem TactiDiagram is designed to solve

A printed diagram is designed for vision. It communicates through colour, shading, fine lines, spatial proximity, typography, and visual conventions that do not transfer directly to touch. A tactile graphic must be a deliberate reinterpretation rather than a literal tracing.

A useful tactile transcription has to answer several questions: What text is present? What does each label refer to? Which shapes carry meaning? How should visual information be encoded for touch? How can the result be checked?

TactiDiagram is organized around those questions. It attempts to create a reviewable first draft, not an autonomous final transcription.

## Browser-only architecture

The application is a static browser application. There is no application backend or image-upload service. Image decoding, OCR, optional semantic inference, leader analysis, segmentation, tactile layout, checking, SVG rendering, and 3D preview execute on the user's device. When enabled, Florence-2 weights may be downloaded from Hugging Face; the source image is processed locally and is not uploaded to a hosted inference API.

This architecture is intentional:

- **Privacy:** source diagrams are processed locally rather than uploaded to an application server.
- **Cost control:** inference does not require a paid hosted inference API.
- **Deployment simplicity:** the app can be served as static files from a local development server.
- **Hardware reach:** the current implementation favors WebAssembly inference on ordinary CPU hardware over a GPU-only requirement.

GitHub Pages hosts the MkDocs documentation only. It does not host the application. See [Documentation deployment](deployment.md).

## Conceptual processing architecture

```mermaid
flowchart TD
  A["Source image"] --> B["Decode, orient, resize, composite transparency"]
  B --> P{"Autotrace preprocessing enabled?"}
  P -->|No| C["OCR engines"]
  P -->|Yes| P1["Potrace vector reconstruction"]
  P1 --> P2["Rasterize reconstructed SVG"]
  P2 --> C
  C --> D["Word boxes and confidence"]
  C -.->|Indra selected: Paddle detection plus Indra recognition| D
  D --> E["Filter, group into lines and labels; review OCR corrections"]
  E --> V{"Semantic understanding enabled?"}
  B --> V
  V -->|Yes| F["Florence-2 dense-region captioning (local inference)"]
  V -->|No| G["No semantic model output"]
  F --> H["Validated, unverified region descriptions and boxes"]
  H -.-> I["Review-only context; tentative OCR box associations"]
  G --> J["Leader-line detection"]
  I -.-> J
  J --> K["Associate label with leader tip"]
  K --> L["Point prompts for named parts"]
  B --> M["Foreground and structure analysis"]
  L --> N{"Segmentation backend"}
  M --> N
  N -->|Default| S["SlimSAM masks (WASM)"]
  N -->|Opt-in| S2["SAM 2.1 Hiera Tiny masks (WebGPU)"]
  S --> O["Line hierarchy and tactile layout"]
  S2 --> O
  M --> O
  E --> O
  O --> Q["Guideline checks and transcriber review"]
  Q --> R{"Primary diagram renderer"}
  R -->|Default| R1["Segmented tactile SVG"]
  R -->|Direct Potrace option| R2["Original-source monochrome edge map + Potrace paths"]
  R2 --> R3["Transparent SVG + separate braille layers"]
  R1 --> R4["Key page, print PDF, 3D relief / STL"]
  R3 --> R5["Key page and print PDF"]
```

The diagram shows conceptual dependencies. OCR, line analysis, and foreground analysis share the prepared source image; segmentation uses label anchors and an image embedding; layout consumes the analysis records.

## Why labels drive the geometry

Generic edge detection answers “where does contrast change?” It does not answer “which boundaries describe a named scientific part?” A textbook diagram may contain text, stipple, gradients, arrows, borders, and decorative marks. A naive edge detector can turn all of these into raised clutter.

TactiDiagram uses labels as semantic anchors, with an optional semantic-review side channel:

- Florence-2 can describe visible regions and return approximate bounding boxes.
- These descriptions are unverified and are shown separately from OCR text.
- A geometric overlap with an OCR label may be displayed as a tentative association; it is not a confirmed label-to-part relationship.
- Semantic output does not generate new braille labels, override OCR, or directly control segmentation prompts.

The deterministic label/leader path remains:

- OCR proposes label text and a bounding box.
- Leader analysis attempts to find the line connecting the label to a part.
- The leader endpoint becomes a point prompt for segmentation.
- A label printed directly on a part can instead use nearby in-figure points.
- The segmentation mask helps identify which boundaries should receive stronger tactile emphasis.

This is a hybrid system: learned models handle text recognition and part segmentation; deterministic image processing handles geometric masks, leader-line chaining, contour extraction, and layout constraints.

## Runtime engines and downloaded assets

| Component | Role | Runtime |
|---|---|---|
| OpenCV.js | Image operations, morphology, Hough line detection, contours, masks, checks | WebAssembly / JavaScript |
| PaddleOCR detector + recognizer | Primary printed-text detection and recognition | ONNX Runtime Web, WASM |
| Indra OCR det + rec (opt-in) | Experimental alternative printed-text engine, Latin script | ONNX Runtime Web, WASM |
| Florence-2 Base FT (opt-in) | Dense-region captions and approximate bounding boxes for semantic review | Transformers.js + ONNX Runtime Web, local browser inference |
| Tesseract.js + English traineddata | Fallback OCR when PaddleOCR cannot load or run | WebAssembly |
| SlimSAM | Default point-prompted segmentation of labeled parts | Transformers.js + ONNX Runtime WASM |
| SAM 2.1 Hiera Tiny (opt-in) | Experimental alternative point-prompted segmentation | Transformers.js + ONNX Runtime WebGPU; requires a usable GPU adapter |
| ONNX Runtime Web | Executes OCR and segmentation ONNX models | WebAssembly |
| three.js | Interactive 3D relief preview | WebGL |
| Potrace WASM | Optional Autotrace raster preprocessing and post-analysis direct monochrome outline tracing | Locally vendored WebAssembly package |

See [Models and inference engines](models-and-engines.md) for model identities, files, roles, and caveats.

## Source layout

```
src/                browser application source
  index.html        application shell
  css/              application styles
  js/               OCR, leaders, segmentation, layout, rendering, UI
  samples/          sample diagrams and source attributions
  precomputed/      fallback tactile SVGs for selected samples
  fonts/            self-hosted fonts
scripts/            vendor setup, local server, evaluation and QA tooling
docs/               MkDocs documentation (published to GitHub Pages)
```

Generated vendor libraries and model weights are not committed as application source. The local server serves `src/` directly. Run `npm ci` followed by `npm run vendor` to populate generated browser libraries under `src/vendor/` and model assets under `src/models/`, then start the server with `npm run serve`. See [Getting started](getting-started.md).

## Module map

| Module | Responsibility |
|---|---|
| `src/js/ui.js` | App state, views, review rail, controls, exports, deep links |
| `src/js/pipeline.js` | Orchestrates OCR, optional semantic understanding, leader detection, foreground/line analysis, and segmentation |
| `src/js/diagram-understanding.js` | Lazy local Florence-2 runtime and dense-region caption inference |
| `src/js/diagram-schema.js` | Validates and normalizes versioned semantic diagram descriptions and review status |
| `src/js/paddle.js` | PaddleOCR detector and recognizer using ONNX Runtime Web |
| `src/js/ocr.js` | Word filtering, line grouping, multi-line label grouping |
| `src/js/leaders.js` | Thin-stroke masks, probabilistic Hough segments, leader assignment and chaining |
| `src/js/segment.js` | SlimSAM and SAM 2.1 image embeddings and point-prompted masks |
| `src/js/libs.js` | Lazy loaders for OpenCV, Tesseract, Transformers.js, and ONNX Runtime |
| `src/js/lineart.js` | Colour-region boundaries and thin structural strokes |
| `src/js/tactile.js` | Physical page layout, textures, braille placement, clearance |
| `src/js/braille.js` | UEB Grade 1 encoding and two-letter keys |
| `src/js/autotrace.js` | Potrace preprocessing, RGB Sobel/Otsu outline-map generation, and SVG normalization for direct tracing |
| `src/js/render.js` | Segmented tactile SVG, transparent direct-Potrace SVG, key page, and preview rendering |
| `src/js/check.js` | Automated geometric checks and edge-tracing baseline |
| `src/js/relief.js` | three.js relief preview and STL export |

## Design trade-offs

- **WASM default over mandatory GPU inference:** improves compatibility; optional SAM 2.1 offers an experimental WebGPU path for compatible hardware.
- **Specialist OCR and segmentation plus one optional semantic model:** keeps the baseline pipeline small while allowing region descriptions as review context; the trade-off is an additional model download and inference cost when enabled.
- **Label-guided segmentation over whole-image segmentation:** narrows the task to named parts, but errors in OCR or leader detection propagate downstream.
- **Physical units over pixel-only layout:** tactile spacing is a physical constraint.
- **Human review over automatic acceptance:** geometric checks cannot establish tactile readability.


## Editable SVG handoff

The rendering stage produces vector artwork with named groups and physical millimetre dimensions. After the automated checks and transcriber review, the SVG can be opened in Inkscape (the recommended FOSS editor) or any SVG-capable editor, including Illustrator or Affinity Designer, for manual path cleanup and production QC. The editor is optional; physical proofing and tactile review remain necessary. See [Review workflow](review-workflow.md).


## The two Potrace paths and the renderer branch

The application has two separate Potrace call sites:

- **Pre-analysis Autotrace** runs only when its checkbox is enabled. It vectorizes a raster and rasterizes the SVG back to pixels. The resulting raster becomes the input for OCR, leader detection, foreground/line analysis, and segmentation. It can therefore change every downstream analysis result.
- **Post-analysis direct output** runs only when the direct Potrace SVG option is enabled. The normal pipeline, including SAM segmentation and tactile layout, completes first. The direct trace then uses the original uploaded pixels to create monochrome outline paths. This path does not use the Autotrace-prepared image for final linework.

The two options can be enabled together: Autotrace supplies the analysis raster, while direct Potrace output still traces the original upload. This lets a user experiment with a cleaner analysis input without silently changing the source used for the final direct trace.

In direct-output rendering, renderPotraceBraille consumes the already-built layout for braille geometry. The same forceKeys option and key-page entries therefore apply to both renderers. Each braille label is emitted as a separate Inkscape layer; Potrace linework forms its own layer. The direct SVG omits the opaque page background and label knockouts used by the conventional segmented tactile SVG.

The mode selection changes the primary drawing, not the review obligation: OCR text, label-to-part associations, segmentation masks, and geometric checks remain important. The geometric checks are calculated against the analysis/layout data; they do not certify the traced SVG or its physical tactile readability.
