# Fastest Top-10 Word Frequency Sprint in Node

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/miuoas47-gif/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/miuoas47-gif/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

Finds the ten most frequent words in a text and writes them with their
counts, highest count first and ties in ascending byte order. The input
is ASCII lowercase words (`a`–`z`) separated by whitespace (spaces, tabs,
LFs and CRs, in runs, possibly at either end); words may be up to 3,000
letters long and counts may pass 65,535.

## How it works

`main.ts` (plain JavaScript, Node 22 standard library only) scans the
file once as bytes:

- Words of up to four letters are counted in a flat `Int32Array`
  indexed by their letters — no hashing, no string allocation.
- Longer words go into a custom open-addressing hash table over typed
  arrays, keyed by an FNV-1a hash of the word's bytes but always
  verified by comparing the actual bytes, so hash-colliding words and
  the word `constructor` count exactly.
- Words over 32 letters are hashed from their first 32, last 16 and
  centre 8 bytes plus their length, then verified with a full native
  `Buffer.compare`, so long words sharing a long prefix stay cheap.
- The hash table's initial size is estimated from an 8 KiB sample of
  the file and doubles past 70% load.
- The top ten are selected in one pass over the distinct words,
  comparing candidate bytes directly against the current tenth word;
  every word tied at the tenth count is considered, so the
  lexicographic tie-break is exact.

## Run

The program reads the only file `/input/<id>.in` and writes
`/output/<id>.out` (`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` override
the directories):

```sh
node main.ts
```

Output is one line per word, `<word> <count>`, at most ten lines
(fewer when there are fewer distinct words, empty for empty input).

## License

MIT — see [LICENSE](LICENSE).

Entered on make.fun
