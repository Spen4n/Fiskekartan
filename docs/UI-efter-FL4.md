# Fiskekartan · Kartförhandsvisningar efter FL4

Underlaget är `Fiskekartan-FL4-komplett.zip`, revision `6082179e35ab657c77ec65ad404348a9b96df3af`, gren `feature/fiskekartan-funktioner`. ZIP-leveransen innehåller Git-patchen, den här guiden och de kompletta ändrade filerna under `andrade-filer`. En liten SQL-migrering utökar områdets lässvar. Installera den före klienten för att få hela topplistan.

## Installera på Windows

1. Lägg `Fiskekartan-UI-efter-FL4.patch` i mappen ovanför projektet. Öppna PowerShell där projektets `package.json` ligger. Kontrollera gren, utgångsversion, eventuella egna ändringar och att patchen kan appliceras.

   ```powershell
   git branch --show-current
   git log -1 --oneline
   git status --short
   git apply --check --ignore-space-change ..\Fiskekartan-UI-efter-FL4.patch
   ```

2. Om kontrollen passerar, applicera patchen. Om en lokalt redigerad fil krockar, jämför med motsvarande fil under `andrade-filer\` i paketet. Patchen och filkopiorna är två installationsvägar för samma leverans.

   ```powershell
   git apply --ignore-space-change ..\Fiskekartan-UI-efter-FL4.patch
   git status --short
   ```

3. Använd FL4:s ordinarie Node-miljö och låsfil. Kör `npm ci` om beroendena saknas. Starta er lokala FL4-teststack i Docker Desktop enligt projektets vanliga rutin. Kontrollera migrationslistan. När den nya versionen `20261129190000` är den väntande ändringen, applicera den i testinstansen.

   ```powershell
   npx supabase migration list
   npx supabase migration up
   ```

   Projektets installerade CLI använder den lokala databasen som standard för båda kommandona. I en installation där ni hanterar SQL separat är filen `supabase/migrations/20261129190000_map_preview.sql`. Använd er ordinarie migrationsrutin och registrera versionen där. Det enda databasobjekt som ersätts är definitionen av `public.get_map_zone_detail(jsonb,integer,integer,uuid)`. Vid egna lokala anpassningar kan ni först spara nuvarande definition med `select pg_get_functiondef('public.get_map_zone_detail(jsonb,integer,integer,uuid)'::regprocedure);`. Tidigare klienter kan läsa det utökade svaret. Om ni provar den nya klienten före migreringen kan klusterkortet bara visa den bekräftade vinnaren.

4. Kör klienttesterna och bygget. Kör de riktade databasproven på den lokala **testinstansen**. Första SQL-filen installerar projektets testhjälpare. De två följande använder tillfälliga testdata och avslutas med `ROLLBACK`. Ingen databasåterställning krävs.

   ```powershell
   npm test
   npm run build
   npm run test:db:pgtap -- supabase/tests/database/00000_helpers.test.sql supabase/tests/database/01000_creation_coordinates.test.sql supabase/tests/database/01010_map_preview.test.sql
   npm run dev
   ```

5. Öppna `http://localhost:5173/tests/browser/map-preview.html` i Edge eller Chrome. Sidan kör sina layoutprov automatiskt med de faktiska React-komponenterna och projektets CSS. Förväntat resultat är **66 layout checks passed**. Testet använder syntetiska data. Öppna sedan Fiskekartan på `http://localhost:5173`.

## Så fungerar korten

- **Enskild pin.** Efter en kort paus över pinnen visas platsnamn, tillgängligt skaparnamn, synlighet, originalets favoritantal, en tillgänglig bild och högst tre fiskarter. Ytterligare arter summeras med exempelvis **+3 more**. Noll favoriter visas som noll. Saknade bilder eller arter lämnar ingen tom rad. Om den första bilden inte går att visa provas nästa behöriga bild. En favoritkopia kan visa originalets skapare och aktuella antal så länge originalet är läsbart. När källan blivit privat eller försvunnit används kopians sparade namn och tillåtna innehåll.
- **Kluster.** Kortet visar antal platser, de tre högst rankade synliga platserna och upp till tre av områdets godkända arter, med samma språkval och arturval som i områdespanelen. Rangordningen använder befintlig zonpoäng och stigande pin-ID vid lika poäng. Artlistan i ett kluster kommer bara från offentliga original, även när ägarens privata plats ingår i antalet.
- **Varför ett utökat lässvar?** FL4 returnerade områdets vinnare men bläddrade övriga medlemmar i pin-ID-ordning, 30 åt gången. Andra- och tredjeplats kan ligga på valfri sida. Migreringen beräknar `topSpots` över hela det redan behörighetsfiltrerade urvalet i samma databasläsning. För en ensam plats innehåller `original` endast tillgängligt skaparnamn och favoritantal. Avläsningen av originalet återanvänder `get_pin_owner_info`. Den ordinarie områdeslistan behåller sin sidindelning. Migreringen använder `CREATE OR REPLACE` med samma signatur och returtyp. Tabeller, lagrade värden, RLS-policyer och åtkomsträttigheter förblir som i FL4. [PostgreSQL om funktionsrättigheter vid ersättning](https://www.postgresql.org/docs/current/sql-createfunction.html)
- **Hover och nätverk.** En markör måste vara under muspekaren i 250 ms. Rörelser över samma modell och dess antalsmärke delar väntetid och läsning. En ny, avsiktlig hover kontrollerar behörigheten igen innan innehåll visas. Sena eller avbrutna svar kan inte återöppna kortet för en tidigare pin eller användare. För en ensam pin läses aktuella bildplatser genom befintlig RLS och Storage. Endast läsbara, aktiva bild-ID:n används. En redan signerad adress kan återanvändas i upp till en minut efter ny kontroll av platserna. Den befintliga giltighetstiden för utfärdade Storage-länkar är tio minuter.
- **Interaktion.** Kortet tar varken pekarhändelser eller tangentbordsfokus. Klick på en pin öppnar dess ordinarie panel. Klustrets enkel- och dubbeltryck använder samma områdespanel och zoom som tidigare. På pekskärm behålls första trycket för förhandsvisning och andra för öppning av en enskild pin. Långa namn kan avkortas med ellips i det kompakta kortet. Hela namnet finns i den vanliga panelen. Om ett extremt litet kartutrymme saknar plats för ett läsbart kort bredvid markören döljs kortet tills utrymmet räcker.
- **Favoriter och rullning.** Hjärtat till höger om rubriken **My Fishing Spots** har tillgängligt namn och verktygstips **My Favourites**. Det öppnar den befintliga favoritlistan. Temat använder ett guldfärgat rullningshandtag mot mörkgrön bakgrund och låter operativsystemet bestämma bredd, pekbeteende och färger i tvingat kontrastläge.

## Granskning av FL4:s GPS-prov

Vid latitud **−34,125°** är Mercatorvärdet på kartans nord–sydaxel **−36,3422327781** i projektets projektionsenheter. Värdet ligger strikt mellan **−36,35 och −36,34**. Er korrigering ger alltså rätt cell för den aktuella punkten. Jag kontrollerade även med GDAL:s transformation till EPSG:3857, som ger **−4 045 598,847 m** i nordlig koordinat. Omräknat med sfärradien 6 378 137 m ger det samma värde på kartans axel. [PROJ:s definition av Web Mercator](https://proj.org/en/stable/operations/projections/webmerc.html)

Det uppdaterade provet utgår från en gemensam longitud och latitud för testpinnen och rutnätet. Det beräknar nordkoordinaten med `degrees(ln(tan(pi()/4 + radians(lat)/2)))`, en oberoende form av Mercatorformeln. Första cellen centreras på punkten med marginal **0,005** till varje kant, även i öst–västled. Testet anropar därmed inte produktionsfunktionen för att skapa sitt facit. Ett klientprov jämför även med MapLibres egen projektion på båda halvkloten.

## Ändrade filer

| Fil eller filer | Varför |
| --- | --- |
| `src/pins/layer/MapHoverPreview.tsx`, `mapHover.css` | Innehåll, läsning, bildval och utseende för båda korten. |
| `src/pins/layer/usePinHover.ts`, `hoverLayout.ts` | Gemensam pekarhantering, uppehåll före visning och placering utifrån kortets verkliga höjd och kartans kanter. |
| `src/pins/layer/PinLayer.tsx`, `src/pins/zones/ClusterBadges.tsx` | Ansluter korten till 3D-träffar och antalsmärken och behåller det interaktiva mobilkortet. |
| `src/pins/renderer/PinRenderer.ts` | Exponerar bredd och utstick under ankaret från 3D-modellens befintliga träffyta, så att kortet kan lämna modellen fri. |
| `src/pins/zones/mapZonesApi.ts`, `supabase/migrations/20261129190000_map_preview.sql` | Utökar befintligt lässvar med topplista och tillåten originalinformation. |
| `src/pins/MyFishingSpotsPanel.tsx`, `src/pins/pins.css`, `src/styles/theme.css` | Rubrikens hjärtknapp, klickyta och temafärger för panelernas rullningslister. |
| `src/pins/zones/MapDiscovery.test.tsx`, `src/pins/layer/PinLayer.popup.test.tsx`, `src/test/OwnPinLayerFixture.tsx` | Provar faktiska kartinteraktioner, färsk läsbehörighet, bilder, sena svar och öppning av rätt panel. |
| `src/pins/favourites/Favourites.test.tsx`, `src/pins/layer/hoverLayout.test.ts` | Kontrollerar tangentbord, pekaktivering och kortplacering vid kanterna. |
| `src/pins/popup/PinPopup.test.tsx` | Testets öppningsknapp väntar nu in testkontots session. Detta avhjälper en tidsberoende teststart som uppträdde redan på det oförändrade FL4-underlaget. |
| `src/pins/zones/mapGrid.test.ts`, `supabase/tests/database/01000_creation_coordinates.test.sql` | Oberoende projektionskontroll och centrering av FL4:s befintliga testcell. |
| `supabase/tests/database/01010_map_preview.test.sql` | 16 pgTAP-kontroller för rangordning över sidgränsen, likapoäng, arter, privat åtkomst och synlighetsbyte. |
| `tests/browser/map-preview.html`, `tests/browser/map-preview.tsx` | Körbara layoutprov i webbläsaren, med långa texter, bild och rullbar panel. |
| `docs/UI-efter-FL4.md` | Denna integrationsguide och testplan. |

## Kort manuell testplan

| Miljö | Gör så här | Godkänt när |
| --- | --- | --- |
| Dator, enskild pin | Hovra över en offentlig pin med bild och minst fyra arter, även nära ett hörn. Prova sedan en pin utan bild eller arter. Klicka. | Ett kort visar rätt uppgifter och **+N more** vid behov. Pinnen förblir synlig, kortet har inga rullningslister, tomma sektioner utelämnas och klick öppnar informationspanelen. |
| Dator, kluster | Hovra över både 3D-modellen och dess antalsmärke. Öppna området med enkelklick och prova därefter dubbelklick. | Rätt antal och högst tre rankade namn visas. Första namnet matchar representanten. Områdespanelen respektive zoom fungerar även när kortet precis varit öppet. |
| Två konton och gäst | Som A, lägg en art enbart på en privat plats nära en offentlig. Hovra som A, B och gäst. Gör sedan ett offentligt original privat och gör en ny hover som B eller gäst. Har B en favoritkopia, visa den med endast favoritfiltret. | B och gästen ser varken A:s privata plats eller dess art i klusterinformationen. En ny läsning visar inte det dolda originalet. B kan öppna sin kopia utan att få aktuellt skaparnamn, antal eller dolda originalbilder från den privata källan. |
| Android eller annan pekskärm | Tryck en och två gånger på en enskild pin, på ett kluster och sedan på hjärtat i **My Fishing Spots**. Rulla i en längre lista. | Första/andra trycket på pinnen och klustrets öppning/zoom fungerar. Hjärtat går att träffa med fingret och öppnar **My Favourites**. Listan går att rulla. |
| Tangentbord och dator | Tabba till hjärtat och tryck Enter eller mellanslag. Hovra med mus över hjärtat. Prova en längre panel med mushjul och Windows kontrastläge. | Synligt fokus, rätt verktygstips, samma favoritlista och fortsatt användbar rullning. |

## Verifieringsresultat och kvarstående prov

- **633 av 633 klienttester** passerade. TypeScript och Vites produktionsbygge passerade. Befintliga tester för GPS, mobilens karttryck, pinredigering, favoritkopior och zonurval ingår. Lint rapporterade projektets befintliga varning i `MainMenuOverlay.tsx`. Vite rapporterade stora JavaScript-paket som även fanns före ändringen.
- **66 webbläsarkontroller** passerade i Qt WebEngine med riktiga React-komponenter och CSS. De omfattar fem skärmstorlekar från 320 × 568 till 1280 × 800, liggande mobil och fördubblad textstorlek på dator. Korten mättes vid alla fyra hörnen och i mitten. Testet kontrollerar även att panelen verkligen rullar och att hjärtats klickyta är minst 44 × 44 CSS-pixlar. Webbläsarprovet använder simulerade kartsvar. Fysisk Android, Windows kontrastläge och en verklig karta med Supabase hör till de manuella acceptansproven.
- **Databasproven återstår i denna miljö.** Den riktade körningen av pgTAP stoppades när `127.0.0.1:54322` avvisade anslutningen. Docker, Podman och en lokal Postgresserver saknades. Migreringen har inte applicerats på ert projekt här. Ni har tidigare verifierat **14 av 14** med konstanten −36,35. Den nya formelbaserade varianten och de **16 nya hover-kontrollerna** behöver köras mot er testinstans. De tio äldre databasfelen är fortsatt en separat utredning.
