// JavaScript for first.d.ts and second.d.ts: module functions bound as globals.
globalThis.self = globalThis;
globalThis.stamp = (ms) => new Date(ms);
globalThis.stampOrNull = (ms) => (ms < 0 ? null : new Date(ms));
globalThis.describe = (d) => `${d instanceof Date}:${d.getTime()}`;
globalThis.later = (d, ms) => new Date(d.getTime() + ms);
globalThis.pending = () => Promise.resolve(new Date(5000));
