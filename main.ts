// make.fun — "sum up 28 November 2026 in one image".
//
// The picture is composed here in the repository (HTML/CSS, rasterised once with a
// headless browser at 1024x1024) and ships as entry.png beside this file. The graded
// run has no network, so this program does the only thing the run needs: it proves the
// file is a picture the gate will take, then hands those exact bytes to /output.
//
//   node main.ts                      # writes /output/entry.png
//   MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Node 22, standard library only. Two runs print the same lines and write the same bytes.

import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LIMIT_BYTES = 1048576;
const LIMIT_SIDE = 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "entry.png");
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const target = join(outDir, "entry.png");

/** Bytes of the file, its sha256, and the width/height its IHDR holds. */
function inspect(file) {
  const bytes = readFileSync(file);
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_MAGIC)) {
    throw new Error(`${file} does not start with the PNG signature`);
  }
  const chunkType = bytes.subarray(12, 16).toString("latin1");
  if (chunkType !== "IHDR") {
    throw new Error(`${file} has ${chunkType} where IHDR must come first`);
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const bitDepth = bytes[24];
  const colourType = bytes[25];
  return { size: bytes.length, digest, width, height, bitDepth, colourType };
}

/** Walk the chunk list: how many chunks, whether the file ends on IEND, and any bytes behind it. */
function walkChunks(file) {
  const bytes = readFileSync(file);
  let at = 8;
  let count = 0;
  let last = "";
  while (at + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    last = bytes.subarray(at + 4, at + 8).toString("latin1");
    count += 1;
    at += 12 + length;
    if (last === "IEND") break;
  }
  const trailing = Math.max(0, bytes.length - at);
  return { count, last, trailing };
}

/** Every gate limit this picture breaks, so a local run says so before the submit does. */
function refusals({ size, width, height }, chunks) {
  const broken = [];
  if (size > LIMIT_BYTES) broken.push(`picture cap: ${size} bytes, over ${LIMIT_BYTES}`);
  if (width > LIMIT_SIDE) broken.push(`picture width: ${width}px, over ${LIMIT_SIDE}`);
  if (height > LIMIT_SIDE) broken.push(`picture height: ${height}px, over ${LIMIT_SIDE}`);
  if (width < 1 || height < 1) broken.push(`picture size: ${width}x${height}`);
  if (chunks.last !== "IEND") broken.push(`picture chunks: the last one is ${chunks.last || "none"}, not IEND`);
  if (chunks.trailing > 0) broken.push(`picture chunks: ${chunks.trailing} bytes behind IEND`);
  return broken;
}

const picture = inspect(source);
const chunks = walkChunks(source);
const bad = refusals(picture, chunks);

console.log(`entry.png ${picture.width}x${picture.height} ${picture.size} bytes`);
console.log(`png ${chunks.count} chunks, ends ${chunks.last}${chunks.trailing ? `, ${chunks.trailing} bytes behind it` : ""}`);
console.log(`sha256 ${picture.digest}`);
if (bad.length > 0) {
  for (const line of bad) console.error(line);
  process.exitCode = 1;
} else {
  mkdirSync(outDir, { recursive: true });
  copyFileSync(source, target);
  // Read the copy back: a truncated write would still exit 0 above, and the gate
  // would then refuse bytes nobody can see. Compare size and digest instead.
  const written = statSync(target).size;
  const copyDigest = createHash("sha256").update(readFileSync(target)).digest("hex");
  if (written !== picture.size) {
    throw new Error(`copied ${written} bytes but the source is ${picture.size}`);
  }
  if (copyDigest !== picture.digest) {
    throw new Error(`the copy's sha256 ${copyDigest} is not the source's ${picture.digest}`);
  }
  console.log(`wrote ${target} ${written} bytes, sha256 ${copyDigest}`);
}
