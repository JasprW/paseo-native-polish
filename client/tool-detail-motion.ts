import type { Preferences } from "./preferences";

export type ToolDetailTextFrame = Record<string, string | number>;

const STREAMING_TEXT_FADE_DURATION_MS: Record<Preferences["pace"], number> = {
  gentle: 400,
  quick: 200,
};
export const TOOL_DETAIL_TEXT_BLUR_PX = 2;

export interface ToolDetailTextTransition {
  stableText: string;
  enteringText: string;
  enteringStart: number;
  enteringEnd: number;
  durationMs: number;
  cover: ToolDetailTextFrame[];
  backdrop: ToolDetailTextFrame[];
}

export interface ToolDetailHeightTransition {
  fromHeight: number;
  toHeight: number;
  keyframes: ToolDetailTextFrame[];
  styles: Record<string, string>;
}

export const TOOL_SHIMMER_PEAK_WIDTH_PX = 80;
export const TOOL_SHIMMER_TRACK_START_PX = -TOOL_SHIMMER_PEAK_WIDTH_PX;
export const TOOL_SHIMMER_TRACK_END_PX = 440;
export const TOOL_SHIMMER_DURATION_MS = 1750;

export interface ToolDetailShimmerState {
  delayMs: number;
  offsetX: number;
  startPx: number;
  endPx: number;
  durationMs: number;
  peakWidthPx: number;
}

export function toolDetailShimmerStyle(input: {
  offsetX: number;
  now: number;
  trackEndPx?: number;
  previous?: ToolDetailShimmerState;
}): ToolDetailShimmerState {
  const rawOffset = Number.isFinite(input.offsetX) ? Math.max(0, input.offsetX) : 0;
  const offsetX =
    input.previous && Math.abs(rawOffset - input.previous.offsetX) < 1
      ? input.previous.offsetX
      : Math.round(rawOffset);
  const previousTrackEnd = input.previous
    ? input.previous.endPx + input.previous.offsetX
    : undefined;
  const measuredTrackEnd = input.trackEndPx;
  const rawTrackEnd =
    typeof measuredTrackEnd === "number" && Number.isFinite(measuredTrackEnd)
      ? Math.max(TOOL_SHIMMER_TRACK_END_PX, measuredTrackEnd)
      : TOOL_SHIMMER_TRACK_END_PX;
  const roundedTrackEnd = Math.round(rawTrackEnd);
  const trackEndPx =
    previousTrackEnd === undefined
      ? roundedTrackEnd
      : Math.abs(roundedTrackEnd - previousTrackEnd) < 1
        ? previousTrackEnd
        : Math.max(previousTrackEnd, roundedTrackEnd);
  const phaseMs =
    ((Math.round(input.now) % TOOL_SHIMMER_DURATION_MS) + TOOL_SHIMMER_DURATION_MS) %
    TOOL_SHIMMER_DURATION_MS;
  const delayMs = input.previous ? input.previous.delayMs : phaseMs === 0 ? 0 : -phaseMs;
  return {
    delayMs,
    offsetX,
    startPx: TOOL_SHIMMER_TRACK_START_PX - offsetX,
    endPx: trackEndPx - offsetX,
    durationMs: TOOL_SHIMMER_DURATION_MS,
    peakWidthPx: TOOL_SHIMMER_PEAK_WIDTH_PX,
  };
}

export const TOOL_LABEL_UPDATE_DURATION_MS = 150;
export const TOOL_LABEL_TEXT_UPDATE_DURATION_MS = 320;
export const TOOL_LABEL_UPDATE_FRAMES: ToolDetailTextFrame[] = [
  { opacity: 0, transform: "translateY(4px)" },
  { opacity: 1, transform: "translateY(0)" },
];
export const TOOL_LABEL_SHIMMER_UPDATE_FRAMES: ToolDetailTextFrame[] = [
  { transform: "translateY(6px)" },
  { transform: "translateY(0)" },
];
export const TOOL_LABEL_TEXT_UPDATE_FRAMES: ToolDetailTextFrame[] = [
  { ...TOOL_LABEL_SHIMMER_UPDATE_FRAMES[0], opacity: 0 },
  { ...TOOL_LABEL_SHIMMER_UPDATE_FRAMES[1], opacity: 1 },
];

export interface ToolLabelState {
  primary: string;
  secondary: string;
}

export interface ToolLabelUpdatePlan {
  animatePrimary: boolean;
  animateSecondary: boolean;
  frames: ToolDetailTextFrame[];
  shimmerFrames: ToolDetailTextFrame[];
  durationMs: number;
}

export function toolLabelUpdateTransition(
  previous: ToolLabelState | undefined,
  current: ToolLabelState,
): ToolLabelUpdatePlan | null {
  if (!previous) return null;
  const animatePrimary = Boolean(current.primary && current.primary !== previous.primary);
  const animateSecondary = Boolean(current.secondary && current.secondary !== previous.secondary);
  if (!animatePrimary && !animateSecondary) return null;
  return {
    animatePrimary,
    animateSecondary,
    frames: TOOL_LABEL_TEXT_UPDATE_FRAMES,
    shimmerFrames: TOOL_LABEL_SHIMMER_UPDATE_FRAMES,
    durationMs: TOOL_LABEL_TEXT_UPDATE_DURATION_MS,
  };
}

export function shouldKeepToolShimmerActive(input: {
  hasHostShimmer: boolean;
  hasPlaceholder: boolean;
  isToolGroup: boolean;
  isTopLevelTool: boolean;
  isTurnRunning: boolean;
  isLastTimelineItem: boolean;
}): boolean {
  if (input.hasHostShimmer || input.hasPlaceholder) return true;
  return (
    input.isToolGroup &&
    input.isTopLevelTool &&
    input.isTurnRunning &&
    input.isLastTimelineItem
  );
}

export function findEnteringToolGroupItems<T>(
  previous: ReadonlySet<T> | undefined,
  current: readonly T[],
): T[] {
  if (!previous) return [];
  return current.filter((item) => !previous.has(item));
}

function findClosedLinkLabelEnd(source: string, openBracketIndex: number): number {
  let depth = 0;
  for (let index = openBracketIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\\") {
      index += 1;
      continue;
    }
    if (char === "`") {
      let tickEnd = index + 1;
      while (tickEnd < source.length && source[tickEnd] === "`") tickEnd += 1;
      const tickRun = source.slice(index, tickEnd);
      const closeTick = source.indexOf(tickRun, tickEnd);
      if (closeTick === -1) return -1;
      index = closeTick + tickRun.length - 1;
      continue;
    }
    if (char === "[") {
      depth += 1;
    } else if (char === "]") {
      depth -= 1;
      if (depth === 0) return index;
    } else if (char === "\n" && source[index + 1] === "\n") {
      return -1;
    }
  }
  return -1;
}

function hasClosedLinkDestination(source: string, openParenIndex: number): boolean {
  let depth = 0;
  let quote = "";
  for (let index = openParenIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\\") {
      index += 1;
    } else if (quote) {
      if (char === quote) quote = "";
    } else if (char === "<") {
      quote = ">";
    } else if ((char === '"' || char === "'") && /\s/.test(source[index - 1] ?? "")) {
      quote = char;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
      if (depth === 0) return true;
    } else if (char === "\n") {
      return false;
    }
  }
  return false;
}

function findUnfinalizedInlineCodeStart(source: string, scanStart: number): number {
  let index = scanStart;
  while (index < source.length) {
    const char = source[index];
    if (char === "\\") {
      index += 2;
      continue;
    }
    if (char === "`") {
      let runEnd = index + 1;
      while (runEnd < source.length && source[runEnd] === "`") runEnd += 1;
      const runLength = runEnd - index;
      let search = runEnd;
      let closed = false;
      while (search < source.length) {
        if (source[search] === "`") {
          let closeEnd = search + 1;
          while (closeEnd < source.length && source[closeEnd] === "`") closeEnd += 1;
          if (closeEnd - search === runLength) {
            closed = true;
            index = closeEnd;
            break;
          }
          search = closeEnd;
          continue;
        }
        search += 1;
      }
      if (!closed) return index;
      continue;
    }
    index += 1;
  }
  return -1;
}

function findUnfinalizedLinkStart(source: string, scanStart: number): number {
  const lastClosingBracket = source.lastIndexOf("]");
  for (let index = scanStart; index < source.length; index += 1) {
    if (source[index] === "\\") {
      index += 1;
      continue;
    }
    if (source[index] === "`") {
      let runEnd = index + 1;
      while (runEnd < source.length && source[runEnd] === "`") runEnd += 1;
      const run = source.slice(index, runEnd);
      const closeIndex = source.indexOf(run, runEnd);
      if (closeIndex === -1) break;
      index = closeIndex + run.length - 1;
      continue;
    }
    if (source[index] !== "[") continue;

    const hasBangPrefix = index > scanStart && source[index - 1] === "!";
    const prefixEnd = hasBangPrefix ? index - 1 : index;
    const prefixSlice = source.slice(scanStart, prefixEnd);
    const filePrefixMatch = prefixSlice.match(/(?:^|(?<=[\s([{"']))file:$/i);
    const tokenStart = filePrefixMatch ? prefixEnd - filePrefixMatch[0].length : prefixEnd;
    // V8 14.6 can miss supplementary characters when this Unicode property
    // appears inside the end-anchored character class with the literal suffixes.
    const precededByIdentifier =
      !filePrefixMatch &&
      !hasBangPrefix &&
      tokenStart > scanStart &&
      /(?:\p{ID_Continue}|[$\u200C\u200D)\]])$/u.test(
        source.slice(Math.max(scanStart, tokenStart - 2), tokenStart),
      );

    const labelEnd = index < lastClosingBracket ? findClosedLinkLabelEnd(source, index) : -1;
    const label = source.slice(index + 1, labelEnd === -1 ? source.length : labelEnd);
    const explicitLabel = Boolean(filePrefixMatch) || hasBangPrefix;
    const justOpened = labelEnd === -1 && label === "";
    const fileNameLabel = /^[^\s[\](),]+\.[a-z][a-z0-9_-]*$/i.test(label);
    const likelyLinkLabel = explicitLabel || (!precededByIdentifier &&
      (justOpened || /^\d+$/.test(label) || fileNameLabel));
    if (labelEnd === -1) {
      // A loose bracket may be prose or an interval. Keep reading after it
      // so it cannot swallow the paragraph or hide a later, real link.
      if (likelyLinkLabel && !label.includes("\n")) return tokenStart;
      continue;
    }

    const nextChar = source[labelEnd + 1];
    if (nextChar === "(") {
      if (!hasClosedLinkDestination(source, labelEnd + 1) && source.indexOf("\n", labelEnd + 2) === -1) {
        const isFileDestination = /^\s*<?file:/i.test(source.slice(labelEnd + 2));
        // Keep an already visible, ambiguous label while its URL is incomplete.
        return likelyLinkLabel || isFileDestination ? tokenStart : labelEnd + 1;
      }
      continue;
    }
    if (nextChar === "[") {
      const refEnd = findClosedLinkLabelEnd(source, labelEnd + 1);
      if (refEnd === -1 && source.indexOf("\n", labelEnd + 2) === -1) {
        return likelyLinkLabel ? tokenStart : labelEnd + 1;
      }
      continue;
    }
    if (labelEnd === source.length - 1 && likelyLinkLabel) return tokenStart;
  }
  return -1;
}

/**
 * Withholds trailing markdown tokens (such as `[filename](file:///...)`,
 * `file:[filename]`, inline-code file references, or opening emphasis markers)
 * until their closing syntax has arrived, preventing raw link metadata from
 * flashing in the stream before Paseo's `Markdown` component finalizes the node.
 */
export function finalizeStreamingMarkdown(text: string): string {
  if (!text) return text;

  const lines = text.split("\n");
  let openFenceMarker: string | null = null;
  let lastFenceCloseOffset = 0;
  let offset = 0;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex] ?? "";
    const isLastLine = lineIndex === lines.length - 1;
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!openFenceMarker) {
      if (fenceMatch) {
        const marker = fenceMatch[1] ?? "";
        const info = fenceMatch[2] ?? "";
        if (!(marker.startsWith("`") && info.includes("`"))) {
          if (isLastLine) {
            return text.slice(0, offset);
          }
          openFenceMarker = marker;
        }
      }
    } else if (fenceMatch) {
      const marker = fenceMatch[1] ?? "";
      const rest = fenceMatch[2] ?? "";
      if (marker[0] === openFenceMarker[0] && marker.length >= openFenceMarker.length && /^\s*$/.test(rest)) {
        openFenceMarker = null;
        lastFenceCloseOffset = offset + line.length + (isLastLine ? 0 : 1);
      }
    }
    offset += line.length + (isLastLine ? 0 : 1);
  }

  if (openFenceMarker) {
    return text;
  }

  const lastParagraphBreak = text.lastIndexOf("\n\n");
  const blockStart = Math.max(
    lastFenceCloseOffset,
    lastParagraphBreak === -1 ? 0 : lastParagraphBreak + 2,
  );
  const lastNewline = text.lastIndexOf("\n");
  const lineStart = Math.max(blockStart, lastNewline === -1 ? 0 : lastNewline + 1);

  if (/^ {0,3}#{1,6}$/.test(text.slice(lineStart))) {
    return text.slice(0, lineStart);
  }

  let cutIndex = text.length;

  const unfinalizedLinkStart = findUnfinalizedLinkStart(text, blockStart);
  if (unfinalizedLinkStart !== -1 && unfinalizedLinkStart < cutIndex) {
    cutIndex = unfinalizedLinkStart;
  }

  const unfinalizedCodeStart = findUnfinalizedInlineCodeStart(text, blockStart);
  if (unfinalizedCodeStart !== -1 && unfinalizedCodeStart < cutIndex) {
    cutIndex = unfinalizedCodeStart;
  }

  const tailAfterLineStart = text.slice(lineStart, cutIndex);
  const unclosedAutolinkMatch = tailAfterLineStart.match(/<(?:file:|https?:\/\/)[^>\s]*$/i);
  if (unclosedAutolinkMatch && unclosedAutolinkMatch.index !== undefined) {
    cutIndex = Math.min(cutIndex, lineStart + unclosedAutolinkMatch.index);
  }

  const tailUpToCut = text.slice(lineStart, cutIndex);
  const bareFileMetadataMatch = tailUpToCut.match(/(?:^|(?<=[\s([{"']))file:[^\s)\]}"']*$/i);
  if (bareFileMetadataMatch && bareFileMetadataMatch.index !== undefined) {
    cutIndex = Math.min(cutIndex, lineStart + bareFileMetadataMatch.index);
  }

  let result = text.slice(0, cutIndex);

  const trailingMarkerMatch = result.slice(lineStart).match(/(?<![\\*_~|])(\*{1,3}|_{1,3}|~{1,2}|\|\|)$/);
  if (trailingMarkerMatch) {
    const marker = trailingMarkerMatch[1] ?? "";
    const beforeMarker = result.slice(blockStart, result.length - marker.length);
    const markerCount = beforeMarker.split(marker).length - 1;
    if (markerCount % 2 === 0) {
      result = result.slice(0, result.length - marker.length);
    }
  }

  return result;
}

export interface StreamingRevealChunk {
  startOffset: number;
  endOffset: number;
  delayMs: number;
}

const STREAMING_BURST_SINGLE_CHUNK_MAX_CHARS = 36;
const STREAMING_BURST_MIN_CHUNK_CHARS = 28;
const STREAMING_BURST_MAX_CHUNKS = 10;
const STREAMING_BURST_STEP_MS: Record<Preferences["pace"], number> = {
  gentle: 55,
  quick: 30,
};
const STREAMING_BURST_MAX_SPREAD_MS: Record<Preferences["pace"], number> = {
  gentle: 360,
  quick: 180,
};

export function splitStreamingRevealChunks(input: {
  text: string;
  startOffset: number;
  endOffset: number;
  pace?: Preferences["pace"];
}): StreamingRevealChunk[] {
  const { text, pace = "gentle" } = input;
  const start = Math.max(0, Math.min(text.length, input.startOffset));
  const end = Math.max(start, Math.min(text.length, input.endOffset));
  const totalLen = end - start;
  if (totalLen <= 0) return [];
  if (totalLen <= STREAMING_BURST_SINGLE_CHUNK_MAX_CHARS) {
    return [{ startOffset: start, endOffset: end, delayMs: 0 }];
  }

  const targetSize = Math.max(
    STREAMING_BURST_MIN_CHUNK_CHARS,
    Math.ceil(totalLen / STREAMING_BURST_MAX_CHUNKS),
  );
  const ranges: Array<[number, number]> = [];
  let cursor = start;

  while (cursor < end) {
    if (end - cursor <= targetSize || ranges.length >= STREAMING_BURST_MAX_CHUNKS - 1) {
      ranges.push([cursor, end]);
      break;
    }
    let cut = Math.min(end, cursor + targetSize);
    // Advance past the current word and include its trailing whitespace so the
    // next chunk's cover begins on a non-whitespace glyph without clipping the prior word.
    const maxLookahead = Math.min(end, cursor + Math.round(targetSize * 1.45));
    while (cut < maxLookahead && !/\s/.test(text[cut] ?? "")) {
      cut += 1;
    }
    if (cut < end && /\s/.test(text[cut] ?? "")) {
      while (cut < end && /\s/.test(text[cut] ?? "")) {
        cut += 1;
      }
    } else if (cut === maxLookahead) {
      let back = Math.min(end - 1, cursor + targetSize);
      while (back > cursor + 8 && !/\s/.test(text[back - 1] ?? "")) {
        back -= 1;
      }
      if (back > cursor + 8 && /\s/.test(text[back - 1] ?? "")) {
        cut = back;
      }
    }
    if (cut <= cursor) cut = Math.min(end, cursor + targetSize);
    ranges.push([cursor, cut]);
    cursor = cut;
  }

  if (ranges.length <= 1) {
    return [{ startOffset: start, endOffset: end, delayMs: 0 }];
  }

  const maxSpread = STREAMING_BURST_MAX_SPREAD_MS[pace];
  const stepMs = Math.min(
    STREAMING_BURST_STEP_MS[pace],
    Math.round(maxSpread / (ranges.length - 1)),
  );

  return ranges.map(([chunkStart, chunkEnd], index) => ({
    startOffset: chunkStart,
    endOffset: chunkEnd,
    delayMs: index * stepMs,
  }));
}

export function toolDetailTextTransition(
  previous: string | undefined,
  current: string,
  pace: Preferences["pace"] = "gentle",
): ToolDetailTextTransition | null {
  if (previous === undefined || !current || previous === current) return null;
  let stablePrefix = previous;
  if (!current.startsWith(stablePrefix)) {
    const finalizedPrevious = finalizeStreamingMarkdown(previous);
    if (finalizedPrevious.length < previous.length && current.startsWith(finalizedPrevious)) {
      stablePrefix = finalizedPrevious;
    } else {
      return null;
    }
  }
  const blurStart = `blur(${TOOL_DETAIL_TEXT_BLUR_PX}px)`;
  const blurEnd = "blur(0px)";
  return {
    stableText: stablePrefix,
    enteringText: current.slice(stablePrefix.length),
    enteringStart: stablePrefix.length,
    enteringEnd: current.length,
    durationMs: STREAMING_TEXT_FADE_DURATION_MS[pace],
    // A background-coloured cover fades away from only the appended glyph
    // range while a paired backdrop-blur layer softens the newly revealed
    // glyphs underneath. The live text remains a single paint owner, avoiding
    // both the whole-panel flash and the doubled text produced by a cloned snapshot.
    cover: [
      { opacity: 1, filter: blurStart },
      { opacity: 0, filter: blurEnd },
    ],
    backdrop: [
      { backdropFilter: blurStart, WebkitBackdropFilter: blurStart },
      { backdropFilter: blurEnd, WebkitBackdropFilter: blurEnd },
    ],
  };
}

export interface ToolDetailRevealRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ToolDetailRevealBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface InternalBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function isValidRect(rect: ToolDetailRevealRect | null | undefined): rect is ToolDetailRevealRect {
  return Boolean(
    rect &&
      Number.isFinite(rect.left) &&
      Number.isFinite(rect.top) &&
      Number.isFinite(rect.right) &&
      Number.isFinite(rect.bottom) &&
      rect.width > 0 &&
      rect.height > 0 &&
      rect.right > rect.left &&
      rect.bottom > rect.top,
  );
}

function subtractOccludingRect(box: InternalBox, occluder: ToolDetailRevealRect): InternalBox[] {
  if (
    occluder.right <= box.left ||
    occluder.left >= box.right ||
    occluder.bottom <= box.top ||
    occluder.top >= box.bottom
  ) {
    return [box];
  }
  const slices: InternalBox[] = [];
  if (occluder.top > box.top) {
    slices.push({
      left: box.left,
      top: box.top,
      right: box.right,
      bottom: Math.min(box.bottom, occluder.top),
    });
  }
  if (occluder.bottom < box.bottom) {
    slices.push({
      left: box.left,
      top: Math.max(box.top, occluder.bottom),
      right: box.right,
      bottom: box.bottom,
    });
  }
  const midTop = Math.max(box.top, occluder.top);
  const midBottom = Math.min(box.bottom, occluder.bottom);
  if (midBottom - midTop > 0.5) {
    if (occluder.left > box.left) {
      slices.push({
        left: box.left,
        top: midTop,
        right: Math.min(box.right, occluder.left),
        bottom: midBottom,
      });
    }
    if (occluder.right < box.right) {
      slices.push({
        left: Math.max(box.left, occluder.right),
        top: midTop,
        right: box.right,
        bottom: midBottom,
      });
    }
  }
  return slices.filter((slice) => slice.right - slice.left > 0.5 && slice.bottom - slice.top > 0.5);
}

export function isRectOccluded(
  target: ToolDetailRevealRect | null | undefined,
  occludingRects: readonly (ToolDetailRevealRect | null | undefined)[],
): boolean {
  if (!isValidRect(target)) return false;
  for (const occluder of occludingRects) {
    if (!isValidRect(occluder)) continue;
    if (
      occluder.left < target.right &&
      occluder.right > target.left &&
      occluder.top < target.bottom &&
      occluder.bottom > target.top
    ) {
      return true;
    }
  }
  return false;
}

interface ParsedRgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseRgbColor(value: string): ParsedRgba | null {
  const match = value.trim().match(
    /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i,
  );
  if (!match) return null;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  let a = 1;
  if (match[4] !== undefined) {
    a = match[4].endsWith("%") ? Number(match[4].slice(0, -1)) / 100 : Number(match[4]);
  }
  if (![r, g, b, a].every(Number.isFinite)) return null;
  return {
    r: Math.max(0, Math.min(255, r)),
    g: Math.max(0, Math.min(255, g)),
    b: Math.max(0, Math.min(255, b)),
    a: Math.max(0, Math.min(1, a)),
  };
}

/**
 * Composites painted ancestor backgrounds from innermost surface outward so
 * reveal covers match both opaque nested cards (such as Thinking boxes) and
 * translucent tinted cards over the main chat background.
 */
export function resolveRevealBackgroundColor(layers: readonly string[]): string {
  const stack: ParsedRgba[] = [];
  for (const raw of layers) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "transparent") continue;
    const parsed = parseRgbColor(trimmed);
    if (!parsed) {
      if (stack.length === 0) return trimmed;
      break;
    }
    if (parsed.a <= 0.001) continue;
    stack.push(parsed);
    if (parsed.a >= 0.999) break;
  }
  if (stack.length === 0) return "transparent";
  let current = stack[stack.length - 1]!;
  for (let index = stack.length - 2; index >= 0; index -= 1) {
    const top = stack[index]!;
    const outA = top.a + current.a * (1 - top.a);
    if (outA <= 0) continue;
    current = {
      r: (top.r * top.a + current.r * current.a * (1 - top.a)) / outA,
      g: (top.g * top.a + current.g * current.a * (1 - top.a)) / outA,
      b: (top.b * top.a + current.b * current.a * (1 - top.a)) / outA,
      a: outA,
    };
  }
  const r = Math.round(current.r);
  const g = Math.round(current.g);
  const b = Math.round(current.b);
  return current.a >= 0.999 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Number(current.a.toFixed(3))})`;
}

export function resolveToolDetailRevealBoxes(input: {
  glyphBoxes: readonly ToolDetailRevealRect[];
  ownerRect: ToolDetailRevealRect;
  clipBounds?: readonly (ToolDetailRevealRect | null | undefined)[];
  occludingRects?: readonly (ToolDetailRevealRect | null | undefined)[];
  maxBoxes?: number;
}): ToolDetailRevealBox[] {
  const { glyphBoxes, ownerRect, clipBounds = [], occludingRects = [], maxBoxes = 40 } = input;
  const validClips = clipBounds.filter(isValidRect);
  const validOccluders = occludingRects.filter(isValidRect);
  const clippedLines: InternalBox[] = [];

  for (const raw of glyphBoxes.filter(isValidRect)) {
    let left = raw.left - 1;
    let top = raw.top - 1;
    let right = raw.right + 2;
    let bottom = raw.bottom + 1;

    for (const clip of validClips) {
      left = Math.max(left, clip.left + 1);
      top = Math.max(top, clip.top + 1);
      right = Math.min(right, clip.right - 1);
      bottom = Math.min(bottom, clip.bottom - 1);
    }

    if (right - left <= 0.5 || bottom - top <= 0.5) continue;

    // Inline Markdown spans split one visual line into adjacent client rects.
    // Merge touching rects on the same line before applying maxBoxes so long
    // or scrolled bursts still cover their visible lines cleanly.
    const previous = clippedLines[clippedLines.length - 1];
    if (
      previous &&
      Math.abs(top - previous.top) <= 3 &&
      Math.abs(bottom - previous.bottom) <= 3 &&
      left <= previous.right + 4 &&
      right >= previous.left - 4
    ) {
      previous.left = Math.min(previous.left, left);
      previous.top = Math.min(previous.top, top);
      previous.right = Math.max(previous.right, right);
      previous.bottom = Math.max(previous.bottom, bottom);
    } else {
      clippedLines.push({ left, top, right, bottom });
    }
  }

  const candidateLines =
    clippedLines.length > maxBoxes ? clippedLines.slice(-maxBoxes) : clippedLines;
  const results: ToolDetailRevealBox[] = [];

  for (const line of candidateLines) {
    let fragments: InternalBox[] = [line];
    for (const occluder of validOccluders) {
      const nextFragments: InternalBox[] = [];
      for (const fragment of fragments) {
        nextFragments.push(...subtractOccludingRect(fragment, occluder));
      }
      fragments = nextFragments;
      if (fragments.length === 0) break;
    }

    for (const fragment of fragments) {
      results.push({
        left: fragment.left - ownerRect.left,
        top: fragment.top - ownerRect.top,
        width: fragment.right - fragment.left,
        height: fragment.bottom - fragment.top,
      });
      if (results.length >= maxBoxes) return results;
    }
  }

  return results;
}

export function toolDetailHeightTransition(input: {
  previousHeight: number | null | undefined;
  currentHeight: number;
  inFlightHeight?: number | null;
}): ToolDetailHeightTransition | null {
  const { previousHeight, currentHeight, inFlightHeight } = input;
  if (
    previousHeight === null ||
    previousHeight === undefined ||
    !Number.isFinite(previousHeight) ||
    !Number.isFinite(currentHeight) ||
    previousHeight <= 0 ||
    currentHeight <= 0 ||
    Math.abs(currentHeight - previousHeight) < 2
  ) {
    return null;
  }
  const fromHeight =
    inFlightHeight !== null &&
    inFlightHeight !== undefined &&
    Number.isFinite(inFlightHeight) &&
    inFlightHeight > 0
      ? inFlightHeight
      : previousHeight;
  if (Math.abs(currentHeight - fromHeight) < 1) return null;
  return {
    fromHeight,
    toHeight: currentHeight,
    keyframes: [
      { height: `${Math.round(fromHeight)}px` },
      { height: `${Math.round(currentHeight)}px` },
    ],
    styles: {
      overflow: "hidden",
      "box-sizing": "border-box",
      "min-height": "0",
    },
  };
}
