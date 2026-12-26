import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// ─── Config ──────────────────────────────────────────────────────────────────
const DATA_DIR = path.join(process.cwd(), '.gev-finetune');
const JSONL_FILE = path.join(DATA_DIR, 'voice-training-data.jsonl');
const STATS_FILE = path.join(DATA_DIR, 'collection-stats.json');

// Ensure output directory exists on first import
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
} catch { /* already exists */ }

// ─── In-memory stats ─────────────────────────────────────────────────────────
let stats = loadStats();

function loadStats() {
  try {
    if (fs.existsSync(STATS_FILE)) {
      return JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
    }
  } catch {}
  return {
    totalSamples: 0,
    byAction: {},
    byDay: {},
    feedbackCount: 0,
    firstSampleAt: null,
    lastSampleAt: null,
  };
}

function persistStats() {
  try {
    fs.writeFileSync(STATS_FILE, JSON.stringify(stats, null, 2), 'utf8');
  } catch (err) {
    console.warn('[FinetunePipeline] Failed to persist stats:', err.message);
  }
}

// ─── Core logging function ───────────────────────────────────────────────────

/**
 * Log a single voice interaction for fine-tuning.
 *
 * @param {object} entry
 * @param {string} entry.prompt           - Raw user transcript / typed prompt
 * @param {string} entry.geminiRawText    - Raw text response from Gemini API
 * @param {object} entry.geminiParsed     - Parsed JSON from Gemini (before post-processing)
 * @param {object} entry.finalResult      - Post-processed result sent to the client
 * @param {string} entry.systemPromptHash - SHA-256 of the system instructions (tracks prompt versions)
 * @param {string} [entry.model]          - Which Gemini model served the response
 * @param {number} [entry.latencyMs]      - Round-trip time to Gemini API
 * @param {object} [entry.metadata]       - Any extra context (user agent, session id, etc.)
 */
export function logTrainingSample(entry) {
  const now = new Date();
  const id = `ft_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`;
  const dayKey = now.toISOString().slice(0, 10); // YYYY-MM-DD

  const record = {
    id,
    timestamp: now.toISOString(),

    // ── Input ──
    input: {
      prompt: entry.prompt || '',
      systemPromptHash: entry.systemPromptHash || null,
    },

    // ── Raw Gemini output ──
    gemini: {
      model: entry.model || 'unknown',
      rawText: entry.geminiRawText || '',
      parsed: entry.geminiParsed || null,
    },

    // ── Final post-processed output (what the client received) ──
    output: {
      action: entry.finalResult?.action || null,
      args: entry.finalResult?.args || {},
      speech: entry.finalResult?.speech || '',
    },

    // ── Metadata ──
    latencyMs: entry.latencyMs || null,
    metadata: entry.metadata || {},

    // ── Feedback (filled later via /api/finetune/feedback) ──
    feedback: null,
  };

  // Append to JSONL file (one JSON object per line)
  try {
    fs.appendFileSync(JSONL_FILE, JSON.stringify(record) + '\n', 'utf8');
  } catch (err) {
    console.error('[FinetunePipeline] Failed to write training sample:', err.message);
    return null;
  }

  // Update stats
  stats.totalSamples++;
  const actionKey = record.output.action || '__null__';
  stats.byAction[actionKey] = (stats.byAction[actionKey] || 0) + 1;
  stats.byDay[dayKey] = (stats.byDay[dayKey] || 0) + 1;
  if (!stats.firstSampleAt) stats.firstSampleAt = record.timestamp;
  stats.lastSampleAt = record.timestamp;
  persistStats();

  console.log(`[FinetunePipeline] Logged sample ${id} (action=${actionKey}, total=${stats.totalSamples})`);
  return id;
}

/**
 * Attach user feedback (correction / rating) to an existing sample.
 */
export function attachFeedback(sampleId, feedback) {
  if (!sampleId || !feedback) return false;
  if (!fs.existsSync(JSONL_FILE)) return false;

  try {
    const lines = fs.readFileSync(JSONL_FILE, 'utf8').split('\n').filter(Boolean);
    let found = false;

    const updated = lines.map((line) => {
      try {
        const rec = JSON.parse(line);
        if (rec.id === sampleId) {
          found = true;
          rec.feedback = {
            ...feedback,
            feedbackAt: new Date().toISOString(),
          };
          return JSON.stringify(rec);
        }
        return line;
      } catch {
        return line;
      }
    });

    if (found) {
      fs.writeFileSync(JSONL_FILE, updated.join('\n') + '\n', 'utf8');
      stats.feedbackCount++;
      persistStats();
    }
    return found;
  } catch (err) {
    console.error('[FinetunePipeline] Failed to attach feedback:', err.message);
    return false;
  }
}

/**
 * Hash the system prompt so we can track which prompt version generated each sample.
 */
export function hashSystemPrompt(promptText) {
  return createHash('sha256').update(promptText || '').digest('hex').slice(0, 16);
}

/**
 * Export all samples, optionally filtered.
 */
export function exportSamples({ format = 'jsonl', action = null, limit = null, withFeedbackOnly = false } = {}) {
  if (!fs.existsSync(JSONL_FILE)) return { samples: [], count: 0 };

  let lines = fs.readFileSync(JSONL_FILE, 'utf8').split('\n').filter(Boolean);
  let samples = lines.map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  }).filter(Boolean);

  if (action) {
    samples = samples.filter((s) => s.output?.action === action);
  }
  if (withFeedbackOnly) {
    samples = samples.filter((s) => s.feedback != null);
  }
  if (limit && limit > 0) {
    samples = samples.slice(-limit);
  }

  if (format === 'openai') {
    // Convert to OpenAI chat fine-tuning format
    return {
      count: samples.length,
      samples: samples.map((s) => ({
        messages: [
          { role: 'system', content: 'You are the ARGUS voice command copilot for AI-Driven Reconnaissance & Geocentric Unified Surveillance.' },
          { role: 'user', content: s.input.prompt },
          {
            role: 'assistant',
            content: JSON.stringify({
              action: s.feedback?.correctedAction ?? s.output.action,
              args: s.feedback?.correctedArgs ?? s.output.args,
              speech: s.feedback?.correctedSpeech ?? s.output.speech,
            }),
          },
        ],
      })),
    };
  }

  if (format === 'gemini') {
    // Convert to Gemini fine-tuning format (contents array)
    return {
      count: samples.length,
      samples: samples.map((s) => ({
        contents: [
          { parts: [{ text: s.input.prompt }] },
        ],
        expectedOutput: {
          parts: [{
            text: JSON.stringify({
              action: s.feedback?.correctedAction ?? s.output.action,
              args: s.feedback?.correctedArgs ?? s.output.args,
              speech: s.feedback?.correctedSpeech ?? s.output.speech,
            }),
          }],
        },
      })),
    };
  }

  // Default: raw JSONL records
  return { count: samples.length, samples };
}

/**
 * Get collection stats.
 */
export function getStats() {
  return { ...stats, dataFile: JSONL_FILE };
}


// ─── Vite plugin: Fine-tune data API endpoints ──────────────────────────────

/**
 * Vite middleware plugin that mounts fine-tuning data management endpoints:
 *
 *   GET  /api/finetune/stats                    - Collection stats
 *   GET  /api/finetune/export?format=jsonl|openai|gemini&action=...&limit=...
 *   POST /api/finetune/feedback                 - Attach feedback to a sample
 *   GET  /api/finetune/samples?limit=50         - Browse recent samples
 */
export function finetuneApiPlugin() {
  return {
    name: 'finetune-data-api',
    configureServer(server) {
      // ── Stats ──
      server.middlewares.use('/api/finetune/stats', (req, res) => {
        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'GET only' }));
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: true, ...getStats() }));
      });

      // ── Export ──
      server.middlewares.use('/api/finetune/export', (req, res) => {
        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'GET only' }));
          return;
        }
        const url = new URL(req.url, 'http://localhost');
        const format = url.searchParams.get('format') || 'jsonl';
        const action = url.searchParams.get('action') || null;
        const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : null;
        const withFeedbackOnly = url.searchParams.get('feedback') === 'true';

        const data = exportSamples({ format, action, limit, withFeedbackOnly });

        res.statusCode = 200;
        if (format === 'jsonl') {
          res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
          res.setHeader('Content-Disposition', 'attachment; filename="gev-voice-finetune.jsonl"');
          res.end(data.samples.map((s) => JSON.stringify(s)).join('\n') + '\n');
        } else {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Disposition', `attachment; filename="gev-voice-finetune-${format}.json"`);
          res.end(JSON.stringify(data, null, 2));
        }
      });

      // ── Feedback ──
      server.middlewares.use('/api/finetune/feedback', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'POST only' }));
          return;
        }

        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        let body;
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
          return;
        }

        const { sampleId, rating, correctedAction, correctedArgs, correctedSpeech, notes } = body;
        if (!sampleId) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'sampleId is required' }));
          return;
        }

        const ok = attachFeedback(sampleId, {
          rating: rating ?? null,               // 1-5 star or thumbs up/down
          correctedAction: correctedAction ?? null,
          correctedArgs: correctedArgs ?? null,
          correctedSpeech: correctedSpeech ?? null,
          notes: notes ?? null,
        });

        res.statusCode = ok ? 200 : 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok, sampleId }));
      });

      // ── Browse recent samples ──
      server.middlewares.use('/api/finetune/samples', (req, res) => {
        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'GET only' }));
          return;
        }
        const url = new URL(req.url, 'http://localhost');
        const limit = Number(url.searchParams.get('limit') || 50);
        const data = exportSamples({ limit });

        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: true, ...data }));
      });
    },
  };
}
