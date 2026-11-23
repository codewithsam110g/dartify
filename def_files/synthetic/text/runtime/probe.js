// The object the generated bindings read. Each wrong spelling of a key holds a decoy, so a binding
// that reads the source text instead of the key gets "WRONG" rather than undefined.
globalThis.self = globalThis;
globalThis.keys = {
  ab: "ab",
  'q"t': 'q"t',
  A: "A",
  "16": "16",
  "1000": "1000",
  "nl\nx": "nl\nx",
  "a-b": "a-b",
  "$dollar": "$dollar",
  plain: "plain",
  // Decoys: the undecoded spellings.
  "a\\u0062": "WRONG",
  'q\\"t': "WRONG",
  "\\x41": "WRONG",
  "0x10": "WRONG",
  "1e3": "WRONG",
  "nl\\nx": "WRONG",
};
