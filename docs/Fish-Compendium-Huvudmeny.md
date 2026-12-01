# Fiskekartan · 100 arter från huvudmenyn

Med `npm run dev:compendium` kan både gästen och den inloggade användaren öppna **Fish Compendium** i Fiskekartans ordinarie huvudmeny. Knappen leder till samma Atlantis-introduktion, artprofiler och navigering som i B2. Granskningsläget läser de 100 låsta utkasten och deras 200 WebP-bilder från den privata katalog ni redan har installerat.

## Installera på Windows

Öppna PowerShell i `Fishingproject` med Git och projektets Node 24-miljö. Er rapporterade utgångspunkt är `feature/fish-compendium-100` vid `9a3ec33`. Leveransen byggdes på den bevarade slutrevisionen efter samma åtta patchar, `9a0f2a7ebf03e0368f403e18901bf5ff9ca6ae65`. De 16 filer som den serien ändrade jämfördes byte för byte med den tidigare kodleveransen. Git-trädet i arbetskopian är `0d1fe62ff85b4f8296c6b74f3ca7ee1eda60c907`. Ett träd-ID jämför filinnehåll och sökvägar oberoende av lokala commitdatum.

```powershell
git status --short --branch
git rev-parse --short HEAD
git rev-parse 'HEAD^{tree}'
```

Utgå från er installerade 100-artsversion med ren arbetskopia. Ett lika träd-ID bekräftar samma versionshanterade innehåll. Om träd-ID skiljer sig, kontrollera att de åtta tidigare patcharna finns och jämför de berörda filerna innan ni applicerar ändringen. Kommandot `git apply --check` nedan kontrollerar att patchen passar.

Lägg `Fiskekartan-100-huvudmeny.zip` i katalogen ovanför projektet. ZIP-filen innehåller en Git-patch, ändrade filer under `files` och denna guide. Ni kan även använda den fristående patchen direkt. Följande installerar ändringen som en lokal commit på en ny gren.

```powershell
Expand-Archive -LiteralPath ..\Fiskekartan-100-huvudmeny.zip -DestinationPath ..\Fiskekartan-100-huvudmeny
$patch = (Resolve-Path ..\Fiskekartan-100-huvudmeny\Fiskekartan-100-huvudmeny.patch).Path
git apply --check --ignore-space-change "$patch"
if ($LASTEXITCODE -ne 0) { throw "Patchkontrollen misslyckades. Kontrollera baslinjen." }
git switch -c feature/compendium-main-menu-local
if ($LASTEXITCODE -ne 0) { throw "Den nya arbetsgrenen kunde inte skapas." }
git am --ignore-space-change "$patch"
if ($LASTEXITCODE -ne 0) { throw "Kontrollera git status innan du fortsätter." }
git status --short --branch
```

Befintliga `node_modules` från den fungerande 100-artsversionen räcker. På en ny arbetskopia installerar `npm ci` de låsta beroendena.

## Starta med alla 100 arter

Avsluta en eventuell Vite-server på port 5173 med **Ctrl+C** i dess terminal. Ange sökvägen till katalogen som innehåller `delivery-lock.json`, `species` och `artwork`. Den ska ligga utanför projektet. Med mappnamnen från föregående leverans blir kommandona följande.

```powershell
$env:COMPENDIUM_REVIEW_INPUT = (Resolve-Path ..\Fiskekartan-100-privat).Path
npm run dev:compendium
```

1. Vänta tills terminalen har kontrollerat katalogen och skriver **Open Fiskekartan for local review**.
2. Öppna hela localhost-länken som följer, inklusive delen efter `#`. Den tar dig till vanliga Fiskekartan på `/`. Om appen frågar efter språk för fisknamn, välj språk och fortsätt.
3. Välj **Fish Compendium** i huvudmenyn. På smal skärm finns valet i hamburgermenyn. **Editorial preview · Unpublished** anger att den privata katalogen används.
4. Välj **Browse Species** och öppna en art. **Previous** och **Next** följer aktuellt språk, sökresultat och filter. **Close** tar dig tillbaka till samma meny.

Länken gäller medan just den serverprocessen körs. Vid omstart skriver terminalen en ny länk. Om appen ber dig öppna länken igen, använd den senaste från terminalen. Webbläsaren kan därefter ladda om den vanliga sidan under samma session. För ett andra webbläsarfönster med separat profil använder du samma aktuella startlänk. Appen fortsätter använda er vanliga lokala Auth-konfiguration. Om er befintliga inloggning ligger under `127.0.0.1` kan ni byta enbart värdnamnet från `localhost` till `127.0.0.1` i terminalens länk och behålla port, sökväg och fragment.

## Stäng av och gå tillbaka till vanliga Fiskekartan

Tryck **Ctrl+C** i terminalen och starta sedan det vanliga utvecklingskommandot. Ladda om fliken från den adress den vanliga servern skriver ut.

```powershell
Remove-Item Env:\COMPENDIUM_REVIEW_INPUT -ErrorAction SilentlyContinue
npm run dev
```

Även om sökvägsvariabeln finns kvar är vanlig start avstängd för privata profiler. Huvudmenyn hämtar då åter publicerade profiler från Supabase. Om ingen art har publicerats ännu visas det vanliga tommeddelandet. `npm run build` och `npm run preview` använder det ordinarie publiceringsflödet. Den tidigare separata granskaren finns kvar under `npm run compendium:preview`.

## Åtkomst och avgränsning

- Det särskilda startkommandot skapar en utvecklingsserver på datorns IPv4-loopback, port 5173. Startlänken växlas lokalt mot en temporär HttpOnly-kaka med `SameSite=Strict` för granskningssökvägen. Länkfragmentet tas bort före start av React och Supabase Auth.
- Profil- och bildsvaren kräver en giltig lokal session, skickas med `Cache-Control: no-store` och har en egen sökväg. Servern verifierar mottagaradress, klientadress, värdnamn och port. Vidarebefordrade anrop och anrop från andra webbursprung avvisas. Den vanliga publika bildsökvägen används fortfarande för publicerade bilder.
- Vid start jämför servern alla profiler och båda bildvarianterna med leveransmanifestets SHA-256. Varje profil måste vara `draft` och sakna faktasignatur. Bildens kontrollsumma kontrolleras även när bilden läses. Ändrade utkast kräver ett medvetet uppdaterat lokalt underlag inför ny granskning.
- Endast huvudmenyn väljer den privata läsaren. Artväljaren, sparade pin–artrelationer, favoritkopior och artlänkar från kartan använder fortfarande sina befintliga databasanrop. De 73 kandidaternas lokala ID:n stannar i granskaren. Den lokala huvudmenyn visar den avgränsade 100-artskatalogen. Framtida publicerade profiler nås genom ordinarie start och kartans vanliga artlänkar.
- Integrationen läser redaktionella filer lokalt. Den kräver varken SQL-migrering, import eller publicering. Bilder, CSS, fokusvärden och `subjectBand` kommer från den befintliga B2-leveransen. Det finns ingen ny inställning för att öppna granskningsservern mot nätverket.

## Automatiska prov

Kör kommandona i projektroten med samma privata katalog. Huvudmeny-, katalog- och webbläsarproven använder de förberedda 100 profilerna. Windowsproven hittar normalt Edge eller Chrome. Vid behov kan `$env:COMPENDIUM_BROWSER` anges till den installerade webbläsarens fullständiga filnamn.

```powershell
$env:COMPENDIUM_REVIEW_INPUT = (Resolve-Path ..\Fiskekartan-100-privat).Path
npm run test:compendium:main-menu
npm test
npm run test:compendium
npm run test:compendium:preview
npm run test:compendium:delivery
npm run test:compendium:browser
py -3 -B -m unittest discover -s scripts/compendium/tests -p test_prepare_delivery.py
npm run build
npm run lint
npm run check:secrets
```

| Körning i leveransmiljön | Utfall |
|---|---|
| Klientens Vitest-svit | 703 av 703 godkända |
| B1, förhandsgranskning och 100-artskatalog | 27 av 27, 4 av 4 och 3 av 3 godkända |
| Befintlig B2-svit i Chromium | 13 av 13 tester och delprov. Elva skärmstorlekar samt produktion med tom och publicerad katalog |
| Python | 4 av 4 godkända |
| Ny huvudmenysvit | 9 av 9 tester och delprov. Kontrollerar bland annat alla 100 profiler och båda bildvarianterna, gäst, återställd inloggning, artväljaren, avstängning och spärrad obehörig åtkomst |
| Isolerad PostgreSQL 17.12 | 1 katalog- och registerprov samt 9 B1-databasprov godkända |
| Produktionsbygge | Godkänt med privat katalog angiven. Samtliga 17 produktionsfiler kontrollerades mot utkasttexterna och de 200 privata bildfilerna. Vite ger fortsatt sin storleksnotis för stora JavaScript-filer |
| Lint och hemlighetskontroll | Inga lintfel. En befintlig React-varning i `MainMenuOverlay.tsx`. Hemlighetskontrollen godkänd |

Webbläsarproven använder riktiga React-, Vite- och Chromium-processer. Den inloggade användaren har en syntetisk Supabase-session. Huvudmenyproven ersätter externa nättjänster med lokala testsvar. Gästens desktopvy och den inloggades mobilvy bläddrade igenom samtliga 100 profiler från appens ordinarie ingång. Även det faktiska npm-startkommandot provades med terminalens localhost-länk. Databasproven kördes med projektets verkliga artsökning och publiceringsfunktioner i en separat PostgreSQL-instans. Både `anon` och `authenticated` kunde slå upp de 27 registerarterna. Ingen av de 100 utkastprofilerna returnerades av de publika läsfunktionerna. De 54 skapade pin–artkopplingarna var identiska före och efter provet.

Vid en parallell Chromium-körning nådde ett klick på **Browse Species** i det äldre provet för 1920 × 1080 tidsgränsen på 12 sekunder. Kontrollen hittade knappen och bedömde den som synlig och aktiverad. Det riktade omprovet passerade med samma kod och tidsgräns.

En full Supabase-stack med Docker eller Podman fanns inte i leveransmiljön. Komplett pgTAP/HTTP-körning, det ytterligare B1-provet med riktiga FL6-pins och favoritkopior samt inloggning mot er installation återstår. Databasproven ovan använde syntetiska testdata. Windows, fysisk Android och användarens lokala data har inte provats här.

## Kort manuell acceptans på er dator

| Gör så här | Förväntat resultat |
|---|---|
| Starta med granskningskommandot och öppna terminalens länk i ett privat webbläsarfönster. Öppna Fish Compendium. | Den vanliga gästmenyn leder till Atlantis. Katalogen har 100 arter och märkningen **Unpublished** syns. |
| Sök på `Gädda`, `Northern pike`, `Esox lucius` och aliaset `Aspius aspius`. Öppna gädda respektive asp. | Rätt profil öppnas med tillhörande bild, fyra faktarutor, Description, Distribution & Habitat och källor. En delsträng kan matcha flera arter. |
| Välj svenska fisknamn, Europe och Freshwater. Bläddra framåt och tillbaka. Öppna Browse Species på nytt och välj Saltwater. | Navigeringens ordning följer aktuellt urval och språk. Kartans huvudmeny är åter åtkomlig efter Close eller Escape. |
| Öppna terminalens länk med ert vanliga lokala testkonto. Prova mobilvy i Edge eller Chrome, till exempel 390 × 844 samt liggande läge. | Första- och sista-artens knappar, bild, källor, stängning och hamburgermeny fungerar. Lokal åtkomst är knuten till datorn. Mobilvy kan provas där utan att öppna nätverksåtkomst. |
| Öppna ett pinformulär på er lokala testkarta. Sök på en registerart och därefter en av de 73 kandidaterna. Avbryt formuläret. | Bara registerarter kan väljas. En befintlig pin och dess artlänk fungerar som tidigare. |
| Stoppa granskningsservern, kör vanlig `npm run dev` och ladda om. Öppna Fish Compendium även i ett nytt privat fönster. | Granskningsmärkningen försvinner. Katalogen visar det aktuella publicerade innehållet eller tommeddelandet. Vid nästa granskningsstart behövs den nya startlänken. |

## Ändrade filer

| Fil eller grupp | Syfte |
|---|---|
| `package.json`, `vite.config.ts` | Lägger till uttrycklig lokal start och testkommando. Grundkonfigurationen har granskningsläget avstängt. |
| `scripts/compendium/preview.mjs`, `local-access.mjs`, `catalog.mjs` i samma katalog | Återanvänder katalogladdningen, kontrollerar manifestets filidentiteter och serverar privata resurser till den lokala sessionen. |
| `src/components/MainMenuOverlay.tsx` | Kopplar den befintliga menyknappen till den valda läsaren. |
| `src/species/reviewReader.ts`, `catalogue.ts` och `scripts/compendium/preview/main.tsx` | Delar en läsare mellan de två granskningsingångarna och håller lokala kandidater inom granskaren. |
| `src/species/FishCompendium.tsx`, `CatalogueBrowser.tsx`, `CompendiumProfile.tsx` i samma katalog | Leder bildanrop till rätt läsare och visar en instruktion om den lokala sessionen behöver öppnas. |
| `scripts/compendium/tests/main-menu.test.mjs`, `chromium.mjs`, `browser.test.mjs`, `delivery-db.test.mjs` | Testar ordinarie meny, åtkomst, bildidentitet, produktionsisolering och pinregistrets artsökning. Delar den befintliga Chromium-starten. |
| `docs/Fish-Compendium-Huvudmeny.md` | Installation, aktivering, testresultat och acceptans på Windows. |
