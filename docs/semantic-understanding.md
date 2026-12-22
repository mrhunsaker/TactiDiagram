# Semantic diagram understanding

## Architecture

Semantic understanding is an optional, single-model inference stage using
Florence-2 Base FT through the project's pinned Transformers.js runtime.
The model runs in the browser. The uploaded image is not sent to a hosted
inference API. The first run may download model weights from Hugging Face;
the download is cached by the browser/runtime where supported.

The model's dense-region-captioning task returns descriptions and approximate
bounding boxes. TactiDiagram normalizes these into the versioned
`analysis.diagram` representation in `src/js/diagram-schema.js`.

This stage does **not** generate SVG. Existing OpenCV, OCR, SlimSAM and tactile
layout/rendering remain responsible for geometry, exact text, segmentation,
physical dimensions, braille and SVG construction.

## Trust and review boundaries

- Model-generated names and descriptions are unverified suggestions.
- Existing OCR remains the source for exact printed text.
- Semantic detections do not automatically become braille labels.
- No relationship is inferred unless the model supplies it; dense-region
  captioning currently does not provide a reliable relationship graph.
- Bounding boxes are normalized to the source image and are not segmentation
  masks or precise contours.
- The transcriber must review the output before using it to change labels,
  associations or tactile geometry.

## Model execution and limitations

The initial implementation uses `onnx-community/Florence-2-base-ft` with
`<DENSE_REGION_CAPTION>`. It is opt-in because model weights are comparatively
large and require an initial download. Inference runs locally after loading.
The implementation resets its cached loader after a failed initialization so
users can retry.

The Florence-2 ONNX export and Transformers.js API must be verified against the
actual browser/vendor build and target browsers before enabling this feature by
default. The feature must fail non-destructively: if semantic inference fails,
the standard OCR/segmentation pipeline still produces its normal result.

## Why one model step

A single vision-language model stage is used for semantic region descriptions.
A second generative model is not used to write SVG. Deterministic code converts
validated analysis data into SVG, avoiding malformed markup and uncontrolled
tactile geometry. A future independent reviewer model should be considered only
if evaluation demonstrates a measurable benefit.
