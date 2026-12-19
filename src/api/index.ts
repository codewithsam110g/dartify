/**
 * `dart_bindgen`: generate Dart JS-interop bindings from TypeScript
 * declaration files, in Node or in a browser.
 *
 * This entry runs anywhere JavaScript does (D-40): it imports no Node
 * built-in, reads no `process`, never prints and never depends on a current
 * directory. Paths are absolute POSIX paths. `dart_bindgen/node` adds the
 * disk file system, input globbing and output writing.
 *
 * Everything exported here follows semver.
 */
export { generate } from "./generate";
export { formatReport } from "./format";
export { createMemoryFileSystem, linkPackage } from "./memory";
export { getStandardLibrary } from "./stdlib";
export { DartBindgenError } from "../errors";
export { DEFAULT_TARGET, OUTPUT_TARGETS } from "../engine/emitter/targets";
export type {
  Diagnostic,
  DiagnosticPhase,
  DirectoryEntry,
  FileMap,
  FileSystem,
  FormatReportOptions,
  GenerateOptions,
  GenerateReports,
  GenerateResult,
  GeneratedFile,
  LinkDiagnostic,
  LinkEdge,
  LinkFailure,
  LinkReport,
  LinkStateName,
  LinkSymbolResult,
  LogLevel,
  LogSink,
  MemoryFileSystem,
  ModuleExportDiagnostic,
  ModuleFallbackResolution,
  ModuleReferenceKind,
  ModuleResolutionIssue,
  OutputTarget,
  ReportLine,
  ReportStage,
  ResolutionReport,
  SemanticDiagnostic,
  SemanticRedirect,
  SemanticReport,
  StandardLibrary,
  SuppressedAugmentation,
} from "./types";
