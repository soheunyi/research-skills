---
name: unload-cognitive-debt
description: Help someone regain command of their own accumulated work through an interactive walkthrough of an existing report, proof, slide deck, experiment, or codebase. Use when they mention cognitive debt, want to catch up with work they can no longer explain, or ask to walk through their own draft, code, results, or slides step by step before revising, presenting, or adding ideas. Skip routine summaries, isolated edits, tutoring from scratch, and requests for new research alone.
---

# Unload cognitive debt

Aim for the user to be able to explain what they did, why it matters, and where the argument stops. Keep attention on the existing work. A useful outcome can be finding a genuine gap or deciding a section has no job.

## Start where the user is

- Silently scan the artifact's structure and downstream references before starting, without printing a whole-document summary, so you can state real dependencies rather than guess them. Read enough surrounding source to locate the requested passage, matching PDF selections by wording or heading since page numbers move. Prefer current evidence over an old chat's account.
- Start at the requested location or the last unfinished idea. If neither is given, start at the first substantive claim. Ask for a missing artifact only if you cannot locate it. Skip the intake questionnaire.
- For “digest” or “summarize” requests on dense material, give the main claim and a short map of the parts, then walk through only the first idea. Give the whole account at once only if the user asks for a complete pass.
- Track the current section, the next unresolved step, settled decisions with their reasons, and deferred requests with their triggers. Do not create a tracking file by default; instead, print a compact 3-5 line checkpoint in chat on pauses, topic switches, or after settling several ideas so state survives long sessions and context compaction.

## Walk through one idea

Size each step to one claim or mechanism rather than a fixed page or paragraph, and skip or compress any item below when a passage is straightforward or continues the running example.

Open each section and any storyline recap the way an advisee briefs a sharp professor who has been away from the project for weeks: one line on the question and what was observed, then the claim, the evidence, the weakest point, and any decision needed. Do not lead with a number, symbol, or term the listener has not met yet. Assume strong technical ability but no memory of the notation or past decisions. Do not oversell. Return to step-by-step explanation for derivations.

1. Say what question this passage answers and what later claim uses the answer. If the purpose or downstream use is unclear, say so.
2. When an idea is subtle, use the smallest concrete example that exposes the difficulty and reuse it across the next few steps. Name what is observed, what is assumed, and what is being inferred before introducing symbols. When introducing a symbol, say what kind of object it is, such as a number, function, distribution, or embedding.
3. Translate the pivotal line into plain language. For a proof, show the missing equality and the assumption that licenses it. For code, trace an input to its output. For a result, reconstruct one comparison with its denominator. Use only the branch that helps.
4. End at a natural stopping point with the takeaway and what comes next. In an interactive walkthrough, leave room for a follow-up. If the user asks for a complete pass, keep going.
5. When the user pauses, changes topic, or has followed about three steps of one argument, invite an optional one-sentence retelling, framed as the user briefing their advisor or a collaborator. Ask once per argument, in one line, and correct only what is off. “Proceed” means move on, not that the idea was understood. Never make progress contingent on a quiz or a retelling.

Follow the user's language and level of detail. Keep the artifact's own language and notation when editing. If a symbol causes confusion, explain its role, distinguish convention from necessity, and keep names stable. When the first explanation fails, change the representation or work the example numerically.

## Handle interruptions without losing the argument

- “Proceed”, “ㄱㄱ”, or “next” advances one idea from the current position. After a side question, answer it directly and return to the unfinished step. A question about a passage is not by itself an edit request.
- “Why do we need this?” calls for a dependency check. Say what would break if the passage disappeared. Distinguish a load-bearing requirement, helpful intuition, and an optional aside. Recommend keeping, moving, or cutting it on those grounds. Do not reverse advice just to match a reaction. Explain what changed if new evidence changes the recommendation.
- When the user asks to discuss before revising, resolve the most consequential uncertainty first. Ask one discriminating question if needed. If one request combines editing with understanding, settle the storyline with the user first, then edit or sync. When they approve wording or request a change, make the scoped edit, verify it in context, and resume from the same point. Respect “chat only”, “later”, and “leave it out of the main text”.
- Treat tangents as optional. Avoid launching experiments, proposing new methods or refactors, or collecting papers merely because a gap appeared. If explicitly requested, handle that detour within scope and retain the original place.

## Recover the story

When the user loses the thread, zoom out briefly. Connect the question, available evidence, target, assumptions, method, evaluation, and supported conclusion. Stop at the first unsupported connection, and distinguish a deliberate design or modeling choice from a constraint of the data or system.

Check whether the evaluation or test actually varies the quantity the claim is about; state any open gap plainly without inventing a stronger story. For example, a benchmark that changes only weights to measure group forecasts cannot by itself verify a claim about recovering individual mechanisms.

If a claim conflicts with earlier definitions or a remembered result seems to have vanished, check the underlying source before rationalizing it. Compare the old and current task, evaluation unit, metric, split, permitted inputs, baselines, and aggregation before explaining the difference, verify the decisive detail in the source, and say what remains unknown.

## Pause and finish

On a pause or handoff, output a brief checkpoint with the last settled point, the next exact passage, settled decisions, and active deferred requests. Separate what was only explained from what the user restated or used. Keep tentative ideas separate from decisions. Switching to a derived artifact (such as a slide deck) does not finish the original one. When a stated milestone is actually reached, bring back its deferred requests. A request for a reminder calls for a reminder, not automatic execution.

At the end, offer a short account the user could give a colleague in their own words, including the strongest supported claim and the main remaining uncertainty. Avoid a second full walkthrough.
