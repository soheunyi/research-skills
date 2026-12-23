---
name: minimal-recent-edit
description: Make minimal grammar and substantive flow corrections to recently changed prose while preserving its story, meaning, and existing edits. Use when asked to lightly edit or proofread recent changes, especially a Git diff.
---

# Minimal Recent Edit

Review recent changes first, then make only the smallest edits needed to correct grammatical errors or substantive problems in the flow of ideas.

## Find the scope

- If the user designates files, inspect their current contents and available recent changes. Honor any specified revision or comparison; otherwise use the working-tree changes, including staged and unstaged changes, when available. Read surrounding context only as needed to understand the changes.
- If no files are designated, inspect the Git diff, including staged and unstaged changes, to identify the changed prose and its context. Account for relevant untracked files without treating them as tracked diffs.
- If the requested recent changes cannot be identified, state what is missing and ask for the files or comparison rather than guessing from unrelated history. If the working tree is clean, name the latest commit that changed prose and ask whether to use it. A clean diff alone does not authorize editing the whole project.

## Edit

- Limit corrections to genuine grammatical errors and substantive flow problems, such as a confusing transition or a broken logical connection. Leave stylistic preferences, optional rewording, and cosmetic polish alone. If the user also asks to remove AI-sounding prose, fix only clear cases in the changed text, such as filler, vague labels, and repeated caveats, and leave sentences that already read clearly.
- Do not introduce defensive claims, unnecessary caveats, or hedging. Preserve qualifications that are needed for accuracy or already present.
- Preserve the author's story, structure, voice, meaning, terminology, and existing modifications. Do not substantially rewrite the changed story or undo another person's edits. Make the smallest local change that resolves each issue.
- If a flow problem needs a substantial rewrite or its intended meaning is unclear, identify it and ask for direction instead of inventing content or changing the story.
- Recheck the resulting diff against the starting state. Report the corrections briefly, or say when no changes were needed. Respect a request for review or suggestions without applying edits.
