# Research Skills

Two independent Markdown skills for Codex and Claude Code.

| Skill | When to use it |
| --- | --- |
| [project-history](project-history/SKILL.md) | Recover earlier decisions, keep track of evidence and failed attempts, and record what changed in a research or software project. |
| [preregister](preregister/SKILL.md) | Before a claim-deciding experiment, freeze the data, model, metrics and decision rule. Report all outcomes against that rule. |

For example, preregister a model comparison before scoring. After the run, keep the protocol and results in the experiment directory. If the results change the research direction, write a short history entry explaining why and link back to them.

## Install

Clone this repository into a stable location. From the checkout root, run the following in Bash or Zsh. The commands leave existing installations untouched.

```sh
mkdir -p "$HOME/.agents/skills" "$HOME/.claude/skills"
for skill in project-history preregister; do
  for root in "$HOME/.agents/skills" "$HOME/.claude/skills"; do
    target="$root/$skill"
    if [ -e "$target" ] || [ -L "$target" ]; then
      echo "Already present, check $target"
    else
      ln -s "$PWD/$skill" "$target"
    fi
  done
done
```

Start a new session to pick up the skills. To update the installed files, run `git pull --ff-only` in this checkout. Review changes before using updated instructions.

## Use

Ask the agent to initialize project history in a chosen project. Decide whether that project's notes should stay local or be tracked. The default location is the project's own `project-history/` directory. Keep project notes and experimental data out of this skills checkout.

For routine use, add this guidance to AGENTS.md, CLAUDE.md or GEMINI.md as appropriate. Python 3 and Git (for Git projects) support the shared local preference check.

> On project or task changes, use `~/.agents/skills/project-history/SKILL.md` for an existing project history or explicit setup. The skill package itself is not a history. Without history, consider suggesting setup only when repeated experiments, consequential decisions or difficulty recalling past work make it useful. Before suggesting, follow the skill's preference check. Never ask again for a declined project. Record an explicit decline with the same helper. Never initialize without consent.

Invoke preregister before launching an experiment intended to decide a claim. Reused evaluation data must be disclosed. Exploratory results remain exploratory even with a written plan.
