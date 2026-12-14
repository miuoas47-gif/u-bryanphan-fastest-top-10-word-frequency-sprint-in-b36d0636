// Fastest top-10 word frequency.
//
// Reads the sole /input/<id>.in (MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR
// override the directories), writes /output/<id>.out with the ten most
// frequent words, "<word> <count>" per line, count descending and ties
// in ascending byte order.
//
// How it counts, and why it is fast:
//  - The file is scanned once as bytes. Words of up to four letters are
//    counted in a flat Int32Array indexed by their letters (no hashing,
//    no string allocation); longer words go into a custom open-addressing
//    hash table over typed arrays, keyed by an FNV-1a hash of the word's
//    bytes but always verified by comparing the actual bytes, so words
//    that merely share a hash (or the word "constructor") count exactly.
//  - Words longer than 32 letters are hashed from their first 32, last
//    16 and centre 8 bytes plus their length, then verified with a full
//    native Buffer.compare, so 3,000-letter words sharing a 2,999-letter
//    prefix stay cheap and exact.
//  - The hash table's initial size is estimated from an 8 KiB sample of
//    the file (how many long words, how many distinct), and it doubles
//    past 70% load, so both prose and mostly-distinct texts probe little.
//  - The top ten are selected in one pass over the distinct words,
//    comparing candidate bytes directly against the current tenth word
//    instead of materialising strings; every word tied at the tenth
//    count is considered, so the lexicographic tie-break is exact.
const fs = require('node:fs');

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const names = fs.readdirSync(inDir);
let id = '';
for (let i = 0; i < names.length; i++) {
  if (names[i].endsWith('.in')) { id = names[i].slice(0, -3); break; }
}

const data = fs.readFileSync(inDir + '/' + id + '.in');
const n = data.length;
// Zero-padded copy: the padding acts as a separator sentinel, so the
// scan needs no end-of-buffer checks and short-word peeks are safe.
const buf = new Uint8Array(n + 8);
buf.set(data);

// Estimate the number of distinct long words from an 8 KiB sample to
// size the hash table. Distinct growth is roughly linear when almost
// every sampled word is new, and sub-linear (Heaps' law) for prose.
let cap = 32768;
if (n > 8192) {
  const seen = new Uint32Array(4096);
  let wcount = 0;
  let dcount = 0;
  let i = 0;
  while (i < 8192) {
    let c = buf[i];
    if (c < 97 || c > 122) { i++; continue; }
    const s = i;
    let h = 0x811c9dc5 | 0;
    while (i < 8192) {
      c = buf[i];
      if (c < 97 || c > 122) break;
      h = Math.imul(h ^ c, 0x01000193);
      i++;
    }
    if (i >= 8192) break; // word cut by the sample edge: ignore it
    if (i - s > 4) {
      wcount++;
      const hv = (h >>> 0) || 1;
      let idx = (h ^ (h >>> 16)) & 4095;
      while (seen[idx] !== 0 && seen[idx] !== hv) idx = (idx + 1) & 4095;
      if (seen[idx] === 0) { seen[idx] = hv; dcount++; }
    }
  }
  if (wcount > 0) {
    const estWords = (wcount * n) / 8192;
    const estDistinct = dcount > wcount * 0.85
      ? estWords
      : dcount * Math.pow(estWords / wcount, 0.6);
    while (cap < 131072 && cap < estDistinct / 0.7) cap *= 2;
  }
}

let mask = cap - 1;
let size = 0;
let starts = new Int32Array(cap);
let cnts = new Int32Array(cap);
let hashes = new Uint32Array(cap);
let lens = new Int32Array(cap);
let occ = new Int32Array(cap); // occupied slots, for the top-10 pass

// Counts for every word of 1-4 letters: 26 + 26^2 + 26^3 + 26^4 slots.
const short = new Int32Array(475254);
const shortOcc = new Int32Array(65536);
let shortOccN = 0;
let shortOverflow = false;

let i = 0;
while (i < n) {
  const c = buf[i];
  if (c < 97 || c > 122) { i++; continue; }
  const s = i;

  // Words of up to four letters: peek at the following bytes (the
  // zero padding reads as a separator at end of file).
  let b = buf[s + 1];
  if (b < 97 || b > 122) {
    const si = c - 97;
    if (++short[si] === 1) {
      if (shortOccN < 65536) shortOcc[shortOccN++] = si;
      else shortOverflow = true;
    }
    i = s + 1;
    continue;
  }
  b = buf[s + 2];
  if (b < 97 || b > 122) {
    const si = 26 + (c - 97) * 26 + (buf[s + 1] - 97);
    if (++short[si] === 1) {
      if (shortOccN < 65536) shortOcc[shortOccN++] = si;
      else shortOverflow = true;
    }
    i = s + 2;
    continue;
  }
  b = buf[s + 3];
  if (b < 97 || b > 122) {
    const si = 702 + ((c - 97) * 26 + (buf[s + 1] - 97)) * 26 + (buf[s + 2] - 97);
    if (++short[si] === 1) {
      if (shortOccN < 65536) shortOcc[shortOccN++] = si;
      else shortOverflow = true;
    }
    i = s + 3;
    continue;
  }
  b = buf[s + 4];
  if (b < 97 || b > 122) {
    const si = 18278 +
      (((c - 97) * 26 + (buf[s + 1] - 97)) * 26 + (buf[s + 2] - 97)) * 26 +
      (buf[s + 3] - 97);
    if (++short[si] === 1) {
      if (shortOccN < 65536) shortOcc[shortOccN++] = si;
      else shortOverflow = true;
    }
    i = s + 4;
    continue;
  }

  // Longer word: hash its first 32 bytes while scanning to its end.
  let h = 0x811c9dc5 | 0;
  const lim = s + 32;
  i = s;
  let ch;
  while (i < lim) {
    ch = buf[i];
    if (ch < 97 || ch > 122) break;
    h = Math.imul(h ^ ch, 0x01000193);
    i++;
  }
  ch = buf[i];
  if (ch >= 97 && ch <= 122) {
    // Over 32 letters: finish the scan, then mix in the last 16 bytes,
    // the centre 8 and the length. The full byte comparison below is
    // what makes this exact; the hash only picks the slot.
    do { i++; ch = buf[i]; } while (ch >= 97 && ch <= 122);
    const len = i - s;
    for (let j = i - 16; j < i; j++) h = Math.imul(h ^ buf[j], 0x01000193);
    const mid = s + (len >> 1);
    for (let j = mid - 4; j < mid + 4; j++) h = Math.imul(h ^ buf[j], 0x01000193);
    h = Math.imul(h ^ len, 0x01000193);
  }
  const len = i - s;
  h >>>= 0;

  let idx = (h ^ (h >>> 16)) & mask;
  while (true) {
    const cnt = cnts[idx];
    if (cnt === 0) {
      starts[idx] = s;
      cnts[idx] = 1;
      hashes[idx] = h;
      lens[idx] = len;
      occ[size] = idx;
      size++;
      if (size * 10 > cap * 7) {
        const os = starts, oc = cnts, oh = hashes, ol = lens, oo = occ;
        cap *= 2;
        mask = cap - 1;
        starts = new Int32Array(cap);
        cnts = new Int32Array(cap);
        hashes = new Uint32Array(cap);
        lens = new Int32Array(cap);
        occ = new Int32Array(cap);
        for (let t = 0; t < size; t++) {
          const j = oo[t];
          let k = (oh[j] ^ (oh[j] >>> 16)) & mask;
          while (cnts[k]) k = (k + 1) & mask;
          starts[k] = os[j];
          cnts[k] = oc[j];
          hashes[k] = oh[j];
          lens[k] = ol[j];
          occ[t] = k;
        }
      }
      break;
    }
    if (hashes[idx] === h && lens[idx] === len) {
      const st = starts[idx];
      let eq;
      if (len > 16) {
        eq = data.compare(data, s, i, st, st + len) === 0;
      } else {
        eq = true;
        for (let j = 0; j < len; j++) {
          if (buf[st + j] !== buf[s + j]) { eq = false; break; }
        }
      }
      if (eq) { cnts[idx] = cnt + 1; break; }
    }
    idx = (idx + 1) & mask;
  }
}

// Top ten, kept sorted count-descending then word-ascending. Entries
// remember where their word lives (start >= 0 in the file, or a short
// index encoded as -1 - si) so candidates can be compared byte-wise
// without building strings; topW caches a materialised word when one
// is needed.
const topS = [];
const topL = [];
const topC = [];
const topW = [];

function topWord(t) {
  if (topW[t] === null) {
    topW[t] = data.toString('latin1', topS[t], topS[t] + topL[t]);
  }
  return topW[t];
}

// Compare the table word at (s, len) with top entry t: <0, 0 or >0 in
// byte order, a word that begins another coming first.
function cmpCand(s, len, t) {
  const ts = topS[t];
  const tl = topL[t];
  const m = len < tl ? len : tl;
  if (ts >= 0) {
    for (let j = 0; j < m; j++) {
      const d = buf[s + j] - buf[ts + j];
      if (d) return d;
    }
  } else {
    const tw = topW[t];
    for (let j = 0; j < m; j++) {
      const d = buf[s + j] - tw.charCodeAt(j);
      if (d) return d;
    }
  }
  return len - tl;
}

for (let t = 0; t < size; t++) {
  const j = occ[t];
  const c = cnts[j];
  const tn = topC.length;
  if (tn === 10) {
    if (c < topC[9]) continue;
    if (c === topC[9] && cmpCand(starts[j], lens[j], 9) > 0) continue;
  }
  const s = starts[j];
  const len = lens[j];
  let pos = tn < 10 ? tn : 9;
  while (pos > 0) {
    const pc = topC[pos - 1];
    if (c > pc || (c === pc && cmpCand(s, len, pos - 1) < 0)) pos--;
    else break;
  }
  const end = tn < 10 ? tn : 9;
  for (let k = end; k > pos; k--) {
    topS[k] = topS[k - 1];
    topL[k] = topL[k - 1];
    topC[k] = topC[k - 1];
    topW[k] = topW[k - 1];
  }
  topS[pos] = s;
  topL[pos] = len;
  topC[pos] = c;
  topW[pos] = null;
}

function considerShort(si, c) {
  const tn = topC.length;
  if (tn === 10 && c < topC[9]) return;
  let w;
  let len;
  if (si < 26) {
    len = 1;
    w = String.fromCharCode(97 + si);
  } else if (si < 702) {
    len = 2;
    const k = si - 26;
    w = String.fromCharCode(97 + (k / 26 | 0), 97 + (k % 26));
  } else if (si < 18278) {
    len = 3;
    const k = si - 702;
    w = String.fromCharCode(
      97 + (k / 676 | 0), 97 + ((k / 26 | 0) % 26), 97 + (k % 26));
  } else {
    len = 4;
    const k = si - 18278;
    w = String.fromCharCode(
      97 + (k / 17576 | 0), 97 + ((k / 676 | 0) % 26),
      97 + ((k / 26 | 0) % 26), 97 + (k % 26));
  }
  if (tn === 10 && c === topC[9] && w > topWord(9)) return;
  let pos = tn < 10 ? tn : 9;
  while (pos > 0) {
    const pc = topC[pos - 1];
    if (c > pc || (c === pc && w < topWord(pos - 1))) pos--;
    else break;
  }
  const end = tn < 10 ? tn : 9;
  for (let k = end; k > pos; k--) {
    topS[k] = topS[k - 1];
    topL[k] = topL[k - 1];
    topC[k] = topC[k - 1];
    topW[k] = topW[k - 1];
  }
  topS[pos] = -1 - si;
  topL[pos] = len;
  topC[pos] = c;
  topW[pos] = w;
}

if (shortOverflow) {
  for (let si = 0; si < 475254; si++) {
    const c = short[si];
    if (c) considerShort(si, c);
  }
} else {
  for (let t = 0; t < shortOccN; t++) {
    const si = shortOcc[t];
    considerShort(si, short[si]);
  }
}

let out = '';
for (let t = 0; t < topC.length; t++) {
  out += topWord(t) + ' ' + topC[t] + '\n';
}
fs.writeFileSync(outDir + '/' + id + '.out', out);
