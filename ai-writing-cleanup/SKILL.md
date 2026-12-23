---
name: ai-writing-cleanup
description: "Review or rewrite AI-written prose in slides, research drafts, and technical explanations. Use for writing cleanup, especially abstract labels, unclear method comparisons, defensive filler, and redundant caveats. Preserve the meaning, evidence, notation, and intended format."
---

# AI Writing Cleanup

Make the point understandable on first reading. Work within the user's scaffold, audience, voice, notation, and sources.

## Concrete sentences

- State the main point directly. Name the actor, action, and object: what is observed, computed, minimized, held fixed, or updated?
- Don't simply list up the things; focus on presenting a clear story.
- Replace abstract descriptions with the actual operation. Labels such as "Optimization," "Framework," "Flexibility," and "More expressive" need a sentence explaining the calculation or change.
- Compare methods with parallel sentences: "A computes X. B computes Y." Compare the same operation so the difference is visible.
- Connect a claimed benefit to its mechanism when the source supports it. Name the computation avoided or quantity controlled instead of adding "more efficient," "scalable," or "better."
- Use the actual mathematical objects and symbols. Define their roles and keep prose consistent with equations. For example, write the input measure used in teacher forcing rather than "use the observed cloud."


## Defensive filler

Read a candidate sentence with its surrounding claim and equations. Ask what information would disappear if it were deleted.

- **Remove** a repeated condition, a denial of an unclaimed stronger result, or generic caution with no concrete consequence.
- **Merge** an essential qualifier into the claim it qualifies.
- **Keep** an otherwise missing assumption, quantifier, implication direction, identification condition, evidence boundary, or user-requested limitation.

Phrases such as "does not imply," "not automatically," "we are not claiming," and "this is only" are review candidates, not automatic deletion rules. A limitation can directly answer the user's question. State a necessary condition once with its claim and cut warnings that only repeat it.

Do not compensate for cuts by adding replacement warnings, a new limitations section, or a defensive explanation of the edits.

## Slide wording

- Choose one main point per slide and name it directly in the title. Use a direct topic title for a definition or setup.
- Write the few concrete lines needed to explain that point, usually two or three short lines before supporting mathematics.
- Use parallel wording for comparisons. Make the change visible in the title and first body lines.
- Retain required mathematical content; do not discard an assumption or derivation merely to meet a word count.

## Meaning and evidence

Preserve the strength and attribution of claims. For paper comparisons, inspect the primary source before rewriting its claims. Keep the authors' results distinct from additional derivations and retain citations in the document's existing format.

Do not replace a requested technical term with an imprecise synonym or invent a stronger advantage to make a heading impressive. Check a source when it decides whether a condition is necessary; flag the uncertainty if it cannot be resolved.

## Review and editing

For review-only requests, give actionable candidates with the location, exact wording, proposed removal or replacement, and a short reason. Use source lines or slide titles. Do not enumerate every sentence retained.

For rewriting or cleanup requests, apply the clear edits directly. Preserve the surrounding structure and follow the file's existing compilation or verification workflow. Do not add a new confirmation step for ordinary edits.

Re-read the result as an audience member: "What, concretely, does this mean or do?" Rewrite sentences that leave this unanswered, then check for missing conditions and broken transitions.

## Calibration examples

**Make the operation visible.**

Before: "Optimization: replace unrolling the inner JKO optimizer with alternating updates of the energy parameters and map parameters."

After:

> **iJKOnet avoids differentiating through the JKO solver.**
>
> JKOnet solves a JKO step and backpropagates through that computation.
> iJKOnet alternates transport-map updates and energy updates.

**Remove a redundant warning.**

Before: "If the fitted gap is zero, the observed decision is optimal for the fitted objective. Minimizing a positive gap alone does not imply this optimality."

After: "If the fitted gap is zero, the observed decision is optimal for the fitted objective."

**Merge a necessary condition.**

Before: "A stationary point is the unique global minimizer. Here the objective is differentiable and strongly convex."

After: "For a differentiable, strongly convex objective, a stationary point is its unique global minimizer."

**Keep a relevant limitation.**

If the user asks about statistical consistency, "The theorem bounds population error under an exact inner solve; it does not bound finite-sample error" supplies the requested scope. Retain it unless that scope is already explicit nearby.
