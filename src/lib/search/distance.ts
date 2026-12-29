import { CIN_DIGIT_SLOT_RANGES, NAME_FUZZY_THRESHOLDS } from "./constants.ts";

export interface CinOcrFoldResult {
  readonly folded: string;
  readonly ocrCorrections: number;
}

// Reusable scratch buffers keep per-query GC overhead near zero for short ASCII tokens.
let matrixBuf = new Int32Array(256);
const asciiLastRow = new Int32Array(128);

/**
 * Computes true Damerau-Levenshtein distance (Lowrance-Wagner algorithm),
 * supporting substitutions, insertions, deletions, and adjacent transpositions.
 * Uses length-difference short-circuit when maxDistance is supplied.
 */
export function damerauLevenshtein(
  source: string,
  target: string,
  maxDistance?: number,
): number {
  if (source === target) {
    return 0;
  }

  const lenA = source.length;
  const lenB = target.length;

  if (lenA === 0) {
    return lenB;
  }
  if (lenB === 0) {
    return lenA;
  }

  if (maxDistance !== undefined && Math.abs(lenA - lenB) > maxDistance) {
    return maxDistance + 1;
  }

  const infinite = lenA + lenB;
  const stride = lenB + 2;
  const requiredSize = (lenA + 2) * stride;
  if (matrixBuf.length < requiredSize) {
    matrixBuf = new Int32Array(requiredSize);
  }
  const matrix = matrixBuf;

  matrix[0] = infinite;
  for (let i = 0; i <= lenA; i++) {
    const rowOffset = (i + 1) * stride;
    matrix[rowOffset] = infinite;
    matrix[rowOffset + 1] = i;
  }
  for (let j = 0; j <= lenB; j++) {
    matrix[j + 1] = infinite;
    matrix[stride + j + 1] = j;
  }

  // Fast ASCII lookup table avoids allocating a Map per call.
  // Falls back to a Map only if non-ASCII code units appear.
  let nonAscii = false;
  for (let i = 0; i < lenA; i++) {
    if (source.charCodeAt(i) >= 128) {
      nonAscii = true;
      break;
    }
  }
  if (!nonAscii) {
    for (let j = 0; j < lenB; j++) {
      if (target.charCodeAt(j) >= 128) {
        nonAscii = true;
        break;
      }
    }
  }

  let fallbackMap: Map<number, number> | null = null;
  if (!nonAscii) {
    asciiLastRow.fill(0);
  } else {
    fallbackMap = new Map<number, number>();
  }

  for (let i = 1; i <= lenA; i++) {
    let lastMatchCol = 0;
    const charA = source.charCodeAt(i - 1);
    const curRowOffset = (i + 1) * stride;
    const prevRowOffset = i * stride;
    let rowMin = infinite;

    for (let j = 1; j <= lenB; j++) {
      const charB = target.charCodeAt(j - 1);
      const i1 =
        fallbackMap !== null
          ? (fallbackMap.get(charB) ?? 0)
          : (asciiLastRow[charB] ?? 0);
      const j1 = lastMatchCol;
      let cost = 1;
      if (charA === charB) {
        cost = 0;
        lastMatchCol = j;
      }

      const substitution = (matrix[prevRowOffset + j] ?? infinite) + cost;
      const insertion = (matrix[curRowOffset + j] ?? infinite) + 1;
      const deletion = (matrix[prevRowOffset + j + 1] ?? infinite) + 1;
      const transposition =
        (matrix[i1 * stride + j1] ?? infinite) +
        (i - i1 - 1) +
        1 +
        (j - j1 - 1);

      let best = substitution < insertion ? substitution : insertion;
      if (deletion < best) best = deletion;
      if (transposition < best) best = transposition;

      matrix[curRowOffset + j + 1] = best;
      if (best < rowMin) rowMin = best;
    }

    if (fallbackMap !== null) {
      fallbackMap.set(charA, i);
    } else {
      asciiLastRow[charA] = i;
    }

    if (maxDistance !== undefined && rowMin > maxDistance + 1) {
      return maxDistance + 1;
    }
  }

  return matrix[(lenA + 1) * stride + (lenB + 1)] ?? infinite;
}

/**
 * Returns the length-scaled Damerau-Levenshtein threshold for a name query token,
 * calibrated against companies.csv to block close-vocabulary false positives
 * (e.g., Aarohan vs Manthan at distance 3; Agro vs Infra at distance 4).
 */
export function getMaxNameFuzzyDistance(tokenLength: number): number {
  if (tokenLength <= NAME_FUZZY_THRESHOLDS.shortMaxLength) {
    return NAME_FUZZY_THRESHOLDS.shortMaxDistance;
  }
  if (tokenLength <= NAME_FUZZY_THRESHOLDS.mediumMaxLength) {
    return NAME_FUZZY_THRESHOLDS.mediumMaxDistance;
  }
  return NAME_FUZZY_THRESHOLDS.longMaxDistance;
}

/**
 * Conservative positional OCR lookalike folding for canonical 21-character
 * CIN inputs. Only numeric slot indices are adjusted: O->0, I->1, L->1.
 * Non-21-char inputs are returned unchanged.
 */
export function foldCinOcr(cinNormalized: string): CinOcrFoldResult {
  if (cinNormalized.length !== 21) {
    return { folded: cinNormalized, ocrCorrections: 0 };
  }

  const chars = cinNormalized.split("");
  let ocrCorrections = 0;

  for (const [start, end] of CIN_DIGIT_SLOT_RANGES) {
    for (let i = start; i < end; i++) {
      const ch = chars[i];
      if (ch === "O") {
        chars[i] = "0";
        ocrCorrections += 1;
      } else if (ch === "I" || ch === "L") {
        chars[i] = "1";
        ocrCorrections += 1;
      }
    }
  }

  return {
    folded: ocrCorrections > 0 ? chars.join("") : cinNormalized,
    ocrCorrections,
  };
}
