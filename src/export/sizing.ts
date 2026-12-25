import type { MapDoc } from '../model/types';

export const PPG_OPTIONS = [70, 140, 175] as const;
export type Ppg = (typeof PPG_OPTIONS)[number];
/** Roll20's native size: one square is 70 px at 100% zoom. */
export const DEFAULT_PPG = 70;
/** Roll20 upload limit for Free accounts. */
export const FREE_UPLOAD_LIMIT_BYTES = 20 * 1024 * 1024;
/** Roll20 shrinks images wider or taller than this. */
export const ROLL20_SIDE_WARN_PX = 10000;
/** Largest canvas side browsers reliably support. */
export const CANVAS_SIDE_MAX_PX = 16384;

/** Said when the browser hands over no picture, as it can for a very large one. */
export const NO_PICTURE = 'The picture could not be made. Try fewer pixels per square.';

export type ExportIssueKind = 'side-over-roll20-limit' | 'side-over-canvas-limit' | 'file-over-free-limit';

export interface ExportIssue {
  kind: ExportIssueKind;
  blocking: boolean;
  message: string;
}

export interface PixelSize {
  width: number;
  height: number;
}

export function exportPixelSize(doc: MapDoc, ppg: number): PixelSize {
  return { width: doc.width * ppg, height: doc.height * ppg };
}

export function checkDimensions(size: PixelSize): ExportIssue[] {
  const side = Math.max(size.width, size.height);
  const dims = `${size.width} × ${size.height} px`;
  if (side > CANVAS_SIDE_MAX_PX) {
    return [{
      kind: 'side-over-canvas-limit',
      blocking: true,
      message: `This image would be ${dims}, which is too large to create (the limit is ${CANVAS_SIDE_MAX_PX} px per side). Choose fewer pixels per square.`,
    }];
  }
  if (side > ROLL20_SIDE_WARN_PX) {
    return [{
      kind: 'side-over-roll20-limit',
      blocking: false,
      message: `This image is ${dims}. Roll20 shrinks images over ${ROLL20_SIDE_WARN_PX} px per side, so the extra detail is lost; 70 px per square keeps it sharp.`,
    }];
  }
  return [];
}

export function checkFileSize(bytes: number): ExportIssue[] {
  if (bytes <= FREE_UPLOAD_LIMIT_BYTES) return [];
  const mb = (bytes / (1024 * 1024)).toFixed(1);
  return [{
    kind: 'file-over-free-limit',
    blocking: false,
    message: `This file is ${mb} MB. Roll20 Free accounts can upload up to 20 MB (Plus 50 MB, Pro 100 MB). Try WebP or 70 px per square to make it smaller.`,
  }];
}

/** The largest resolution option that can be created at all, or null if none can. */
export function largestAllowedPpg(doc: MapDoc): Ppg | null {
  for (let i = PPG_OPTIONS.length - 1; i >= 0; i--) {
    const ppg = PPG_OPTIONS[i];
    const s = exportPixelSize(doc, ppg);
    if (Math.max(s.width, s.height) <= CANVAS_SIDE_MAX_PX) return ppg;
  }
  return null;
}
