---
name: ykwim
description: >-
  Check that the action the agent plans to take matches what the user meant.
  Use for $ykwim, "ykwim?", "you know what I mean?", "do you follow?", or similar
  checks about how the agent will carry out a command, especially when it uses
  shorthand or refers to earlier context.
---

# ykwim

Make the intended action concrete enough that the user could spot a mismatch before the work happens.

1. **Resolve the command in context.** Read it alongside the relevant earlier messages, examples, and corrections. Identify what the user wants done, what it applies to, what result they expect, and which constraints would change the work. Use context to resolve shorthand and references. Carry forward earlier constraints that still apply.
2. **Say what you understood in terms of action.** Briefly name the action you would take and its scope or result. Include the assumption or constraint most likely to affect what you do. Keep the restatement short enough to check at a glance.
3. **Proceed or ask.** If the user asked you to act and the meaning is clear, proceed without requesting confirmation. If they only asked you to check your understanding or describe your intended action, give that check and stop. If context leaves two plausible readings that would materially change the work, name the difference and ask one focused question before taking the affected action. Continue any useful independent work.
4. **Check the action against the command.** If the user corrects your interpretation, apply the correction to the work. Before reporting completion, check the result against the inferred action and scope, including any requested limits.

## Examples

**Earlier context:** The user asked for small grammar and flow fixes to their recent edits.

**User:** “Do the same for the intro, ykwim?”

**Assistant:** “I’ll make small grammar and flow fixes to your recent edits in the introduction, keeping the claims and terminology as written.” Then edit and verify the changed lines.

**Earlier context:** The user has two revised figures, both discussed in the current chat.

**User:** “Swap in the new figure and recompile, ykwim?”

**Assistant:** “I’ll replace the figure in the manuscript and recompile. Which revision should I use, the one with the raw counts or the one with the normalized counts?”
