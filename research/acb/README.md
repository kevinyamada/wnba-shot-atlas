# Shoot, pass or dribble?

[Open Play review](https://kevinyamada.github.io/wnba-shot-atlas/play-review/)

This separate experiment uses [SkillCorner Open Data](https://github.com/SkillCorner/opendata-basketball/tree/4bbed2e35e8fdd2cf083e8c8b280b3e5381a2c66) for ten Spanish men's Liga ACB games in 2025 to 2026. It contributes no observations to any WNBA result. The derived file credits SkillCorner under the [included license](SkillCorner-LICENSE.txt).

## What the numbers mean

Each court shows the instant a player receives a pass. We compare points from possessions where players shot or passed without dribbling, or dribbled first. Shooting and passing are classified from touch outcomes when there are zero recorded dribbles. A turnover or foul with no identifiable first move is outside the three choices. A failed pass with a pass tag counts. The outcome includes all points credited to the possession, including later chances and free throws. A positive total counts as scoring.

The ten games contain 6,662 touches, 4,786 passes and 1,459 shot events before filtering. We link a completed live pass to the receiver's touch in the same chance within two frames at 25 frames per second. We use frontcourt touches during the first chance of a possession marked usable at the chance level. We excluded 43 candidate touches with matching passer and receiver IDs before other filters. After the location and action checks, 2,378 candidate frames remained. We require a valid shot clock, matching period, ten distinct players and a detected receiver within 1.5 feet of the event location after orienting the court. Nearest defender distances must agree within 1.5 feet across the tracking and event files. Two conflicting offense records in game 188630 were removed. The final pool of 2,286 catches includes 407 shots, 752 passes and 1,127 dribbles. Other players can be estimated by the tracking provider in that pool.

The 349 displayed examples require all players detected, on the attacking half within the display bounds, with at least 2.6 feet between markers, an identified passer and adequate data for every choice. We take the first qualifying example per possession. The line joins the passer and receiver at the catch. It is not a reconstructed flight path. The court uses international dimensions, with a hoop about 40.68 feet from midcourt. Optical tracking has position error.

## Other games only

For each action we exclude the entire displayed game. Matches must be within 4 feet of basket distance, 3 feet of nearest defender spacing, 6 seconds of shot clock and 10 feet of absolute lateral position. Rank by the sum of squared differences divided by each respective squared limit. Retain the closest touch per possession, up to 50 per action, with at least 15 from at least four games. The same possession can enter different actions and different panels. The counts are not independent trials.

We checked the actual action on all 349 displayed plays. Root mean squared error in possession points was 1.230 for matching and 1.218 using the simple mean for that action across all eligible touches in the other nine games. Matching had lower error in five games. This retrospective check uses the actual choice, including later events when another game is in the reference pool. It does not evaluate a decision policy. No model can observe the outcomes of the unchosen options here. Shooting skill, passing lanes, movement, tactical roles and selection into each action can explain differences. The small, selected sample gives no basis for declaring an optimal move or applying results to the WNBA.

## Reproduce

Use Python 3.13 and Git LFS. Clone the linked repository outside the Atlas, check out revision 4bbed2e35e8fdd2cf083e8c8b280b3e5381a2c66, run git lfs pull, and set ACB_DATA to that checkout. From the Atlas root run

```
python research/acb/build.py
python research/acb/verify.py
python research/acb/check.py
```

The builder checks tracking file hashes against Git LFS. The verifier recounts points from shot and free throw rows, checks team and possession links, reconstructs the selected neighbours for all 1,047 comparisons and reports the error check. The browser test uses the Atlas Chrome test environment plus Pillow. Raw data stays outside the site.
