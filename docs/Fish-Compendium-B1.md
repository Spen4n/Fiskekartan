# Fiskekartan · Fish Compendium B1

## Vad som går att använda nu

B1 ger redaktionen ett lokalt importverktyg och lexikonet två publika läsanrop. Varje profil tillhör ett befintligt eller nygranskat `species_id`. En fiskeplats och dess favoritkopia behåller sina artkopplingar när en art får ett faktablad. En ny redaktionell revision kan ligga som utkast medan den föregående publicerade versionen går att läsa.

Utgångspunkten är `Fiskekartan-FL6-komplett.zip`, revision `098c414d2b756eb889d4210ecdc51caf542fca6b`. De tre pilotfilerna väntar på era granskade faktablad och produktionsbilder. Tabellen visar uppslagen i ett rent FL6-register. Importverktyget slår upp de faktiska ID:na i er databas vid körning.

| Pilot | Slugg | Vetenskapligt namn | ID i provet |
|---|---|---|---:|
| Arctic Char · Röding | `roding` | *Salvelinus alpinus* | 6 |
| Northern Pike · Gädda | `gadda` | *Esox lucius* | 2 |
| Atlantic Cod · Torsk | `torsk` | *Gadus morhua* | 22 |

**Tre matchade utkast och noll publicerade profiler är det avsedda resultatet vid första importen.** Samtliga 27 befintliga registerarter kan fortsatt väljas i pinformuläret. De 73 kandidaterna ingår i en senare redaktionell etapp. Atlantis och artvyerna hör till B2. Kartans artfilter och navigeringen mellan spridda platsträffar hör till B3.

## Windows · installera och verifiera

Använd PowerShell i VS Codes terminal med Fiskekartans projektrot som arbetsmapp. Använd Node 24 LTS, Git och projektets låsta npm-beroenden. För hela databasverifieringen behöver Docker Desktop vara igång.

1. Packa upp leverans-ZIP:en utanför projektet och lägg patchen en nivå ovanför projektroten. Kontrollera gren, utgångsrevision och lokala ändringar.

   ```powershell
   git branch --show-current
   git rev-parse HEAD
   git status --short
   git apply --check --ignore-space-change ..\Fiskekartan-Fish-Compendium-B1.patch
   ```

2. När förkontrollen lyckas, applicera patchen och kör klient- och filproven. ZIP-mappen `andrade-filer` innehåller samma projektfiler för er som föredrar filkopiering. Välj en installationsmetod. Om Git rapporterar en konflikt, bevara eget arbete och jämför de berörda filerna med FL6-basen.

   ```powershell
   git apply --ignore-space-change ..\Fiskekartan-Fish-Compendium-B1.patch
   npm.cmd ci
   npm.cmd run compendium:import -- --check
   npm.cmd run test:compendium
   npm.cmd test
   npm.cmd run build
   ```

3. Kör hela databasverifieringen i en **ny disponibel Supabase-instans** före integration i er utvecklingsdatabas. Labbets API- och databasportar är `55321` och `55322` och behöver vara lediga.

   ```powershell
   .\scripts\Test-CompendiumB1.ps1
   ```

   Skriptet använder projektets befintliga FL5-labbstart. Det kör alla pgTAP-filer, B1:s importprov och därefter hela sviten med egenskaps- och HTTP-prov. Varje grupp får sin egen logg och efterföljande grupper körs även om en grupp har underkända prov. Sökvägen till loggarna skrivs i terminalen. Loggarna heter `verification-pgtap-all.log`, `verification-b1-import-db.log` och `verification-property-and-http-all.log`. Skriptet stänger den egna testinstansen efter körningen. Med `-KeepStack` lämnas labbet öppet för felsökning.

4. När ni har en aktuell och återläsbar säkerhetskopia av er vanliga utvecklingsdatabas kan ni installera migreringen där. Starta den ordinarie **lokala** Supabase-stacken om den är avstängd. Kontrollera med `npx.cmd supabase migration list` att `20261130030000_compendium_publications.sql` är den förväntade väntande migreringen. Projektets låsta CLI använder lokal databas som standard. Kör följande från den vanliga projektroten när listan stämmer.

   ```powershell
   npx.cmd supabase migration up
   npx.cmd supabase migration list
   ```

   Migreringen är additiv. Den tillför en markering för föredraget översatt namn, index, privata katalogtabeller, en vy och två publika läsfunktioner. De 27 GBIF-nycklarna från FL6:s källdokument kopplas bara vid träff på både slugg och vetenskapligt namn. Databasen skapar inga artprofiler vid migreringen. Inga pins eller användarrelationer behöver konverteras.

5. Läs anslutningen för er lokala databas till den aktuella terminalprocessen. Kör en jämförelse med `--dry-run` och granska raden för varje slugg. Statusutdata fångas upp utan att skriva ut nycklar.

   ```powershell
   $localStatus = @(npx.cmd supabase status -o env)
   if ($LASTEXITCODE -ne 0) { throw 'Kunde inte läsa lokal Supabase-status.' }
   $entry = [regex]::Match(($localStatus -join [Environment]::NewLine), '(?m)^DB_URL="([^"]+)"\s*$')
   if (!$entry.Success) { throw 'DB_URL saknas.' }
   $target = [uri]$entry.Groups[1].Value
   if ($target.Host -notin @('127.0.0.1','localhost','[::1]')) { throw 'Förväntade en lokal databas.' }
   $env:COMPENDIUM_DATABASE_URL = $entry.Groups[1].Value
   npm.cmd run compendium:import -- --dry-run
   ```

6. För leveransens utkast kan ni köra följande två gånger och kontrollera att båda gångerna ger `Committed profiles: 0`. Rensa sedan variabeln i terminalen.

   ```powershell
   npm.cmd run compendium:import -- --apply
   npm.cmd run compendium:import -- --apply
   Remove-Item Env:\COMPENDIUM_DATABASE_URL
   ```

## Från faktablad till publicerad profil

Varje art har en UTF-8-fil i `compendium/species/<slug>.json`. Bildmanifestet ligger i samma fil. Underlaget ligger under `compendium/artwork/`. För en separat privat redaktionsmapp använder ni `--input` med samma två undermappar. Vites utvecklingsserver blockerar de två ordinarie redaktionsmapparna. Om appens Git-repo är publikt ska opublicerade texter, bildoriginal och granskaruppgifter förvaras i en privat arbetskopia eller ett privat redaktionsrepo.

| Del av artfilen | Redaktionellt innehåll |
|---|---|
| `schemaVersion`, `revision`, `status` | Använd schema 1 och ett positivt revisionsnummer. Statusmodell: `draft` (arbetsutkast, publiceras aldrig), `approved` (godkänd för publicering, fakta inte separat faktagranskade) eller `verified` (som `approved` och dessutom faktagranskad). Den gamla statusen `reviewed` avvisas med ett tydligt fel. Höj revisionen när en publicerad utgåva ändras, även vid byte mellan `approved` och `verified`. Profilen uppdateras då på plats och avpubliceras inte. |
| `slug`, `scientificName`, `taxon` | Piloternas slugg, vetenskapliga namn och källmärkta taxonnycklar motsvarar FL6:s register. En konflikt stoppas även om arten ännu saknar profil. Vid taxonomisk namnändring eller synonymkonflikt behövs redaktionell bedömning. |
| `names`, `aliases` | Engelskt huvudnamn krävs. Lägg till granskade översättningar och synonymer per tvåställig språkkod. En saknad översättning kan falla tillbaka på engelska i klienten. Gamla namn och alias förblir sökbara. |
| `regions`, `waterTypes` | En eller flera av `europe`, `asia`, `africa`, `north-america`, `south-america`, `oceania`, `antarctica` och en eller båda av `freshwater`, `saltwater`. Global och Both är val i gränssnittet. Beskriv brackvatten och vandringsstadier i habitattexten. |
| `facts` | `sizeWeight.lengthCm` och `weightKg` anger normala positiva intervall i cm respektive kg. `exceptional` är en separat text. Om längd eller vikt saknar belägg, använd `null` och ange varför i `lengthGap` eller `weightGap`. Familj, diet och habitat får var sitt `text`- eller `gap`-värde. |
| `description`, `distributionHabitat`, `preferredBaits` | Självständigt skrivna engelska arttexter. Betesdelen kan vara `[]`. Varje angiven beteskategori kräver källstöd och en granskad illustration. |
| `sources`, `review` | Ange källtitel, HTTP(S)-adress, läsdatum och faktagrupper. Täck `identity`, `classification`, `sizeWeight`, `family`, `diet`, `habitat`, `description` och `distributionHabitat` samt `preferredBaits` om delen används. `review` innehåller `facts`, `art` och valfritt `publication`. `art` och `publication` (`{by, date}`) krävs för `approved` och `verified`. `facts` får vara `null` för `approved` men måste vara `{by, date, method}` för `verified`. Datum anges som `ÅÅÅÅ-MM-DD`. Utkast får sakna `publication`. |
| `image`, `assets` | Stor textfri miljöbild för varje art samt valfritt mobilutsnitt. `focus` anger `[x,y]` mellan 0 och 1 från övre vänstra hörnet. Varje publicerad resurs kräver en stillbild i WebP, status `reviewed`, SHA-256 i gemener, engelsk alternativtext, upphov och rättighet. Importen avkodar pixlarna och tillåter högst 32 megapixel. |

I PowerShell får ni en färdig bilds kontrollsumma med `(Get-FileHash .\compendium\artwork\roding.webp -Algorithm SHA256).Hash.ToLowerInvariant()`. Ersätt platshållaren i manifestet när redaktionen godkänt bilden. Den medföljande SVG-filen är märkt `TEMPORARY ARTWORK`. Den ligger utanför appens publika bildkatalog. Gäddskissens exempeltexter ingår inte i faktaunderlaget. Källorna, bildens anatomiska riktighet och användningsrätten behöver fortfarande mänsklig granskning.

Kör `--check`, därefter `--dry-run` och slutligen `--apply` efter ert publiceringsbeslut. Torrkörningen jämför registret i en skrivskyddad databastransaktion. Utfallet per art är `draft`, `new`, `update` eller `unchanged`. Importen är **idempotent**. Samma revision och innehåll kan köras igen. Ett försök att återanvända revisionsnumret med annat innehåll stoppas. Ett nytt lokalt utkast eller en utelämnad art avpublicerar inte den utgåva som läsarna har tillgång till.

Bilder får en versionsbunden sökväg under `public/compendium/images/<sha256>.webp`. Verktyget förbereder godkända bildfiler före databasens transaktionsslut. Om databasen avbryter importen kan en godkänd bild utan referens ligga kvar. Vid omkörning kontrolleras filen och återanvänds. En saknad publicerad bild kan återställas från sitt granskade original. `--public-dir` anger publiceringsrot för bilderna. Vid separat webbdrift behöver motsvarande bilder finnas på den server som skall leverera dem före publicering i den lästa databasen. Verktyget skickar inga filer till en extern värd.

## Publikt läskontrakt

| Anrop för gäst och inloggad | Svar |
|---|---|
| `list_compendium_species(p_after, p_limit)` | Art-ID, slugg, vetenskapligt namn, revision, översättningar, sökbara alias, regioner och vattenmiljöer. Stabil ordning på art-ID. Nästa sida utgår från senaste ID. Standard 100, högst 200 rader per sida. |
| `get_compendium_profile(p_species_id)` | Artidentitet, fakta, källor, bildvarianter, eventuella beten, `readiness` (`approved` eller `verified`), `factsReviewedOn` (endast datum, `null` för `approved` utan faktagranskning) och `artReviewedOn`. Granskarnamn, faktagranskningsmetod och publiceringsdatum lagras internt och exponeras inte. Okänt eller opublicerat ID ger `null`. |

Båda läsanropen kräver en publicerad profil och en godkänd registerart. Inga koordinater, pinanteckningar, interna filsökvägar eller redaktionella granskaridentiteter ingår. Databasanslutningen för publicering används endast i det lokala importverktyget. Katalogresurserna och användarnas pinbilder har skilda lagringsvägar.

## Verifiering

| Kontroll | Resultat för B1 |
|---|---|
| Klient, TypeScript och produktion | 686 av 686 klienttester i 88 testfiler. Produktionsbygget passerade. Befintlig lintvarning i `MainMenuOverlay.tsx` och Vites meddelande om stora JavaScript-paket kvarstår. |
| Lokalt verktyg och redaktionella filer | 27/27. Bland annat källor, faktaluckor, klassificering, taxon, filvägar, bildavkodning, tillfälliga bilder och Vites åtkomstskydd. |
| B1 på PostgreSQL 17.12 | 22/22 pgTAP-prov och 10/10 importintegrationer. Omfattar gäst och medlem, första publiceringen, taxonkollision, samtidig import, avbruten transaktion, ny körning, bildreparation och artkopplingar på en fiskeplats och en privat favoritkopia. |
| Befintliga databasprov på samma instans | Artregister 9/9, pin–art-relationer 21/21, artsökning 37/37, skapandekoordinater 14/14 samt kartförhandsvisning 16/16. Totalt 97/97. |
| HTTP | Publikt läskontrakt passerade mot PostgREST 16.6 som gäst och med signerad JWT för medlemsrollen. Provade publicerad och opublicerad art, direktåtkomst till redaktionella data och avvisade skrivförsök. |
| Komplett Supabase-stack | **Återstår för B1.** De riktade serverproven kördes på isolerad PostgreSQL med relevanta projektmigreringar och på PostgREST. Docker och Podman saknas i arbetsmiljön. GoTrue-inloggning, Storage, Edge Functions och den samlade ordinarie databas- och HTTP-sviten behöver verifieras med Windows-skriptet ovan. |

De tio historiska avvikelserna gäller FL3-körningens **841 av 851** som återges i `docs/Funktionsleverans-4.md`. De rapporterade områdena är pins, fiskarter och bildobjekt. Underlaget namnger inte de tio enskilda proven. Era senare godkända utvalda FL6-databasprov och de fyra HTTP-proven avser en annan körning. Den äldre avvikelseutredningen ligger kvar i den planerade kvalitetssäkringsetappen.

**Manuellt acceptansprov.** Kontrollera de tre ID:na i torrkörningen och noll publikationer efter upprepad import. I en ny B1-installation ska en gäst få tom kataloglista och `null` för ett av de tre pilot-ID:na. Öppna sedan en befintlig fiskeplats och en egen favoritkopia med fiskarter. Kontrollera att artnamn och ordning finns kvar. Importproven använder syntetiska artiklar i labbet för att visa hur en publicerad art hanteras innan era riktiga underlag har kommit.

## Ändrade filer

| Projektfil eller grupp | Syfte |
|---|---|
| `supabase/migrations/20261130030000_compendium_publications.sql` | Publikationsregister, källmärkta taxonnycklar, översättningar, klassificeringar och två läsfunktioner. |
| `compendium/species/{gadda,roding,torsk}.json`, `compendium/artwork/TEMPORARY.svg` | Tre pilotutkast och tydligt märkt tillfälligt bildmaterial. |
| `scripts/compendium/{import,catalog,artwork,publication}.mjs` | CLI, validering, bildkontroll och transaktionell publicering. |
| `package.json`, `package-lock.json`, `vite.config.ts` | Import- och testkommandon, låst WebP-avkodare och skydd för redaktionella filer i utvecklingsservern. |
| `scripts/compendium/tests/{catalog.test,editorial-server.test,publication.test,fixtures,read-api}.mjs`, `read-api.d.mts` | Isolerade testdata och prov av import, bildfiler, HTTP och filåtkomst. |
| `supabase/tests/database/00001_allowlist.test.sql`, `01040_compendium_publications.test.sql`, `supabase/tests/property/compendiumHttp.test.ts` | Tillåtna publika läsfunktioner, pgTAP-prov och HTTP-prov med riktiga Supabase-klienter i labbet. |
| `scripts/Test-CompendiumB1.ps1`, `docs/Fish-Compendium-B1.md` | Fullständig databasverifiering i ett separat Windows-labb och denna guide. |
