// Drawing Lab — the model library: every generator, with tags, plus helpers to sample parameters.
//
// A model entry: { id, name, tags, grounded, params, build(rng, params) -> { root, rig?, streets? } }.
// Each param is { key, label, min, max, step, def?, bias? } or { key, label, type: 'select', options }.
// A seed picks the parameter values (so every seed is a new variation) and drives the build itself.

import { rng } from '../util.js';
import { PRIMITIVES } from './primitives.js';
import { PROPS } from './props.js';
import { CURVES } from './curves.js';
import { CITY } from './city.js';
import { ANIMALS } from './animal.js';
import { HUMANS } from './human.js';

export const MODELS = [...HUMANS, ...ANIMALS, ...PRIMITIVES, ...PROPS, ...CURVES, ...CITY];

export const TAG_ORDER = ['human', 'animal', 'furry', 'full body', 'head', 'hand', 'paw', 'posable',
  'primitive', 'box', 'cylinder', 'collection', 'curve', 'prop', 'furniture', 'vessel', 'vehicle', 'architecture', 'city', 'imported'];

export function allTags(models) {
  const set = new Set();
  for (const m of models) for (const t of m.tags) set.add(t);
  return [...set].sort((a, b) => {
    const ia = TAG_ORDER.indexOf(a), ib = TAG_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
}

const roundTo = (v, step) => {
  if (!step) return v;
  const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return Number((Math.round(v / step) * step).toFixed(d));
};

export function sampleParams(model, seed) {
  const r = rng(seed * 7919 + 17);
  const out = {};
  for (const p of model.params || []) {
    if (p.type === 'select') out[p.key] = r.pick(p.options);
    else if (p.bias !== undefined && !r.chance(p.bias)) out[p.key] = p.def ?? p.min;
    else out[p.key] = roundTo(r.bell(p.min, p.max), p.step);
  }
  return out;
}

export function defaultParams(model) {
  const out = {};
  for (const p of model.params || []) out[p.key] = p.type === 'select' ? p.options[0] : (p.def ?? roundTo((p.min + p.max) / 2, p.step));
  return out;
}

// Build a model: returns { root, rig, streets } (root is a fresh object tree).
export async function buildModel(model, seed, params) {
  if (model.load) return model.load(seed, params);
  return model.build(rng(seed), params);
}
