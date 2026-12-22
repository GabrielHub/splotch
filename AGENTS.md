# Working on Splotch

Splotch is an elemental brawler in a living ink illustration. Keep the fight readable on a shared screen. Aim for a striking contrast between drawn surfaces and photorealistic light, water and electricity. Fire is drawn in stepped ink like the world it burns.

[Vision](docs/VISION.md), [art direction](docs/ART_DIRECTION.md) and [game design](docs/GAME_DESIGN.md) explain the intent. The code is authoritative for current behavior. Keep tuning values and implementation inventories out of the guides.

See [Contributing](CONTRIBUTING.md) for commands and [Architecture](docs/ARCHITECTURE.md) for boundaries. Check the behavior you changed. For player-facing work, play through the relevant path and look at the result in motion. Mention any limits of the check.

Use the [dev lab](CONTRIBUTING.md#dev-lab) to reach the path you changed, such as a later wave, a boss or a results screen, instead of playing up to it or editing state by hand.

## Preserve the combat ECS

Read [Combat ECS](docs/ecs.md) before changing combat, spawning, room state or prediction.

- Keep one `ecs(game)` world per match. Define data in `src/model.ts`, compose entities and typed queries in `src/ecs/world.ts`, and schedule behavior through `src/sim.ts`. Reuse the shared systems in local play, tutorials and rooms.
- Select entities by capability. Use `world.bodies` for damageable targets, `world.solid` for separation and `world.actors` for fighters. A new target must be able to take damage without a loadout or a rendered puppet.
- Treat query arrays as live, read-only views, including in tests and reset paths. Use registry spawn methods, `add` and `detach` for membership. During iteration mark removals with `destroy`, then `flush` after the pass. Never replace, splice or sort a view in place.
- Preserve stable IDs, spawn order, seeded randomness and one-time input edges. Rebuild persistent components when restoring a full snapshot. Route room updates and reconnects through the same codec. Keep prediction on a private copy and gameplay authority out of rendering and audio.
- Cover changes to membership, targeting or snapshots with behavior tests that include mixed entities. For crowd changes run `node tools/swarm.mjs` and play **Training → Swarm practice**. Keep per-entity health and damage while batching presentation. Update the architecture notes and production Docker imports when boundaries change.

## Workflow

1. Before starting work in a Git worktree, fetch the latest `origin/main`. Start new branches from that commit. For an existing task branch, integrate the latest main before editing. Preserve local changes and resolve any conflicts before proceeding.
2. When the work is complete, run the relevant checks in [CONTRIBUTING.md](CONTRIBUTING.md), commit the task changes, push the branch, and automatically open a draft pull request against `main`. If the branch already has a pull request, update it instead.
3. Share the pull request link and check results, then ask the user if it is ready to merge. Wait for explicit approval and passing required checks before merging.
