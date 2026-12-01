# Fiskekartan · Fish Compendium B2

För den integrerade lokala katalogen med 100 arter, se [Fish Compendium · 100 arter](Fish-Compendium-100.md). Denna sida beskriver den tidigare pilotleveransen.

## Vad som går att öppna

Från huvudmenyn kan både gäster och inloggade öppna Atlantisbiblioteket. I den vanliga appen läses artlistan och faktabladen genom de två publika läsanropen från B1. Om ni ännu inte har publicerat något faktablad står det **No species profiles have been published yet** i artlistan. Ett artkort från en fiskeplats eller ett område kan fortfarande visa det godkända registernamnet.

I den lokala granskningsvyn kan ni redan nu bläddra mellan de tre kompletta artprofilerna. Vyn är märkt **Editorial preview**. De tre manifesten kommer från pilotpaketet och har `status: draft`, `review.facts: null` och visuellt godkända illustrationer. Betesavsnittet visas när en profil har illustrerade beteskategorier. Pilotunderlaget har inga sådana poster.

| Pilot | Slugg | Vetenskapligt namn | ID i B1:s grundregister |
|---|---|---|---:|
| Arctic char · Röding | `roding` | *Salvelinus alpinus* | 6 |
| Atlantic cod · Torsk | `torsk` | *Gadus morhua* | 22 |
| Northern pike · Gädda | `gadda` | *Esox lucius* | 2 |

Den publika klienten använder databasens faktiska art-ID:n. B2 använder B1:s befintliga migrering. Integrationen kräver ingen ny SQL, import till databasen eller återställning.

## Installera i Windows

Utgå från `Fiskekartan-Compendium-B1-komplett.zip`, Git-revision `1fde725e22b63a250387a56b4d5e05c545e53dff`. Använd **PowerShell i VS Codes terminal**, med projektroten som arbetsmapp, Node 24 och Git. Lägg leverans-ZIP:en en katalog ovanför projektet och packa upp den där.

```powershell
Expand-Archive -LiteralPath ..\Fiskekartan-Fish-Compendium-B2.zip -DestinationPath ..\B2-leverans
git status --short
git rev-parse HEAD
$patch = (Resolve-Path ..\B2-leverans\Fiskekartan-Fish-Compendium-B2.patch).Path
```

Välj installationssätt efter var ni versionshanterar faktabladen.

### Om Git-repot är publikt

Behåll de tre faktabladen och de sex redaktionella WebP-filerna i den uppackade leveransen utanför projektet tills faktagranskningen är klar. Följande kommandon installerar hela B2-koden inklusive Atlantis. Den lokala granskningsvyn och webbläsarprovet läser sedan pilotmaterialet från den externa katalogen.

```powershell
$kodfilter = @('--exclude=compendium/species/*', '--exclude=compendium/artwork/*')
git apply --check --ignore-space-change @kodfilter $patch
git apply --ignore-space-change @kodfilter $patch
$env:COMPENDIUM_REVIEW_INPUT = (Resolve-Path ..\B2-leverans\andrade-filer\compendium).Path
```

Kör själva `git apply` när förkontrollen har lyckats. Miljövariabeln gäller i den aktuella terminalen. Sätt den på nytt om ni öppnar en annan terminal för redaktionell granskning. Förvara leverans-ZIP och patch privat eftersom de också innehåller de tre faktabladen.

### Om ni har ett privat redaktionellt repo

Här kan manifest och bildfiler ligga i B1:s vanliga kataloger `compendium/species` och `compendium/artwork`. Följande kommandon installerar både koden och det redaktionella materialet.

```powershell
git apply --check --ignore-space-change $patch
git apply --ignore-space-change $patch
```

ZIP:ens `andrade-filer` innehåller samma projektfiler med deras relativa sökvägar för den som integrerar genom filjämförelse. Vid en konflikt kan ni jämföra med den angivna B1-revisionen och behålla egna ändringar.

### Starta och prova

Installera beroendena från den uppdaterade låsfilen. `playwright-core` är ett utvecklingsberoende för webbläsarproven och använder lokalt installerad Edge eller Chrome.

```powershell
npm ci
$pilot = if ($env:COMPENDIUM_REVIEW_INPUT) { $env:COMPENDIUM_REVIEW_INPUT } else { 'compendium' }
npm run compendium:import -- --check --input "$pilot"
npm run compendium:preview
```

Öppna `http://127.0.0.1:4174/__compendium_review/`. Valideringen ska rapportera `draft` för alla tre piloter. Ingen inloggning eller databasanslutning behövs. Granskningsservern lyssnar endast på lokaldatorn. Efter ändringar i manifest eller bilder, avsluta med **Ctrl+C** och starta kommandot igen.

För den vanliga appen, kör `npm run dev` i projektroten med samma lokala Supabase-konfiguration som för B1. Öppna huvudmenyn och välj `Fish Compendium`. Vid driftsättning är `dist` den publika webbplatsen. Publicering av ett faktablad är ett separat redaktionellt steg i B1 efter ert godkännande. `Find on World Map` tillhör B3.

## Automatiserade prover

Kör i projektroten. Webbläsarprovet startar själv en tillfällig granskningsserver och bygger en testkopia av produktionsappen. Det använder lokala testdata och simulerade publika RPC-svar. Om Edge eller Chrome är installerad på annan plats kan ni sätta `$env:COMPENDIUM_BROWSER` till fullständig sökväg till programfilen.

```powershell
npm test
npm run test:compendium
npm run test:compendium:preview
npm run test:compendium:browser
npm run build
npm run lint
npm run check:secrets
```

| Kontroll i leveransmiljön | Resultat |
|---|---|
| Bifogad B1 före ändringar | 686 av 686 klienttester godkända |
| B2:s kompletta klientkörning | 703 av 703 godkända i 89 testfiler |
| B1:s import- och filprover | 27 av 27 godkända |
| B2:s lokala server-, fil- och bildprover | 3 av 3 godkända |
| Chromium | Alla fem delprov godkända. Verklig rendering i 1440 × 900, 390 × 844, 320 × 568 och 844 × 390 samt gästflöde i produktionsbygget |
| Bygg- och filkontroller | TypeScript och Vite godkända. Lint har en befintlig varning i `MainMenuOverlay`. Vite rapporterar sedan tidigare stora JavaScript-paket. Hemlighetskontrollen genomförd. |
| Redaktionellt underlag | Tre `draft`. Sex bildfiler kontrollerade mot manifestens SHA-256. I det separata produktionsbygget kontrollerades frånvaron av utkastens beskrivningar och bildinnehåll. |

Webbläsarprovet kontrollerar bland annat rätt mobil-/datorbild, synlig fokuspunkt, sidbredd, alla fyra faktarutor samt språkbyte och navigering. Den vanliga appens gästprov öppnar menyn, ändrar språket i Options, kontrollerar det tomma publiceringsläget och läser en **syntetisk** publicerad profil via Supabase-klientens ordinarie anrop. Komponentprover täcker även sena svar, bildfel, dataluckor, engelskt reservnamn och fokusåtergång från en profil till ursprunglig pin eller områdespost.

## Manuell acceptans på dator och Android

1. Öppna vanliga appen som gäst i en ny webbläsarprofil. Välj svenska under **Fish Name Language**. Ladda om, öppna Options och kontrollera att valet finns kvar. Byt till engelska. Öppna Fish Compendium från huvudmenyn. Kontrollera Atlantisbilden och standardvalen **Global** och **Both**. I en tom B1-katalog ska listan visa publiceringsmeddelandet. Upprepa med ett vanligt konto.
2. Öppna den lokala granskningsvyn. Sök på `Esox lucius`, `gädda` och `fjällröding`. Byt mellan engelska och svenska. Prova **Europe + Saltwater**, därefter **Antarctica** och **Clear filters**. Kontrollera träffar och alfabetisk ordning. Sökordet `gadda` med vanligt a ska inte träffa `Gädda`.
3. Öppna röding. Följ **Next** genom det engelska urvalet till torsk och gädda, och **Previous** tillbaka. Öppna **Browse Species** från profilen och välj direkt en annan art. Kontrollera att namn, illustration, källor och fakta hör till samma art. Läs storleksrutans preciseringar, särskilt den regionala viktuppgiften för torsk.
4. På dator, prova Tab, Shift+Tab, Enter och Escape. Från en fiskeplats eller områdespanel i den vanliga appen, öppna ett artkort och återvänd. Kontrollera att ursprunglig panel och tangentbordsfokus återställs. I granskningsvyn går det att byta art även efter att ha rullat till källorna.
5. På Android med USB-felsökning och Android Platform Tools kan ni öppna samma privata granskning på telefonen. Kör `adb reverse tcp:4174 tcp:4174` på datorn medan granskningsservern är igång. Besök samma `127.0.0.1`-adress i telefonens Chrome. Prova stående och liggande läge, öppna den utfällbara menyn, leta efter nos och stjärt på alla tre fiskar och rulla från Key Facts till Distribution & Habitat. Avsluta USB-kopplingen med `adb reverse --remove tcp:4174`.
6. Före ett framtida redaktionellt släpp, verifiera den vanliga appen mot er B1-instans med en gäst och ett inloggat konto. Använd en separat granskad testpost i disponibel miljö om ni vill prova en publicerad artikel före pilotens faktagodkännande.

## Ändrade filer

| Filer eller kataloger | Funktion |
|---|---|
| `src/species/FishCompendium.tsx`, `CatalogueBrowser.tsx`, `CompendiumProfile.tsx`, `compendium.css` | Gemensam helskärmsvy, responsiv meny, artprofil, tangentbord och bläddring |
| `src/species/catalogue.ts`, `src/supabase/backend.ts`, `src/supabase/client.ts` | Läser alla indexsidor från B1 med stabil ID-markör. Filtrerar och sorterar lokalt. Profilen hämtas separat för vald art. |
| `src/species/FishNameLanguage.tsx`, `fishLanguage.ts`, `FishCard.tsx`, `SpeciesDetail.tsx`, `species.css` | Lokalt val av artnamn, kompaktkort och registervy för arter som väntar på full profil |
| `src/App.tsx`, `src/components/MainMenuItems.tsx`, `MainMenuOverlay.tsx` | Första språkvalet, Options för gäster och konton samt fokus tillbaka till huvudmenyn |
| `src/pins/layer/PinLayer.tsx`, `MapHoverPreview.tsx`, `src/pins/popup/PinPopup.tsx`, `src/pins/species/SpeciesPicker.tsx`, `src/pins/zones/ZonePanel.tsx` | Befintliga artingångar öppnar lexikonet på rätt art. Kartkorten använder valt artnamn. |
| `src/styles/theme.css`, `src/assets/compendium/atlantis.webp` | Godkänt Atlantisbibliotek i temats befintliga bildplats |
| `compendium/species/{gadda,roding,torsk}.json` och sex WebP under `compendium/artwork` | Redaktionella manifest och oförändrade bilder från pilotpaketet, i B1-format |
| `scripts/compendium/catalog.mjs`, `preview.mjs`, `preview/main.tsx` | Lokal engångsläsning av arbetsmaterialet genom B1:s validering och samma React-vy. Den ordinarie importen använder sitt befintliga publiceringsvillkor. |
| `src/species/FishCompendium.test.tsx`, `catalogue.test.ts`, `catalogue.fixtures.test-support.ts`, `src/styles/theme.test.ts`, `src/pins/popup/PinPopup.test.tsx`, `src/pins/zones/ZonePanel.species.test.tsx` | UI, dataläsning, språk, tema, felvägar, åtkomst från kartpaneler och fokus |
| `scripts/compendium/tests/preview.test.mjs`, `browser.test.mjs`, `package.json` och `package-lock.json` | Lokala HTTP- och webbläsarprov, testberoende och körkommandon |
| `docs/Fish-Compendium-B2.md` | Integration, verifieringsresultat och acceptansprov |

**Kvar att verifiera lokalt.** I leveransmiljön kördes webbläsarproven i Chromium på Linux, inklusive smala tryckskärmsvyer. Fysisk Android, Windows/Edge och B2 mot er faktiska Supabase-instans återstår. B2 gör ingen ändring i PostgreSQL, RLS eller kartans zonfrågor. De fem tidigare HTTP-/egenskapsavvikelserna och de tio äldre FL3-avvikelserna hör till den uppskjutna kvalitetssäkringen.
