# 002: The four questions stay apart

Maturity, security, license and upkeep each have their own number. There is no number that mixes them, because it would hide a serious hole in a very mature project.

- A module does not import another module. It may import `packages/contract` and `packages/sources` (006).
- Each module owns its facts, its rules and its tests.
- The platform puts the answers side by side and does not change them.
