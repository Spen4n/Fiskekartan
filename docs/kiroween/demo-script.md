# Fiskekartan: demo video script (under 3 minutes)

Only features that exist and work in the app are shown. Target length 2:45. Record the demo at https://fiskekartan-eta.vercel.app/ (or the local app) at 1080p.

| Time | Shot | Voice-over (short) |
| --- | --- | --- |
| 0:00-0:12 | Globe main menu, slow rotation, menu entries visible. | "Fiskekartan is a global fishing map. The globe is the main menu." |
| 0:12-0:30 | Choose World Map, zoom from the globe into a coastline with the Skärgårdsrelief 3D archipelago style. | "Zoom in and the map turns into a 3D archipelago relief with zoom-dependent detail." |
| 0:30-0:45 | Open an area panel and show Fish in This Area (stacked fish cards). | "Each area lists the fish people have logged there." |
| 0:45-1:10 | Open the Pin Creator, change shapes and colours on the rotating 3D preview, save. | "Every angler designs their own 3D pin." |
| 1:10-1:50 | Place a pin on the map, add name, notes, pick species, upload two photos, save. Show the pin in its own design on the map. | "A spot is private by default. Add species and photos; photos are processed to WebP on the server." |
| 1:50-2:10 | Click a pin: popup with fish cards, open one into the compact species view. | "The popup shows the catch. Tap a fish for a compact species view." |
| 2:10-2:30 | From the species view open the Fish Compendium (Atlantis background), search, open one illustrated profile. | "The Fish Compendium has 100 illustrated species." |
| 2:30-2:45 | Favourites (copy a public spot), then the profile page with popular spots. | "Favourite other anglers' public spots and share your own through your profile." |
| 2:45-2:55 | Title card: name, demo URL, repo URL, "Built with Kiro: specs, steering, property tests." | "Built spec-first with Kiro." |

## Recording tips

- Use a dedicated test account (for example `demo-angler`) with a throwaway e-mail. Do not show the e-mail field, account settings, the browser address bar when it contains tokens, or the developer console.
- Start as a guest to show read-only public data (0:00-0:45), then sign in off-camera and continue. Cut the sign-in, or blur the e-mail and password fields.
- Seed a few public pins and photos first so the area panel and popups are not empty. Use only photos you own.
- Never show `.env`, Supabase dashboard keys, the service role key or the Vercel settings page.
- Do not show Trophies or News: they are visual placeholders.
- Do a full dry run first, close other tabs and notifications, and keep the cursor movements slow.
- Do not claim the 200 m water-proximity check: it is deferred.
