# Research Skills

Independent Markdown skills for Codex, Claude Code and Antigravity (`agy`). Use any one without the others.

| Skill | When to use it |
| --- | --- |
| [project-history](project-history/SKILL.md) | Recover earlier decisions, keep track of evidence and failed attempts, and record what changed in a research or software project. |
| [preregister](preregister/SKILL.md) | Before a claim-deciding experiment, freeze the data, model, metrics and decision rule. Report all outcomes against that rule. |
| [unload-cognitive-debt](unload-cognitive-debt/SKILL.md) | Walk through your own report, proof, slides or code one idea at a time until you can explain it again. |
| [excerpt](excerpt/SKILL.md) | Get a verified, word-for-word passage from a source, with its exact location. |
| [writing-guide](writing-guide/SKILL.md) | Review a paper or report for story, claims, wordy or AI-sounding prose, citations and submission readiness. Guide by Zhuang Liu Lab. |
| [figure-guide](figure-guide/SKILL.md) | Design or check figures, diagrams, plots, tables and captions. Guide by Zhuang Liu Lab. |
| [minimal-recent-edit](minimal-recent-edit/SKILL.md) | Fix only grammar and broken flow in recently changed prose. |
| [ykwim](ykwim/SKILL.md) | Check that the agent's planned action matches what you meant. |

For example, preregister a model comparison before scoring. After the run, keep the protocol and results in the experiment directory. If the results change the research direction, write a short history entry explaining why and link back to them.

## Install

Clone this repository into a stable location. From the checkout root, run the following in Bash or Zsh. The commands link every skill and leave existing installations untouched. Codex and Antigravity read `~/.agents/skills`. Claude Code reads `~/.claude/skills`.

```sh
mkdir -p "$HOME/.agents/skills" "$HOME/.claude/skills"
for file in */SKILL.md; do
  skill="${file%/SKILL.md}"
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

## Acknowledgements

`writing-guide` and `figure-guide` use the [Writing Guide](https://github.com/zlab-princeton-internal/writing-guide) and [Figure & Table Guide](https://github.com/zlab-princeton-internal/figure-guide) by [Zhuang Liu](https://liuzhuang13.github.io/), Zhuang Liu Lab, Princeton University. Thank you for sharing them. Please credit the original repositories if you reuse the guides. Each skill folder has a notice with the exact version and the changes made. The original author is not involved in this repository.

## License

[MIT](LICENSE), except [writing-guide](writing-guide/NOTICE.md) and [figure-guide](figure-guide/NOTICE.md), which are under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
