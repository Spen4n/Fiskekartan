# Restricted areas

Fiskekartan blocks publishing a fishing spot inside a registered restricted area (Requirement 10, owner decision D-6).

- **What is blocked.** Creating a public pin, changing a private pin to public, and moving a public pin into a restricted area. The rule is enforced by a database trigger on every write path. Private pins are allowed inside an area.
- **Existing pins.** Adding an area does not change existing public pins. Administrators review them and may make selected pins private in one logged action.
- **Where boundaries come from.** Areas are added only through administrator-run migrations, and only from verified, documented sources. Each area records its `source_url`. No boundary is constructed or assumed.
- **An empty list is valid.** Version 1 ships the mechanism with no areas until verified boundaries exist.

**Important:** the absence of a registered restricted area does not mean that fishing or publishing is legally permitted at that location. Always check local fishing regulations and restrictions before publishing a fishing spot.