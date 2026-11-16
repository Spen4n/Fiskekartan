---
inclusion: always
---

---
inclusion: always
---

# Fiskekartan – Project Guidelines

## Project context
Fiskekartan is an interactive global fishing map with a game-inspired visual identity. It is being developed for the Kiroween hackathon by a solo developer using AI assistance.

The authoritative product specification is:
`docs/Fiskekartan_kravspecifikation_v0_3.md`

Visual references are located in:
`docs/design/`

Read the relevant specification sections before proposing or implementing functionality. Treat the design images as artistic references, not exact geographical data.

## Development workflow
- Work in small, understandable steps.
- Explain important architectural decisions and trade-offs.
- Separate confirmed requirements from suggestions and unresolved decisions.
- Do not invent requirements or silently change approved product decisions.
- Do not write application code, install dependencies, or deploy anything until the user explicitly approves implementation.
- Propose technical specifications and tasks for review before beginning implementation.
- Include appropriate tests and explain how to verify the results.
- Preserve the existing Git history and work on the feature branch, not master.

## Technical direction
- React, TypeScript, MapLibre and Supabase are proposed technologies, not yet finalized.
- Python is a preferred language for supporting scripts, fish species data collection, data validation, and import automation.
- Consider Python for other suitable tasks where it provides a clear benefit.
- A Python backend (such as FastAPI) may be proposed, but must not be introduced without approval.
- Prioritize a functional, secure application before advanced visual effects.
- Keep the architecture maintainable and suitable for a solo developer.
- Never purchase paid services or upgrade plans without explicit authorization.

## Security and privacy
- Never commit API keys, passwords, or other secrets.
- Keep environment secrets outside Git.
- Enforce private data access through backend/database authorization, not merely frontend visibility.
- Water proximity validation (200 m rule) is deferred from the Kiroween MVP. For MVP, pins may be placed at any valid coordinate without water-proximity checks.
- Organize pin creation and editing so that a server-side proximity validation step can be added in a future version without redesigning the pin system.
- When water proximity validation is implemented in a future version: enforce it server-side only, reject placement when water proximity cannot be verified, and reject API calls that attempt to bypass the check.
- Do not expose private pins, private notes, or protected images to unauthorized users.
- Keep the `.kiro` directory version-controlled.

## Visual and product requirements
- Preserve the approved dark aquatic aesthetic with restrained bronze ornaments.
- The World Map globe is the main menu, not a separate landing page.
- Trophies and News are visual placeholders only.
- Do not introduce Spawning or Seasonality features.
- User-facing interface text should be in English, except localized fish species names as specified.
- Do not introduce additional gamification systems without approval.

## Communication
- English or Swedish is acceptable.
- Explain important technical decisions clearly.
- Provide instructions one step at a time.
- Specify whether actions belong in the editor, Explorer, or terminal.
- Ask for approval before consequential actions.

## Workspace file reading permissions

The project owner explicitly authorizes Kiro to read and inspect ordinary project files within the current Fiskekartan workspace without requesting additional conversational approval.

This includes requirements, design documents, implementation tasks, steering files, source code, tests, and other non-sensitive project documentation.

- Prefer Kiro's built-in read-only file tools over shell commands when inspecting files.
- Do not repeatedly ask for permission to read ordinary project documentation.
- Do not interpret this authorization as permission to modify, delete, overwrite, or execute files.
- Do not read credentials, API keys, `.env` files, or other secrets unless explicitly necessary and separately authorized.
- Do not access files outside this workspace based on this authorization.
- All existing implementation checkpoints and approval requirements remain unchanged.

If Kiro's security system requires an explicit tool permission, respect that requirement rather than attempting to bypass it.
