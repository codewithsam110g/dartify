import type {
  LinkDiagnostic,
  LinkEdge,
  LinkFailure,
  LinkStateName,
  ModuleExportDiagnostic,
  SemanticReport,
} from "../api/types";

/** One symbol's link outcome, as the public report and the pipeline's own both hold it. */
interface SymbolOutcome {
  readonly state: LinkStateName;
  readonly failure?: LinkFailure;
  readonly viaChain?: readonly string[];
}

/**
 * What the formatters read of a link report. The public `LinkReport` (plain
 * arrays, what `generate()` returns) and the pipeline's internal one (a Map of
 * results, what the watch session and the tests hold) both satisfy it, so one
 * set of formatters serves a one-shot run and every watch rebuild.
 */
export interface LinkReportData {
  readonly valid: number;
  readonly broken: number;
  readonly semantic: SemanticReport;
  readonly edges: readonly LinkEdge[];
  readonly diagnostics: readonly LinkDiagnostic[];
  readonly moduleExportDiagnostics: readonly ModuleExportDiagnostic[];
  readonly symbols?: readonly (SymbolOutcome & { readonly fqn: string })[];
  readonly results?: ReadonlyMap<string, { readonly state: string; readonly failure?: LinkFailure; readonly viaChain?: string[] }>;
}

function symbolOutcomes(report: LinkReportData): [string, SymbolOutcome][] {
  if (report.symbols) return report.symbols.map((symbol): [string, SymbolOutcome] => [symbol.fqn, symbol]);
  return [...(report.results ?? [])].map(([fqn, result]): [string, SymbolOutcome] => [
    fqn,
    { ...result, state: result.state as LinkStateName },
  ]);
}

function countBy<T extends string>(values: T[]): Map<T, number> {
  const counts = new Map<T, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

function formatCounts<T extends string>(counts: Map<T, number>): string {
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, count]) => `${name}=${count}`)
    .join(", ");
}

function formatFailure(fqn: string, result: SymbolOutcome): string | null {
  if (result.state !== "NotLinkedDirect" && result.state !== "NotLinkedIndirect") {
    return null;
  }
  const cause = result.failure!;
  const failure =
    cause.kind === "missing"
      ? `missing ${cause.lookupFQN}`
      : `ambiguous ${cause.lookupFQN} (${cause.candidates.join(", ")})`;
  const via =
    result.state === "NotLinkedIndirect"
      ? ` via ${(result.viaChain ?? []).join(" -> ")}`
      : "";
  return `  ! ${fqn}: ${result.state} — ${failure}${via}`;
}

/** One-line warning for normal CLI output when semantic decisions need review. */
export function formatSemanticWarning(report: LinkReportData): string | null {
  const count = report.semantic.diagnostics.length;
  if (count === 0) return null;
  return `⚠️  Semantic analysis: ${count} diagnostic(s); rerun with -lv for complete records`;
}

/**
 * One-line warning for normal CLI output when the link report has failures:
 * references that resolved to nothing or to several candidates. Link failures
 * stay warnings (D-10), but a run with any must not read as fully resolved.
 */
export function formatLinkWarning(report: LinkReportData, verbose = false): string | null {
  const ambiguous = report.edges.filter((edge) => edge.resolution.kind === "ambiguous").length;
  if (report.broken === 0 && ambiguous === 0) return null;
  return `⚠️  Link report: ${report.broken} broken symbol(s), ${ambiguous} ambiguous reference(s)${verbose ? "" : "; rerun with -lv for the full linker report"}`;
}

/** Formats the structured linker and semantic report for verbose CLI mode. */
export function formatVerboseLinkReport(report: LinkReportData): string {
  const resolvedEdges = report.edges.filter(
    (edge) => edge.resolution.kind === "resolved",
  );
  const missingEdges = report.edges.filter(
    (edge) => edge.resolution.kind === "missing",
  );
  const ambiguousEdges = report.edges.filter(
    (edge) => edge.resolution.kind === "ambiguous",
  );
  const outcomes = symbolOutcomes(report);
  const states = countBy(outcomes.map(([, result]) => result.state));
  const strategies = countBy(
    resolvedEdges.map((edge) => {
      if (edge.resolution.kind !== "resolved") {
        throw new Error("Resolved-edge filter invariant failed");
      }
      return edge.resolution.strategy;
    }),
  );

  const lines = [
    "\n🔎 Verbose linker report",
    `  Semantic bindings: ${report.semantic.inputDeclarations} input declarations, ${report.semantic.outputSymbols} output symbols, ${report.semantic.outputFacets} output facets`,
    `  Semantic changes: merges=${report.semantic.declarationGroupsMerged}, anonymous redirects=${report.semantic.anonymousSymbolsCanonicalized}, overloads=${report.semantic.overloadsRenamed}, keywords=${report.semantic.keywordRenames}, namespaces=${report.semantic.namespaceRenames}, dual facets=${report.semantic.dualFacetRenames}, globals=${report.semantic.globalDeclarationsHoisted}, augmentations suppressed=${report.semantic.externalAugmentationsSuppressed}`,
    `  Symbols: ${outcomes.length} total, ${report.valid} valid, ${report.broken} broken`,
    `  States: ${formatCounts(states) || "none"}`,
    `  Edges: ${report.edges.length} total, ${resolvedEdges.length} resolved, ${missingEdges.length} missing, ${ambiguousEdges.length} ambiguous`,
    `  Resolution strategies: ${formatCounts(strategies) || "none"}`,
  ];

  if (report.semantic.redirects.length > 0) {
    lines.push("  Semantic redirects:");
    for (const redirect of report.semantic.redirects) {
      lines.push(
        `  ↪ ${redirect.fromFQN} -> ${redirect.toFQN} [${redirect.reason}]`,
      );
    }
  }

  if (report.semantic.suppressedAugmentations.length > 0) {
    lines.push("  Suppressed external augmentations:");
    for (const augmentation of report.semantic.suppressedAugmentations) {
      lines.push(
        `  ⊘ ${augmentation.ownerFQN}: ${augmentation.moduleSpecifier} -> ${augmentation.canonicalTarget} [${augmentation.declarationKinds.join(", ")}]`,
      );
    }
  }

  if (report.semantic.diagnostics.length > 0) {
    lines.push("  Semantic diagnostics:");
    for (const diagnostic of report.semantic.diagnostics) {
      lines.push(
        `  ⚠ ${diagnostic.code} ${diagnostic.ownerFQN} [${diagnostic.action}]: ${diagnostic.message}`,
      );
    }
  }

  if (report.edges.length > 0) {
    lines.push("  Edges:");
    for (const edge of report.edges) {
      if (edge.resolution.kind === "resolved") {
        lines.push(
          `  ✓ ${edge.from} --${edge.writtenName}--> ${edge.resolution.fqn} [${edge.resolution.strategy}]`,
        );
      } else if (edge.resolution.kind === "missing") {
        lines.push(
          `  ✗ ${edge.from} --${edge.writtenName}--> ${edge.resolution.lookupFQN} [missing]`,
        );
      } else {
        lines.push(
          `  ? ${edge.from} --${edge.writtenName}--> ${edge.resolution.lookupFQN} [ambiguous: ${edge.resolution.candidates.join(", ")}]`,
        );
      }
    }
  }

  const failures = outcomes
    .map(([fqn, result]) => formatFailure(fqn, result))
    .filter((line): line is string => line !== null);
  if (failures.length > 0) {
    lines.push("  Broken symbols:", ...failures);
  }

  if (report.diagnostics.length > 0) {
    lines.push("  Checker fallbacks:");
    for (const diagnostic of report.diagnostics) {
      lines.push(
        `  ⚠ ${diagnostic.ownerFQN} --${diagnostic.writtenName}: ${diagnostic.message}`,
      );
    }
  }

  return lines.join("\n");
}
