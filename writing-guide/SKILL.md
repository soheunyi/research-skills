---
name: writing-guide
description: Review or revise research papers, reports and technical drafts against the Zhuang Liu Lab writing guide. Use for paper structure, story, contribution claims, wordy or AI-sounding prose, citations, LaTeX formatting, appendix and pre-submission checks. For figures, tables or captions use figure-guide. For grammar fixes limited to recent changes use minimal-recent-edit.
---

# Writing guide

Apply the [Writing Guide](references/guide.md) by [Zhuang Liu](https://liuzhuang13.github.io/) (Zhuang Liu Lab, Princeton University). The guide is theirs. This file only says how to use it. See [NOTICE](NOTICE.md) for source and license.

## Pick the rules

Read the sections that match the request, not the whole guide. Rule IDs are searchable, for example `L.6`.

- Unclear story, contribution or claim strength: General Principles (G), Structure (S)
- Wordy or AI-sounding prose: Language (L), then F.2 to F.4
- References: Citations (C)
- Page layout and appendix: Layout (LA), Appendix (AP)
- Before submission or release: LLM Use (LLM), Submission (SUB), Code Release (CR)
- Whole-paper check: every section, one at a time

## Apply them

- **Suggest by default.** The guide recommends that agents propose changes and the author decide (LLM.1). Edit files directly only when the user asks for edits.
- For each suggestion give the location, the current wording, the proposed wording and the rule ID. List the most important problems first. Skip text that already reads clearly.
- Preserve meaning, evidence, notation, citations and claim strength. Do not invent a result, reference or stronger benefit to satisfy a rule. Verify a reference at its source before calling it correct.
- The user's instructions, the venue's policy and the document's existing conventions override the guide. The guide itself invites authors to break its rules.
- The guide targets machine learning conference papers. For slides, notes or other fields, skip rules about page limits, reference counts and section order unless they fit.
