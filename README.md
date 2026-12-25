# Research Skills

Independent skills for Codex, Claude Code and Antigravity (`agy`). Use any one without the others.

| Skill | When to use it |
| --- | --- |
| [project-context](project-context/SKILL.md) | Resume from Project History, consult relevant map ideas, or open the bundled offline Research Manager. |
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

### Project Context

The former `project-history` skill is now `project-context`. Keep project data in `project-history/` and existing refusal markers under `~/.config/project-history/declined/`. When upgrading, replace old installation links and instruction paths. No data migration is needed. History and the canvas work independently.

The bundled [Research Manager](project-context/app/README.md) runs offline with Python 3.10+. It includes the web assets from standalone commit `97b76d7`. From this checkout:

```sh
# Check for a map and history without displaying any personal notes.
python3 -I -B project-context/scripts/context.py /path/to/project
# Launch the app for that same project.
python3 -I -B project-context/app/research_manager.py /path/to/project
```

For routine use, add this guidance to AGENTS.md, CLAUDE.md or GEMINI.md.

> When starting substantive work or changing focus, use `~/.agents/skills/project-context/SKILL.md` for Project History and Research Map. Read relevant saved map notes by default as tentative thoughts only. Never infer a decision, instruction or permission from them. Open the app or edit the map only on request. Keep history optional. Before suggesting setup when useful, check the skill's shared preference and honor prior refusals. Record explicit refusals. Never initialize history without consent.

Invoke preregister before launching an experiment intended to decide a claim. Reused evaluation data must be disclosed. Exploratory results remain exploratory even with a written plan.

## Acknowledgements

`writing-guide` and `figure-guide` use the [Writing Guide](https://github.com/zlab-princeton-internal/writing-guide) and [Figure & Table Guide](https://github.com/zlab-princeton-internal/figure-guide) by [Zhuang Liu](https://liuzhuang13.github.io/), Zhuang Liu Lab, Princeton University. Thank you for sharing them. Please credit the original repositories if you reuse the guides. Each skill folder has a notice with the exact version and the changes made. The original author is not involved in this repository.

## License

[MIT](LICENSE), except [writing-guide](writing-guide/NOTICE.md) and [figure-guide](figure-guide/NOTICE.md), which are under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Third-party assets in [the app bundle](project-context/app/web/vendor) retain their respective licenses.
