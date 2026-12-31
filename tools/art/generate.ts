// Dev-only: generates the starter art with Gemini, cleans it, and writes tools/art/out/.
// See tools/art/README.md. Run with `npm run art -- [flags]`.
import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { EnvHttpProxyAgent, fetch } from 'undici';
import {
  KEY_RGB,
  borderColour,
  brightenKey,
  countKeyPixels,
  evenOut,
  fitToFootprint,
  greenLeaves,
  keyOut,
  makeSeamless,
  patchScore,
  seamScore,
  type Img,
} from './clean';
import { PRIVATE } from '../packs/folder';
import { PACKS } from './packs';
import { MODEL, PIECES, aspectFor, buildPrompt, resolutionFor, stemFor, type Piece } from './pieces';
import { allJobs, callsUsed, planRun, selectJobs, type Job } from './plan';
import { buildSheet, type SheetItem } from './sheet';

const ART_DIR = dirname(fileURLToPath(import.meta.url));
/** What this run paints: the starter art, or with `--pack <id>` an art pack, in a folder of its own. */
let pieces: Piece[] = PIECES;
let idPrefix = 'starter:';
let OUT = join(ART_DIR, 'out');
let RAW = join(OUT, 'raw');
/** All pieces at a glance. It isn't kept with the pictures. */
let SHEET = join(OUT, 'sheet.png');
/** A private pack keeps what Gemini sent too, so that is made smaller. */
let smallRaw = false;

/** A private pack is painted right into its folder in the private repository; a public one into out/, to be looked at first. */
async function usePack(id: string): Promise<void> {
  idPrefix = `pack:${id}:`;
  const mine = join(ART_DIR, 'out', 'packs', id), home = join(ART_DIR, '../..', PRIVATE, id);
  if (Object.hasOwn(PACKS, id)) {
    pieces = PACKS[id];
    OUT = mine;
    RAW = join(OUT, 'raw');
  } else if (existsSync(join(home, 'pieces.ts'))) {
    pieces = ((await import(pathToFileURL(join(home, 'pieces.ts')).href)) as { default: Piece[] }).default;
    OUT = join(home, 'pictures');
    RAW = join(home, 'raw');
    smallRaw = true;
    mkdirSync(OUT, { recursive: true });
    mkdirSync(mine, { recursive: true });
  } else throw new Error(`--pack: no pack called "${id}" in tools/art/packs/ or ${PRIVATE}/`);
  SHEET = join(mine, 'sheet.png');
}

/** On this computer, and where it is checked out in the private repository, which outlives this computer. */
const CALLS_LOGS = [join(ART_DIR, '.calls.log'), join(ART_DIR, '../..', PRIVATE, 'requests.log')];
/** The 303 used up to 0.13.0, and the 110 more the owner agreed to on 2026-12-31 for the Swallowed Temples pack. */
const CALL_LIMIT = 413;
const TEXTURE_PX = 1536;
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const MODELS_URL = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1';

// Scores a cleaned texture must reach before it is written (see the plan's Task 2).
const SEAM_RATIO = 1.5;
const PATCH_MAX = 0.12;
// A prop is rejected if the background was not removed, or key-coloured pixels survive keying.
const BORDER_OPAQUE_MAX = 0.05;
const KEY_LEFTOVER_MAX = 0.005;
const KEY_LEFTOVER_RADIUS = 110;
// Gemini's background may be a different shade of the key colour; further than this, it is not the key.
const KEY_SHADE_MAX = 100;

type Args = { only: string[] | null; allowOver: boolean; cleanOnly: boolean; dryRun: boolean; check: boolean; prompts: string[] | null; pack: string | null; jobs: number };

function parseArgs(argv: string[]): Args {
  const args: Args = { only: null, allowOver: false, cleanOnly: false, dryRun: false, check: false, prompts: null, pack: null, jobs: 1 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--allow-over') args.allowOver = true;
    else if (a === '--clean-only') args.cleanOnly = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--check') args.check = true;
    else if (a === '--jobs') args.jobs = Math.min(6, Math.max(1, Number(argv[++i]) || 1));
    else if (a === '--pack') args.pack = argv[++i] ?? '';
    else if (a === '--prompts') args.prompts = (argv[++i] ?? '').split(',').filter(Boolean);
    else if (a === '--only') args.only = (argv[++i] ?? '').split(',').filter(Boolean);
    else if (a.startsWith('--only=')) args.only = a.slice(7).split(',').filter(Boolean);
    else throw new Error(`unknown argument: ${a}`);
  }
  if (args.only && args.only.length === 0) throw new Error('--only needs at least one piece name');
  return args;
}

const stem = (j: Job): string => stemFor(j.piece, j.version);
const outPath = (j: Job): string => join(OUT, `${stem(j)}.webp`);
const rawPath = (j: Job): string | null => {
  for (const ext of ['png', 'jpg', 'webp']) {
    const p = join(RAW, `${stem(j)}.${ext}`);
    if (existsSync(p)) return p;
  }
  return null;
};

// ---------------------------------------------------------------------------------------------
// Gemini

/** Node's built-in fetch ignores HTTPS_PROXY, so go through undici's env-aware proxy agent. */
const dispatcher = new EnvHttpProxyAgent({ headersTimeout: 5 * 60_000, bodyTimeout: 5 * 60_000 });

function headers(): Record<string, string> {
  const h: Record<string, string> = { 'content-type': 'application/json' };
  // In cloud sessions the proxy adds the key; locally GEMINI_API_KEY is sent. It is never logged or written.
  if (process.env.GEMINI_API_KEY) h['x-goog-api-key'] = process.env.GEMINI_API_KEY;
  return h;
}

const callsMade = (): number => callsUsed(CALLS_LOGS.filter((f) => existsSync(f)).map((f) => readFileSync(f, 'utf8')));

type GeminiResponse = {
  candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; inlineData?: { mimeType?: string; data?: string } }> } }>;
  promptFeedback?: { blockReason?: string };
};

async function generate(job: Job): Promise<{ bytes: Buffer; ext: string }> {
  const { piece } = job;
  const imageConfig: Record<string, string> = { aspectRatio: aspectFor(piece) };
  if (resolutionFor(piece) === '2K') imageConfig.imageSize = '2K';
  const body = {
    contents: [{ parts: [{ text: buildPrompt(piece, job.version) }] }],
    generationConfig: { responseModalities: ['IMAGE'], imageConfig },
  };
  // Logged before the request: a call that reached Gemini may be billed even if the reply is lost.
  for (const log of CALLS_LOGS) if (existsSync(dirname(log))) appendFileSync(log, `${new Date().toISOString()}\t${stem(job)}\t${MODEL}\n`);
  const res = await fetch(ENDPOINT, { method: 'POST', headers: headers(), body: JSON.stringify(body), dispatcher });
  const text = await res.text();
  if (!res.ok) throw new Error(`Gemini returned HTTP ${res.status}: ${text.slice(0, 500)}`);
  const json = JSON.parse(text) as GeminiResponse;
  const part = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part?.inlineData?.data) {
    const why = json.promptFeedback?.blockReason ?? json.candidates?.[0]?.finishReason ?? 'no image in the reply';
    throw new Error(`Gemini returned no image (${why})`);
  }
  const mime = part.inlineData.mimeType ?? 'image/png';
  return { bytes: Buffer.from(part.inlineData.data, 'base64'), ext: mime.includes('jpeg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png' };
}

async function checkConnectivity(): Promise<void> {
  const res = await fetch(MODELS_URL, { headers: headers(), dispatcher });
  const text = await res.text();
  console.log(`GET models list: HTTP ${res.status} (not a generation call, not counted)`);
  if (!res.ok) console.log(text.slice(0, 300));
  if (!res.ok) process.exitCode = 1;
}

// ---------------------------------------------------------------------------------------------
// Cleaning

async function decode(input: string | Buffer, size?: number): Promise<Img> {
  let s = sharp(input).ensureAlpha();
  if (size) s = s.resize(size, size, { fit: 'fill' });
  const { data, info } = await s.raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
}

// Textures need a high quality: at 90, WebP smooths the fine detail inside the tile while the wrap
// seam stays, so the shipped file's seam score is worse than the cleaned image's.
const PROP_QUALITY = 90;
const TEXTURE_QUALITY = 98;

const encode = (img: Img, quality: number): Promise<Buffer> =>
  sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.length), { raw: { width: img.width, height: img.height, channels: 4 } })
    .webp({ quality, alphaQuality: 100, effort: 5 })
    .toBuffer();

async function cleanTexture(raw: string): Promise<Buffer> {
  // Even the lighting first too: Gemini paints a top-left glow on ground, and copies joined across a
  // cut only match if they are lit alike.
  const img = evenOut(makeSeamless(evenOut(await decode(raw, TEXTURE_PX))));
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  const out = await encode(img, TEXTURE_QUALITY);
  // scored on the encoded file, which is what ships
  const shipped = await decode(out);
  const seam = seamScore(shipped);
  const patch = patchScore(shipped);
  if (seam.edge > SEAM_RATIO * seam.interior) {
    throw new Error(`seam still visible (edge ${seam.edge.toFixed(2)} vs interior ${seam.interior.toFixed(2)})`);
  }
  if (patch > PATCH_MAX) throw new Error(`lighting is uneven (patch score ${patch.toFixed(3)} > ${PATCH_MAX})`);
  return out;
}

async function cleanProp(piece: Piece, raw: string): Promise<Buffer> {
  const key = piece.key ?? 'magenta';
  let decoded = await decode(raw);
  let bg = borderColour(decoded);
  const [kr, kg, kb] = KEY_RGB[key];
  if (Math.hypot(bg[0] - kr, bg[1] - kg, bg[2] - kb) > KEY_SHADE_MAX) {
    const lifted = brightenKey(decoded, key, bg);
    if (!lifted) throw new Error(`the background (${bg.join(', ')}) is not the ${key} key colour`);
    decoded = lifted;
    bg = borderColour(lifted);
  }
  const cut = keyOut(decoded, key, bg), keyed = piece.leafy ? greenLeaves(cut) : cut;
  const { width, height, data } = keyed;
  let border = 0;
  let borderOpaque = 0;
  let visible = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = data[(y * width + x) * 4 + 3];
      if (a > 0) visible++;
      // The rails of a fence may run off the picture at the sides.
      if (y === 0 || y === height - 1 || (!piece.edgeToEdge && (x === 0 || x === width - 1))) {
        border++;
        if (a > 0) borderOpaque++;
      }
    }
  }
  if (visible === 0) throw new Error('nothing left after removing the background');
  if (borderOpaque / border > BORDER_OPAQUE_MAX) throw new Error('the background was not a flat key colour (the image border is not clear)');
  const leftover = countKeyPixels(keyed, key, KEY_LEFTOVER_RADIUS);
  if (leftover / visible > KEY_LEFTOVER_MAX) throw new Error(`key colour still present in ${leftover} pixels`);
  return encode(fitToFootprint(keyed, piece.footprint, piece.edgeToEdge === true, piece.pxPerSquare), PROP_QUALITY);
}

async function cleanJob(job: Job): Promise<void> {
  const raw = rawPath(job);
  if (!raw) throw new Error('no raw file to clean');
  try {
    const out = job.piece.kind === 'texture' ? await cleanTexture(raw) : await cleanProp(job.piece, raw);
    writeFileSync(outPath(job), out);
  } catch (err) {
    // an older cleaned file would no longer match the raw file (or the prompt) and must not ship
    if (existsSync(outPath(job))) unlinkSync(outPath(job));
    throw err;
  }
}

// ---------------------------------------------------------------------------------------------
// Outputs

async function writeOutputs(): Promise<void> {
  const entries: Array<Record<string, unknown>> = [];
  const sheetItems: SheetItem[] = [];
  for (const job of allJobs(pieces)) {
    const file = outPath(job);
    if (!existsSync(file)) continue;
    const meta = await sharp(file).metadata();
    entries.push({
      file: `${stem(job)}.webp`,
      id: `${idPrefix}${job.piece.name}`,
      version: job.version,
      width: meta.width,
      height: meta.height,
      source: 'generated',
      model: MODEL,
      prompt: buildPrompt(job.piece, job.version),
      ...(job.piece.service ? { service: job.piece.service } : {}),
      ...(job.piece.kind === 'prop' ? { key: job.piece.key ?? 'magenta' } : {}),
    });
    sheetItems.push({ piece: job.piece, version: job.version, input: file });
  }
  writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify({ entries }, null, 2)}\n`);
  if (sheetItems.length > 0) writeFileSync(SHEET, await buildSheet(sheetItems));
  console.log(`manifest.json: ${entries.length} of ${allJobs(pieces).length} images${sheetItems.length ? '; sheet.png written' : ''}`);
}

// ---------------------------------------------------------------------------------------------

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.check) return checkConnectivity();
  if (args.pack !== null) await usePack(args.pack);
  if (args.prompts) {
    console.log(JSON.stringify(selectJobs(args.prompts, pieces).map((j) => ({ stem: stem(j), aspect: aspectFor(j.piece), resolution: resolutionFor(j.piece), prompt: buildPrompt(j.piece, j.version) })), null, 2));
    return;
  }
  mkdirSync(RAW, { recursive: true });

  const named = args.only ? selectJobs(args.only, pieces) : null;
  const failures: string[] = [];
  const report = (job: Job, err: unknown): void => {
    failures.push(`${stem(job)}: ${err instanceof Error ? err.message : String(err)}`);
    console.error(`FAILED ${stem(job)}: ${failures[failures.length - 1].split(': ').slice(1).join(': ')}`);
  };

  if (args.cleanOnly) {
    for (const job of named ?? allJobs(pieces)) {
      if (!rawPath(job)) {
        console.log(`skip ${stem(job)}: no raw file`);
        continue;
      }
      try {
        await cleanJob(job);
        console.log(`cleaned ${stem(job)}`);
      } catch (err) {
        report(job, err);
      }
    }
  } else {
    const plan = planRun(args.only, { cleaned: (j) => existsSync(outPath(j)), raw: (j) => rawPath(j) !== null }, pieces);
    const todo = plan.generate;
    for (const job of plan.reclean) {
      try {
        await cleanJob(job);
        console.log(`re-cleaned ${stem(job)} from its raw file (no call)`);
      } catch (err) {
        report(job, err);
      }
    }
    for (const j of plan.elsewhere) console.log(`  ${stem(j)} is painted in ${j.piece.service}: see --prompts; save it in out/raw/, then use --clean-only`);
    const used = callsMade();
    console.log(`${todo.length} image(s) to generate; ${used} of ${CALL_LIMIT} calls used so far`);
    for (const j of todo) console.log(`  ${stem(j)}  (${aspectFor(j.piece)}${resolutionFor(j.piece) === '2K' ? ', 2K' : ''})`);
    if (args.dryRun) return;
    if (used + todo.length > CALL_LIMIT && !args.allowOver) {
      throw new Error(
        `${todo.length} more call(s) would take the total to ${used + todo.length}, over the limit of ${CALL_LIMIT}. ` +
          'Ask the owner; pass --allow-over only once they approve.',
      );
    }
    let stopped = false;
    const paint = async (job: Job): Promise<void> => {
      // `generate` logs its call before it first waits, so jobs side by side can't pass the limit together.
      if (callsMade() >= CALL_LIMIT && !args.allowOver) {
        throw new Error(`call limit of ${CALL_LIMIT} reached; stopping (pass --allow-over only with the owner's approval)`);
      }
      console.log(`generating ${stem(job)} (call ${callsMade() + 1})`);
      try {
        const sent = await generate(job), ext = smallRaw ? 'webp' : sent.ext;
        const bytes = smallRaw ? await sharp(sent.bytes).webp({ quality: 95 }).toBuffer() : sent.bytes;
        for (const old of ['png', 'jpg', 'webp']) if (old !== ext && existsSync(join(RAW, `${stem(job)}.${old}`))) unlinkSync(join(RAW, `${stem(job)}.${old}`));
        writeFileSync(join(RAW, `${stem(job)}.${ext}`), bytes);
      } catch (err) {
        report(job, err);
        if (!stopped) console.error('stopping: no further calls after an API error');
        stopped = true;
        return;
      }
      try {
        await cleanJob(job);
        console.log(`  cleaned ${stem(job)}`);
      } catch (err) {
        report(job, err);
      }
    };
    const queue = [...todo];
    const worker = async (): Promise<void> => {
      for (let job = queue.shift(); job && !stopped; job = queue.shift()) await paint(job);
    };
    await Promise.all(Array.from({ length: args.jobs }, worker));
  }

  await writeOutputs();
  if (failures.length > 0) {
    console.error(`\n${failures.length} problem(s):\n${failures.map((f) => `  ${f}`).join('\n')}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
