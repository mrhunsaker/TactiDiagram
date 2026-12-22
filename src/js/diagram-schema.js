// Canonical, versioned representation for semantic diagram understanding.
// Model output is untrusted input: validate and normalize it before it reaches layout.
export const DIAGRAM_SCHEMA_VERSION = 1;

const finite = (n) => Number.isFinite(n);
const clamp01 = (n) => Math.max(0, Math.min(1, n));
const cleanText = (v, max = 240) => typeof v === 'string' ? v.trim().replace(/[\u0000-\u001f]/g, '').slice(0, max) : '';

export function validateDiagramDescription(value, { width, height } = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Semantic diagram result must be an object.');
  }
  const subject = cleanText(value.subject, 240);
  const diagramType = cleanText(value.diagramType, 120) || 'unspecified';
  const description = cleanText(value.description, 2000);
  const rawObjects = Array.isArray(value.objects) ? value.objects : [];
  const objects = rawObjects.slice(0, 100).map((item, index) => {
    if (!item || typeof item !== 'object') return null;
    const name = cleanText(item.name, 160);
    const id = cleanText(item.id, 80) || 'object-' + (index + 1);
    const confidence = finite(item.confidence) ? clamp01(item.confidence) : null;
    let box = null;
    if (item.box && typeof item.box === 'object') {
      const { x, y, width: w, height: h } = item.box;
      if ([x, y, w, h].every(finite) && w > 0 && h > 0) {
        const x0 = clamp01(x), y0 = clamp01(y);
        box = { x: x0, y: y0, width: Math.min(clamp01(w), 1 - x0), height: Math.min(clamp01(h), 1 - y0) };
      }
    }
    const label = cleanText(item.label, 160);
    const evidence = cleanText(item.evidence, 500);
    return name ? { id, name, label, box, confidence, evidence, reviewStatus: 'unverified' } : null;
  }).filter(Boolean);
  const relationships = (Array.isArray(value.relationships) ? value.relationships : [])
    .slice(0, 200).map((r) => ({
      source: cleanText(r?.source, 80),
      relation: cleanText(r?.relation, 100),
      target: cleanText(r?.target, 80),
      confidence: finite(r?.confidence) ? clamp01(r.confidence) : null,
    })).filter((r) => r.source && r.relation && r.target);
  const ids = new Set(objects.map((o) => o.id));
  const validRelationships = relationships.filter((r) => ids.has(r.source) && ids.has(r.target));
  return {
    schemaVersion: DIAGRAM_SCHEMA_VERSION,
    image: { width: finite(width) ? width : null, height: finite(height) ? height : null },
    diagramType, subject, description, objects, relationships: validRelationships,
    warnings: objects.length ? [] : ['The vision model did not return any structured objects.'],
    reviewRequired: true,
    generatedAt: new Date().toISOString(),
  };
}

export function validateDiagramModelPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError('Vision model returned an invalid payload.');
  }
  return payload;
}
