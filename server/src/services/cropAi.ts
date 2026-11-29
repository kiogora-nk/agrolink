import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

/**
 * Crop disease detection. Port of the Flask crop_ai module.
 *
 * Text path (always available, offline, zero cost): the trained Multinomial
 * Naive Bayes model in data/crop_nb_model.json, scored exactly as before.
 *
 * Image path (optional): only when CROP_VISION_API_KEY is set, a Claude vision
 * request diagnoses the photo. Any failure returns null so the caller falls
 * back to the text model - the feature never breaks because of it.
 */
type NbModel = {
  classes: string[];
  log_prior: Record<string, number>;
  log_likelihood: Record<string, Record<string, number>>;
  default_ll: Record<string, number>;
  disease_names: Record<string, string>;
  treatments: Record<string, string>;
  crop_to_labels: Record<string, string[]>;
  stopwords?: string[];
};

export type Diagnosis = { disease: string; treatment: string; confidence: number; label: string | null };

const here = path.dirname(fileURLToPath(import.meta.url));
const MODEL_PATH = path.resolve(here, '../data/crop_nb_model.json');
let model: NbModel | null = null;
let stop: Set<string> = new Set();

function load(): NbModel | null {
  if (model) return model;
  try {
    model = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf8')) as NbModel;
    stop = new Set(model.stopwords || []);
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'Crop model could not be loaded');
    model = null;
  }
  return model;
}

export const CROP_TYPES = ['dragon_fruit', 'avocado', 'tomato', 'maize', 'general'] as const;

export function tokenize(text: string): string[] {
  load();
  return ((text || '').toLowerCase().match(/[a-z]+/g) || []).filter((t) => t.length >= 2 && !stop.has(t));
}

function candidates(m: NbModel, cropType?: string): string[] {
  const labels = [...(m.crop_to_labels[cropType || ''] || [])];
  for (const lbl of m.crop_to_labels.general || []) if (!labels.includes(lbl)) labels.push(lbl);
  return labels.length ? labels : m.classes;
}

function softmaxTop(scores: Record<string, number>): number {
  const vals = Object.values(scores);
  if (!vals.length) return 0;
  const mx = Math.max(...vals);
  const exps = vals.map((v) => Math.exp(v - mx));
  const total = exps.reduce((a, b) => a + b, 0) || 1;
  return Math.max(...exps) / total;
}

export function predict(symptoms: string, cropType?: string): Diagnosis {
  const m = load();
  if (!m || !m.classes?.length) {
    return {
      disease: 'Model unavailable',
      treatment: 'The detection model is not available on this server. Please contact us for help.',
      confidence: 0,
      label: null,
    };
  }
  const tokens = tokenize(symptoms);
  const n = tokens.length + 1; // length normalisation (matches training)
  const scores: Record<string, number> = {};
  for (const c of candidates(m, cropType)) {
    if (!(c in m.log_prior)) continue;
    let s = m.log_prior[c];
    const ll = m.log_likelihood[c];
    const def = m.default_ll[c];
    for (const tok of tokens) s += ll[tok] ?? def;
    scores[c] = s / n;
  }
  const keys = Object.keys(scores);
  if (!keys.length) {
    return {
      disease: 'Inconclusive',
      treatment: 'Not enough information to diagnose. Please add more detail about the symptoms.',
      confidence: 0,
      label: null,
    };
  }
  const best = keys.reduce((a, b) => (scores[b] > scores[a] ? b : a));
  return {
    disease: m.disease_names[best] || best.split('::').pop() || best,
    treatment: m.treatments[best] || '',
    confidence: Math.round(softmaxTop(scores) * 10000) / 10000,
    label: best,
  };
}

export const visionEnabled = () => Boolean(env.CROP_VISION_API_KEY);

const VisionReply = z.object({
  disease: z.string().min(1).max(200),
  treatment: z.string().max(5000),
  confidence: z.number().min(0).max(1),
});

let client: Anthropic | null = null;

export async function predictFromImage(data: Buffer, mimetype: string, cropType?: string): Promise<Diagnosis | null> {
  if (!visionEnabled()) return null;
  const mediaType = (['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(mimetype) ? mimetype : 'image/jpeg') as
    | 'image/jpeg'
    | 'image/png'
    | 'image/gif'
    | 'image/webp';
  try {
    client ??= new Anthropic({ apiKey: env.CROP_VISION_API_KEY, timeout: 60_000, maxRetries: 1 });
    const cropHint = cropType && cropType !== 'general' ? ` The crop is ${cropType.replace('_', ' ')}.` : '';
    const response = await client.beta.messages.create({
      model: env.CROP_VISION_MODEL,
      max_tokens: 4096,
      // A refused request is re-run on a fallback model inside the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: data.toString('base64') } },
            {
              type: 'text',
              text:
                'You are a plant pathologist. Identify the most likely disease in this crop photo.' +
                cropHint +
                ' Respond ONLY with compact JSON: {"disease": string, "treatment": string, "confidence": number between 0 and 1}.',
            },
          ],
        },
      ],
    });
    if (response.stop_reason === 'refusal') return null;
    const text = response.content
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('')
      .trim();
    const match = text.match(/\{[\s\S]*\}/);
    const parsed = VisionReply.safeParse(JSON.parse(match ? match[0] : text));
    if (!parsed.success) return null;
    return {
      disease: parsed.data.disease,
      treatment: parsed.data.treatment,
      confidence: Math.round(parsed.data.confidence * 10000) / 10000,
      label: 'vision',
    };
  } catch (err) {
    if (err instanceof Anthropic.APIError) {
      logger.warn({ status: err.status, msg: err.message }, 'Vision diagnosis failed; using text model');
    } else {
      logger.warn({ err: (err as Error).message }, 'Vision diagnosis failed; using text model');
    }
    return null;
  }
}
