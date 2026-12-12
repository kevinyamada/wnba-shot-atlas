# Does scouting the defense help predict where a team will shoot?

[Replay a game](https://kevinyamada.github.io/wnba-shot-atlas/scout/?season=2026) · [Game data](../../explore/data/scout-replay.json) · [Forecast code](scout_replay.py) · [Independent recount](verify_scout_replay.py)

Choose 2025 or 2026 in Opponent scout, then open **What did we expect before each game?** Select a meeting to compare the prediction with the actual shots. The main season view stays separate.

For each team, pick the one court area where its share of shots is expected to exceed the WNBA average by the most. A call counts as a hit if that team actually shoots from the chosen area more often than the league did before that game. Several areas can beat the average in one game. This checks a scouting priority, not whether the area ranked first in total attempts.

## What the test found

| Regular season | Games | Offense alone | Offense and defense | Different calls |
| --- | ---: | ---: | ---: | ---: |
| 2025 | 252 | 384 of 504 | 386 of 504 | 70 |
| 2026 | 289 | 418 of 578 | 434 of 578 | 140 |
| Both | 541 | 802 of 1,082 | 820 of 1,082 | 210 |

Adding the defense raised the hit rate from 74.1% to 75.8%. The gain was 1.7 percentage points, with a 95% interval from −0.4 to +3.5. There is room for a tie. The two forecasts chose different areas 210 times. Among those calls, the offense model had 117 hits and the matchup model had 135.

The defense helped a little when estimating the exact share of shots in all five areas. Mean absolute error fell from 5.58 to 5.37 percentage points. The estimated reduction was 0.21 percentage points, with a 95% interval of 0.15 to 0.26. This is a secondary measure. An improvement in the share estimate can leave the choice of area unchanged.

## A game to try

Select Toronto against Chicago on May 27, 2026. Chicago had played six games and Toronto seven. Chicago's own history pointed to shots from 4 to 10 feet. Toronto had allowed 40.8% of shots within four feet. Including that information shifted the pick to the basket. Chicago took 28 of 75 shots there (37.3%), above the previous league share of 30.0%. This example illustrates how a call changes. The table includes all eligible games, including misses.

## How to reproduce it

1. Use the repository's pinned wehoop ESPN shot, schedule and team box files. Build the Atlas shot tables following the [data instructions](README.md). Run the two commands below from the repository root.
2. The model uses the 2013 to 2024 regular seasons for fitting, beginning with the current three point line. It learns from 2,048 games. Each season starts with empty histories. Only games on earlier dates enter a forecast. Earlier meetings count. Both teams must have at least five previous games. The test includes 541 of 616 games in 2025 and 2026. The other 75 fell before both teams qualified.
3. For each of five areas, divide attempts there by all field goal attempts. Shots from the other half and unknown locations stay in the denominator. Within each season, let L be the league share, O the offense's share and D the share allowed by the opposing defense. Fit least squares separately for each area to forecast the game's share. The two models use L + a(O − L) and L + b(O − L) + c(D − L). Each team in each game gets one vote. The five shares are separate estimates and need not add to 100%. Select the largest forecast minus L. Ties use the published court area order.
4. Freeze all 15 coefficients before evaluating 2025 and 2026. Each new game updates the histories for later dates. The same 1,082 calls enter both scores. Compute absolute error for each area, then average across areas and team games. Resample the 33 calendar weeks with replacement 10,000 times, keeping both teams, both forecasts and all games from each sampled week together. Use the middle 95% of paired differences. Dependence between weeks and uncertainty from fitting the coefficients are outside these intervals.
5. The verifier reopens the pinned files, reconstructs every prior sample by filtering on the date, solves the regression equations separately and checks every forecast, target, call and hit. The main build also reconciles zone totals with each published season.

```sh
python research/public_atlas/scout_replay.py
python research/public_atlas/verify_scout_replay.py
```

## Limits

This is a retrospective replay. Both seasons have been explored in other Atlas studies. A future season would provide a fresh test. Recorded coordinates can be rounded and may reflect how a venue logs shots. The analysis measures shot location, not the effect of changing coverage or the value of a particular defensive tactic. The season overview uses a different comparison, excluding all meetings between the selected teams, and includes games later in the season.
