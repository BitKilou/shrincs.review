/**
 * Stage 3 & Stage 4: High-craft Draft PR, Grouped Decision Issue, and `review-dossier` branch renderers
 * (modeled on the `Rob1Ham/shrincs-bip` format, hard-gated by Protocol F5 sanitization & jargon linting).
 */
import { lintMirrorText, mirrorLabelsForFinding, sanitizeMirrorOutbound } from "../../../checker/src/mirror-docs.ts";
import type {
  ChangeNote,
  CombinedCompatibilityResult,
  EnrichedMirrorFinding,
  ProposalExplanation,
  ProposalPlan,
  TriageManifest,
  VerifiedProposal,
} from "./types.ts";

export interface PublishedPrLink {
  slug: string;
  branch: string;
  number: number;
  url: string;
  title: string;
  severity: string;
  findingIds: string[];
  testSummary: string;
}

export interface PublishedDecisionLink {
  slug: string;
  number: number;
  url: string;
  title: string;
  question: string;
  severity: string;
  findingIds: string[];
}

/** Render a dev-friendly Draft PR body matching the `Rob1Ham/shrincs-bip` standard. */
export function renderCuratedDraftPrBody(opts: {
  siteOrigin: string;
  mirrorRepo: string;
  sourceRepo: string;
  pinnedCommit: string;
  plan: ProposalPlan;
  findings: readonly EnrichedMirrorFinding[];
  changeNotes: readonly ChangeNote[];
  explanation?: ProposalExplanation;
  testCommand: string;
  testSummary: string;
  checksNote?: string;
  /** Pinned evidence-bundle commit and published file listing, when available. */
  evidence?: { ref: string; files?: readonly string[] } | null;
}): string {
  const origin = opts.siteOrigin.replace(/\/$/, "");
  const shortSha = opts.pinnedCommit.slice(0, 12);
  const noComments = (s: string) => s.replace(/<!--/g, "&lt;!--").replace(/-->/g, "--&gt;");
  const hasReviewNeeded = opts.findings.some((f) => f.reviewNeeded);
  const evidenceLinks = opts.findings
    .map(
      (f) =>
        `[${f.findingId}](${origin}/findings/${f.findingId}/) (${f.severity}${f.reviewNeeded ? ", review-needed" : ""}, ${f.supportingReviews} review${f.supportingReviews === 1 ? "" : "s"})`,
    )
    .join(" · ");

  const plainEnglish = (opts.explanation?.plainEnglishSummary || opts.plan.plainEnglishOverview || "").trim();
  const triggeringCode = (opts.explanation?.triggeringCode || opts.plan.triggeringChanges || "").trim();
  const thoughtProcess = (opts.explanation?.thoughtProcess || opts.plan.thoughtProcess || "").trim();
  const tradeoffs = (opts.explanation?.tradeoffs || opts.plan.tradeoffs || "").trim();

  const lines: string[] = [
    ...(hasReviewNeeded
      ? [
          "> **Review needed:** One or more findings in this draft proposal are still awaiting final confirmation, maintainer decision, or formal prover verification on shrincs.review. Shared with the `review-needed` label so maintainers have the full picture.",
          "",
        ]
      : []),
    `**${noComments(opts.plan.question)}** ${noComments(opts.plan.summary)}`,
    ...(plainEnglish ? ["", "## What this PR proposes (plain English)", "", noComments(plainEnglish)] : []),
    ...(triggeringCode ? ["", "## What in the proposal causes this", "", noComments(triggeringCode)] : []),
    ...(thoughtProcess ? ["", "## Thought process & analysis", "", noComments(thoughtProcess)] : []),
    ...(tradeoffs ? ["", "## Tradeoffs & alternatives", "", noComments(tradeoffs)] : []),
    "",
    "## Evidence and scope",
    "",
    evidenceLinks || opts.plan.findingIds.map((id) => `[${id}](${origin}/findings/${id}/)`).join(" · "),
    "",
  ];

  for (const f of opts.findings) {
    const statusNote = f.reviewNeeded ? ` — _review-needed: ${f.reviewNeededReason ?? "awaiting final review"}_` : "";
    lines.push(`- **${f.findingId}** (${f.severity}): ${f.title}${statusNote}`);
  }

  if (opts.changeNotes.length > 0) {
    lines.push("", "## Changes and sources", "", "| Proposed file | Reason and source |", "| --- | --- |");
    for (const note of opts.changeNotes) {
      const refs = note.findingIds.map((id) => `[${id}](${origin}/findings/${id}/)`).join(" · ");
      const fileLink = `[${note.file}](https://github.com/${opts.mirrorRepo}/blob/proposal/${opts.plan.slug}/${note.file})`;
      lines.push(`| ${fileLink} | ${note.reason}${refs ? ` ${refs}.` : ""} |`);
    }
  }

  if (opts.evidence) {
    const cleanSlug = opts.plan.slug.replace(/[^a-z0-9-]/gi, "-");
    const base = `https://github.com/${opts.mirrorRepo}/blob/${opts.evidence.ref}/review/evidence/${cleanSlug}`;
    lines.push(
      "",
      "## Evidence bundle",
      "",
      `- [Changes and sources](${base}/changes.md)`,
      `- [Recorded evidence](${base}/evidence.md)`,
      `- [Reproduction steps](${base}/reproduction.md)`,
      `- [Validation](${base}/validation.md)`,
    );
  }

  lines.push(
    "",
    "## Checks",
    "",
    ...(opts.checksNote ? [opts.checksNote, ""] : []),
    `- Verified in an isolated zero-secret checkout against \`${opts.sourceRepo}\` pinned commit \`${shortSha}\`.`,
    `- ${opts.testSummary}`,
    `- Passed mechanical diff bounds & secret scan checks.`,
    "",
    "---",
    "",
    "### Maintainer feedback",
    "",
    "AI-assisted draft proposal targeting the frozen pinned base commit. Add a label (`useful`, `already-fixed`, `intended-behavior`, `not-useful`, `invalid`, `severity-too-high`) or leave a short comment — upstream maintainers have final say here.",
    "",
    `<!-- shrincs-finding-ids: ${opts.plan.findingIds.join(", ")} -->`,
    ...(opts.plan.findingIds[0] ? [`<!-- shrincs-finding-id: ${opts.plan.findingIds[0]} -->`] : []),
    `<!-- shrincs-proposal-slug: proposal/${opts.plan.slug} -->`,
  );

  return sanitizeMirrorOutbound(lines.join("\n"));
}

const RICH_SECTION_HEADINGS = new Set([
  "## What this PR proposes (plain English)",
  "## Plain-English overview",
  "## What in the proposal causes this",
  "## Thought process & analysis",
  "## Tradeoffs & alternatives",
  "## Tradeoffs & options to weigh",
]);

/**
 * Strip any previously-injected rich explanation sections from an existing mirror PR/issue body
 * and insert fresh sections immediately before the anchor heading (`## Evidence and scope` for PRs,
 * `## Why this is an issue instead of a PR` for Decision Issues), preserving all links, checks,
 * and `<!-- shrincs-* -->` machine markers intact.
 */
export function injectRichSectionsIntoBody(opts: {
  existingBody: string;
  kind: "pr" | "decision";
  explanation: ProposalExplanation;
}): string {
  const noComments = (s: string) => s.replace(/<!--/g, "&lt;!--").replace(/-->/g, "--&gt;").trim();
  const normalized = opts.existingBody.replace(/\r\n?/g, "\n");

  // Remove any previously injected rich sections so re-runs are completely idempotent.
  const rawLines = normalized.split("\n");
  const kept: string[] = [];
  let skipping = false;
  for (const line of rawLines) {
    if (line.startsWith("## ") || line.startsWith("---")) {
      if (RICH_SECTION_HEADINGS.has(line.trim())) {
        skipping = true;
        continue;
      }
      skipping = false;
    }
    if (!skipping) kept.push(line);
  }
  const cleaned = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();

  const block: string[] = [];
  const plain = noComments(opts.explanation.plainEnglishSummary ?? "");
  const trig = noComments(opts.explanation.triggeringCode ?? "");
  const thought = noComments(opts.explanation.thoughtProcess ?? "");
  const trade = noComments(opts.explanation.tradeoffs ?? "");

  if (plain) {
    block.push(opts.kind === "pr" ? "## What this PR proposes (plain English)" : "## Plain-English overview", "", plain, "");
  }
  if (trig) {
    block.push("## What in the proposal causes this", "", trig, "");
  }
  if (thought) {
    block.push("## Thought process & analysis", "", thought, "");
  }
  if (trade) {
    block.push(opts.kind === "pr" ? "## Tradeoffs & alternatives" : "## Tradeoffs & options to weigh", "", trade, "");
  }
  if (block.length === 0) return sanitizeMirrorOutbound(cleaned);

  const inserted = block.join("\n").trim();
  const anchors =
    opts.kind === "pr"
      ? ["\n## Evidence and scope", "\n## Changes and sources", "\n## Checks", "\n<!-- shrincs-"]
      : ["\n## Why this is an issue instead of a PR", "\n## Grouped findings", "\n## How to respond", "\n<!-- shrincs-"];

  for (const anchor of anchors) {
    const idx = cleaned.indexOf(anchor);
    if (idx >= 0) {
      const merged = `${cleaned.slice(0, idx).trimEnd()}\n\n${inserted}\n\n${cleaned.slice(idx + 1).trimStart()}`;
      return sanitizeMirrorOutbound(merged);
    }
  }
  return sanitizeMirrorOutbound(`${cleaned}\n\n${inserted}`);
}

/** Render a grouped Design-Decision Issue (Bucket B, like `Rob1Ham/shrincs-bip` issues `#17-#21`). */
export function renderGroupedDecisionIssue(opts: {
  siteOrigin: string;
  sourceRepo: string;
  pinnedCommit: string;
  plan: ProposalPlan;
  findings: readonly EnrichedMirrorFinding[];
}): { title: string; body: string; labels: string[] } {
  const origin = opts.siteOrigin.replace(/\/$/, "");
  const shortSha = opts.pinnedCommit.slice(0, 12);
  const rawTitle = opts.plan.title.replace(/\r\n?/g, "\n").replace(/\n+/g, " ").replace(/<!--/g, "&lt;!--").replace(/-->/g, "--&gt;").trim();
  const title = (() => {
    const direct = sanitizeMirrorOutbound(rawTitle);
    if (direct.length <= 180) return direct;
    let lo = 0;
    let hi = Math.min(rawTitle.length, 180);
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (sanitizeMirrorOutbound(rawTitle.slice(0, mid)).length <= 180) lo = mid;
      else hi = mid - 1;
    }
    return sanitizeMirrorOutbound(rawTitle.slice(0, lo));
  })();
  const noComments = (s: string) => s.replace(/<!--/g, "&lt;!--").replace(/-->/g, "--&gt;");

  const plainEnglish = (opts.plan.plainEnglishOverview || "").trim();
  const triggeringChanges = (opts.plan.triggeringChanges || "").trim();
  const thoughtProcess = (opts.plan.thoughtProcess || "").trim();
  const tradeoffs = (opts.plan.tradeoffs || "").trim();

  const hasReviewNeeded = opts.findings.some((f) => f.reviewNeeded);
  const lines: string[] = [
    ...(hasReviewNeeded
      ? [
          "> **Review needed:** One or more findings in this issue are still awaiting final confirmation, maintainer decision, or formal prover verification on shrincs.review. Shared with the `review-needed` label so maintainers have the full picture.",
          "",
        ]
      : []),
    `**${noComments(opts.plan.question)}**`,
    "",
    noComments(opts.plan.summary),
    "",
    `> **Grouped design question from [shrincs.review](${origin}/findings/)** · Highest severity: **${opts.plan.severity}** · Pinned commit: \`${shortSha}\` (\`${opts.sourceRepo}\`)`,
    ...(plainEnglish ? ["", "## Plain-English overview", "", noComments(plainEnglish)] : []),
    ...(triggeringChanges ? ["", "## What in the proposal causes this", "", noComments(triggeringChanges)] : []),
    ...(thoughtProcess ? ["", "## Thought process & analysis", "", noComments(thoughtProcess)] : []),
    ...(tradeoffs ? ["", "## Tradeoffs & options to weigh", "", noComments(tradeoffs)] : []),
    "",
    "## Why this is an issue instead of a PR",
    "",
    noComments(opts.plan.rationale || "Addressing these findings requires an upstream maintainer design choice before proposing a code or specification patch."),
    "",
    "## Grouped findings",
    "",
    "| Finding | Severity | Summary |",
    "| --- | --- | --- |",
  ];

  for (const f of opts.findings) {
    const cleanTitle = noComments(f.title.replace(/\|/g, "\\|"));
    const statusTag = f.reviewNeeded ? ` _(review-needed: ${f.reviewNeededReason ?? "awaiting final review"})_` : "";
    lines.push(`| [${f.findingId}](${origin}/findings/${f.findingId}/) | ${f.severity} | ${cleanTitle}${statusTag} |`);
  }

  lines.push(
    "",
    "## How to respond",
    "",
    "A short comment naming your preferred direction (or labeling `intended-behavior`, `useful`, `already-fixed`, or `invalid`) is all that's needed — once decided, we can generate a clean verified PR or close this out.",
    "",
    `<!-- shrincs-finding-ids: ${opts.plan.findingIds.join(", ")} -->`,
    ...(opts.plan.findingIds[0] ? [`<!-- shrincs-finding-id: ${opts.plan.findingIds[0]} -->`] : []),
    `<!-- shrincs-proposal-slug: decision/${opts.plan.slug} -->`,
  );

  const body = sanitizeMirrorOutbound(lines.join("\n"));
  const baseLabels = mirrorLabelsForFinding({
    severity: opts.plan.severity,
    findingType: opts.plan.findingType,
    kind: "issue",
    reviewNeeded: hasReviewNeeded,
  });
  const labels = [
    ...new Set([
      ...baseLabels.filter((l) => l.startsWith("severity: ")),
      "type: design-decision",
      ...(hasReviewNeeded ? ["review-needed"] : []),
    ]),
  ];

  const lint = [...lintMirrorText(title), ...lintMirrorText(body)];
  if (lint.length > 0) {
    throw new Error(`Decision issue failed F5/jargon lint (${opts.plan.slug}): ${lint.map((i) => i.rule).join(",")}`);
  }
  return { title, body, labels };
}

export interface EvidenceBundleProposalInput {
  plan: ProposalPlan;
  findings: readonly EnrichedMirrorFinding[];
  changeNotes: readonly ChangeNote[];
  filesChanged?: readonly string[];
  testCommand?: string;
  testSummary?: string;
  checksNote?: string;
}

function evidenceSlug(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "proposal";
}

/**
 * Render the per-proposal evidence bundle published at a pinned commit (`review/evidence/<slug>/...`).
 * Every file is outbound-sanitized; PR/decision links point at the pinned commit instead of a moving branch.
 */
export function renderReviewEvidenceBundle(opts: {
  siteOrigin: string;
  sourceRepo: string;
  pinnedCommit: string;
  generatedAt: string;
  proposals: readonly EvidenceBundleProposalInput[];
}): Record<string, string> {
  const origin = opts.siteOrigin.replace(/\/$/, "");
  const files: Record<string, string> = {};
  const index: string[] = [
    "# Review evidence bundle",
    "",
    `Source: \`${opts.sourceRepo}\` · Pinned commit: \`${opts.pinnedCommit.slice(0, 12)}\` · Generated: \`${opts.generatedAt}\``,
    "",
    "| Proposal | Changes | Evidence | Reproduction | Validation |",
    "| --- | --- | --- | --- | --- |",
  ];

  for (const proposal of opts.proposals) {
    const slug = evidenceSlug(proposal.plan.slug);
    const dir = `review/evidence/${slug}`;
    index.push(
      `| ${proposal.plan.title.replace(/\|/g, "\\|")} | [changes](<./${slug}/changes.md>) | [evidence](<./${slug}/evidence.md>) | [reproduction](<./${slug}/reproduction.md>) | [validation](<./${slug}/validation.md>) |`,
    );

    const changes: string[] = [
      `# Changes and sources — ${proposal.plan.title}`,
      "",
      proposal.plan.summary,
      "",
      proposal.changeNotes.length === 0
        ? "_No file-level change notes were recorded for this proposal._"
        : [
            "| File | Reason | Findings |",
            "| --- | --- | --- |",
            ...proposal.changeNotes.map(
              (note) =>
                `| \`${note.file.replace(/\|/g, "\\|")}\` | ${note.reason.replace(/\|/g, "\\|")} | ${
                  note.findingIds.map((id) => `[${id}](${origin}/findings/${id}/)`).join(" · ") || "—"
                } |`,
            ),
          ].join("\n"),
    ];

    const evidenceLines: string[] = [
      `# Recorded evidence — ${proposal.plan.title}`,
      "",
      `Question: ${proposal.plan.question}`,
      "",
    ];
    for (const f of proposal.findings) {
      evidenceLines.push(
        `## ${f.findingId} — ${f.title}`,
        "",
        `- Severity: **${f.severity}** · Reviews: ${f.supportingReviews}${f.reviewNeeded ? " · review-needed" : ""}`,
        `- Full record: [${f.findingId}](${origin}/findings/${f.findingId}/)`,
        "",
        f.summary.trim(),
      );
      if (f.theIssue?.trim()) evidenceLines.push("", "### What is happening", "", f.theIssue.trim());
      if (f.doesItMatter?.trim()) evidenceLines.push("", "### Why it matters", "", f.doesItMatter.trim());
      evidenceLines.push("");
    }

    const reproduction: string[] = [
      `# Reproduction — ${proposal.plan.title}`,
      "",
      `Pinned source commit: \`${opts.pinnedCommit}\` (\`${opts.sourceRepo}\`).`,
      "",
    ];
    if (proposal.filesChanged && proposal.filesChanged.length > 0) {
      reproduction.push("## Files changed", "", ...proposal.filesChanged.map((f) => `- \`${f}\``), "");
    }
    const paths = proposal.findings.flatMap((f) => f.pinnedPaths.map((p) => ({ ...p, findingId: f.findingId })));
    if (paths.length > 0) {
      reproduction.push("## Cited source locations", "");
      for (const p of paths) {
        reproduction.push(`- \`${p.path}${p.lines ? `:${p.lines}` : ""}\`${p.symbol ? ` (\`${p.symbol}\`)` : ""} — ${p.findingId}`);
      }
      reproduction.push("");
    }
    for (const f of proposal.findings) {
      if (f.whatWouldFixIt?.trim()) {
        reproduction.push(`## Suggested fix for ${f.findingId}`, "", f.whatWouldFixIt.trim(), "");
      }
    }

    const validation: string[] = [
      `# Validation — ${proposal.plan.title}`,
      "",
      ...(proposal.checksNote ? [proposal.checksNote, ""] : []),
      proposal.testCommand ? `- Command: \`${proposal.testCommand}\`` : "- Command: not run (pre-publication preview)",
      proposal.testSummary ? `- Result: ${proposal.testSummary}` : "- Result: recorded at publication time",
      "",
    ];

    files[`${dir}/changes.md`] = sanitizeMirrorOutbound(changes.join("\n"));
    files[`${dir}/evidence.md`] = sanitizeMirrorOutbound(evidenceLines.join("\n"));
    files[`${dir}/reproduction.md`] = sanitizeMirrorOutbound(reproduction.join("\n"));
    files[`${dir}/validation.md`] = sanitizeMirrorOutbound(validation.join("\n"));
  }

  files["review/evidence/README.md"] = sanitizeMirrorOutbound(index.join("\n"));
  return files;
}

/** Generate the 4 clean dossier files for the mirror's dedicated `review-dossier` branch (never touching `main`). */
export function renderReviewDossierFiles(opts: {
  siteOrigin: string;
  manifest: TriageManifest;
  publishedPrs: readonly PublishedPrLink[];
  publishedDecisions: readonly PublishedDecisionLink[];
  verifiedProposals: readonly VerifiedProposal[];
  combinedCheck: CombinedCompatibilityResult;
}): Record<string, string> {
  const origin = opts.siteOrigin.replace(/\/$/, "");
  const shortSha = opts.manifest.pinnedCommit.slice(0, 12);

  const readme: string[] = [
    `# Independent Review Dossier — \`${opts.manifest.sourceRepo}\``,
    "",
    `Pinned base commit: \`${shortSha}\` · Generated: \`${opts.manifest.generatedAt}\` · Source: [shrincs.review](${origin}/findings/)`,
    "",
    `This branch (\`review-dossier\`) records how **${opts.manifest.screened.length}** confirmed findings were consolidated into **${opts.publishedPrs.length}** verified Draft PRs and **${opts.publishedDecisions.length}** grouped design-decision issues, leaving \`main\` byte-for-byte identical to the pinned commit.`,
    "",
    "## Verified Draft PRs",
    "",
    opts.publishedPrs.length === 0
      ? "_No Draft PRs opened in this cycle._"
      : [
          "| PR | Branch | Severity | Findings | Summary |",
          "| --- | --- | --- | --- | --- |",
          ...opts.publishedPrs.map(
            (p) =>
              `| [#${p.number}](${p.url}) | \`${p.branch}\` | ${p.severity} | ${p.findingIds.map((id) => `[${id}](${origin}/findings/${id}/)`).join(", ")} | ${p.title.replace(/\|/g, "\\|")} |`,
          ),
        ].join("\n"),
    "",
    "## Grouped Design-Decision Issues",
    "",
    opts.publishedDecisions.length === 0
      ? "_No grouped decision issues opened in this cycle._"
      : [
          "| Issue | Severity | Findings | Decision needed |",
          "| --- | --- | --- | --- |",
          ...opts.publishedDecisions.map(
            (d) =>
              `| [#${d.number}](${d.url}) | ${d.severity} | ${d.findingIds.map((id) => `[${id}](${origin}/findings/${id}/)`).join(", ")} | ${d.question.replace(/\|/g, "\\|")} |`,
          ),
        ].join("\n"),
    "",
    "## Dossier Index",
    "",
    "- [decisions.md](decisions.md) — Disposition of every consolidated proposal and decision group",
    "- [screening.tsv](screening.tsv) — Machine-readable screening table covering 100% of screened findings",
    "- [validation.md](validation.md) — Test commands, pass counts, and 3-way combined compatibility check",
    "",
  ];

  const decisions: string[] = [
    `# Proposal & Decision Index — \`${opts.manifest.sourceRepo}\``,
    "",
    "| Bucket | Slug | Severity | Findings | Title / Question | Rationale |",
    "| --- | --- | --- | --- | --- | --- |",
    ...opts.manifest.proposals.map(
      (p) =>
        `| \`${p.bucket}\` | \`${p.slug}\` | ${p.severity} | ${p.findingIds.join(", ")} | ${p.title.replace(/\|/g, "\\|")} | ${p.rationale.replace(/\|/g, "\\|")} |`,
    ),
    "",
  ];

  const screening: string[] = [
    "finding_id\tseverity\tfinding_type\tbucket\tproposal_slug\treason",
    ...opts.manifest.screened.map((s) =>
      [s.findingId, s.severity, s.findingType, s.bucket, s.proposalSlug ?? "", s.reason.replace(/\s+/g, " ")].join("\t"),
    ),
    "",
  ];

  const validation: string[] = [
    `# Verification & Combined Compatibility — \`${opts.manifest.sourceRepo}\``,
    "",
    `Pinned commit: \`${opts.manifest.pinnedCommit}\``,
    "",
    "## Per-Proposal Sandbox Checks",
    "",
    opts.verifiedProposals.length === 0
      ? "_No sandboxed proposals verified in this cycle._"
      : [
          "| Branch | Files changed | Lines (+/-) | Command | Result |",
          "| --- | --- | --- | --- | --- |",
          ...opts.verifiedProposals.map(
            (v) => `| \`${v.branch}\` | ${v.filesChanged.length} | +${v.addedLines}/-${v.removedLines} | \`${v.testCommand}\` | ${v.testPassed ? "PASS" : "FAIL"} |`,
          ),
        ].join("\n"),
    "",
    "## 3-Way Combined Merge Check",
    "",
    `- Status: **${opts.combinedCheck.cleanMerge ? "CLEAN" : "CONFLICTS DETECTED"}**`,
    `- Detail: ${opts.combinedCheck.detail}`,
    ...(opts.combinedCheck.changedFiles.length > 0
      ? [`- Combined changed files (${opts.combinedCheck.changedFiles.length}): ${opts.combinedCheck.changedFiles.map((f) => `\`${f}\``).join(", ")}`]
      : []),
    "",
  ];

  return {
    "review/README.md": sanitizeMirrorOutbound(readme.join("\n")),
    "review/decisions.md": sanitizeMirrorOutbound(decisions.join("\n")),
    "review/screening.tsv": sanitizeMirrorOutbound(screening.join("\n")),
    "review/validation.md": sanitizeMirrorOutbound(validation.join("\n")),
  };
}
