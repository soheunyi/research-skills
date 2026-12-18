---
name: preregister
description: Write a short pre-registration note before running an experiment whose result will decide a claim (beats a baseline, a method works, a confirmation run on new data or splits). Fix the data, model config, metrics and decision rule before any result exists, then report against that rule. Not for smoke tests, debugging or open-ended exploration.
---

# Pre-register before a deciding run

Use this when the result will support or reject a claim, especially after earlier rounds of tuning on other data, so the evaluation stays honest. Skip it for smoke tests, debugging and exploratory runs. Never present an exploratory run as confirmatory.

## Before launching

1. **Check that the evaluation data is untouched.** No model under comparison has been scored on it. If something has been, say so and label the run exploratory.
2. **Write the note**: about 10–20 lines, saved next to where the results will go (for example `<results dir>/<batch>_preregistration.md`). Title it "written before any result". It contains:
   - **Data**: exact splits or files, seeds and counts, and the statement "no model has been scored on these".
   - **Model**: the primary method with its full frozen config (flags, seeds, steps, inputs), plus any secondary methods. Say which one is primary.
   - **Why these choices**: one line for each choice that was made on earlier data, naming that data.
   - **Baselines**: the methods compared against.
   - **Metrics**: precise definitions, with formulas where they are short.
   - **Decision rule**: thresholds that define "beats", "tie" and "loses" (for example paired $t < -2$ over splits). State which comparisons must all pass for the claim to hold.
   - **Reporting**: what is reported (for example the new batch alone, and pooled with earlier batches).
3. **Make the note verifiable.** Commit it, or record its timestamp, before the run starts, where the project's git rules allow. Write the summary or analysis script before the results arrive, if you can.
4. **Freeze the config.** Launch exactly what the note says. If a crash fix is needed, change only the crash, not model behaviour, and add a dated "Deviations" line to the note.

## After the results arrive

- Report against the rule as written, including every comparison that fails or ties. Lead with the verdict.
- Don't change metrics, thresholds, subsets or the primary method after seeing results. Anything extra is labeled **exploratory**.
- Never re-score the same evaluation data with a revised model and call it confirmatory. A revised model needs new untouched data and a new note.
