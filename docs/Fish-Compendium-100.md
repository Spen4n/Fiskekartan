# Fiskekartan · 100 arter i lokal Atlantis-granskning

## Öppna på Windows

Utgångspunkten är B2-arkivet från Git-revision `d57f17eb5f7fdd95fbf8e1a3b6ef67dc9316f914`. Det innehåller den godkända desktopjusteringen. Kontrollera aktuell gren, revision och lokala ändringar i PowerShell i Fiskekartans projektrot. Välj ett nytt namn för arbetsgrenen om det föreslagna redan används. Ha Git och Node 24 tillgängliga.

```powershell
git status --short --branch
git rev-parse HEAD
git switch -c feature/fish-compendium-100
```

Om din lokala revision ligger efter den angivna B2-committen i historiken, granska dina egna ändringar i de berörda filerna och kör patchkontrollen nedan på den arbetsgren du vill integrera i.

Lägg de två leveranspaketen en katalog ovanför projektet. Packa upp både kod och privat katalog till nya syskonmappar. Kodpaketet innehåller den sammanhållna patchen och samma ändringar som en serie Git-committar. Följande använder serien och behåller commitindelningen.

```powershell
Expand-Archive -LiteralPath ..\Fiskekartan-100-kod.zip -DestinationPath ..\Fiskekartan-100-kod
Expand-Archive -LiteralPath ..\Fiskekartan-100-privat-katalog.zip -DestinationPath ..\Fiskekartan-100-privat
$kod = (Resolve-Path ..\Fiskekartan-100-kod).Path
git apply --check --ignore-space-change "$kod\Fiskekartan-100.patch"
if ($LASTEXITCODE -ne 0) { throw "Patchkontrollen misslyckades. Granska skillnaderna mot B2." }
$patchar = @(Get-ChildItem "$kod\commits\*.patch" | Sort-Object Name | ForEach-Object { $_.FullName })
git am --ignore-space-change @patchar
```

Vid konflikt visar `git status` berörda filer. `git am --abort` kan avbryta en pågående serie. Den som bara vill använda den fristående patchen kör `git apply --ignore-space-change` med dess sökväg efter en godkänd `git apply --check`. Välj ett installationssätt.

Ange den uppackade katalogen med undermapparna `species` och `artwork`. Variabeln gäller den aktuella terminalen och har inget `VITE_`-prefix.

```powershell
$env:COMPENDIUM_REVIEW_INPUT = (Resolve-Path ..\Fiskekartan-100-privat).Path
npm ci
npm run compendium:import -- --check --input "$env:COMPENDIUM_REVIEW_INPUT"
npm run compendium:preview
```

Öppna [Atlantis i lokal granskningsvy](http://127.0.0.1:4174/__compendium_review/). Behåll terminalen öppen och avsluta servern med Ctrl+C. I huvudappen visar Fish Compendium de profiler som har en publicerad revision i B1. Granskningsvyn är bunden till datorns loopback-adress och visar **Editorial preview · Unpublished**. I en ny terminal behöver sökvägen anges igen.

Vite kontrollerar även den publika resursmappen när servern eller bygget startas. Om leveransens kontrollfil, bildmanifest eller privata ZIP ligger där avbryts starten och felmeddelandet anger vilken fil som behöver flyttas.

## Innehåll och identiteter

| Del | Antal | Hur den används |
|---|---:|---|
| Ursprungliga B2-piloter | 3 | Samma JSON och bildbyte som i överlämningen. Röding, gädda och torsk har grundregistrets ID 6, 2 och 22 på en ren seed. |
| Övriga befintliga registerarter | 24 | Granskaren jämför slugg, vetenskapligt namn och GBIF-nyckel med grundregistret. Sökbara befintliga alias följer med. |
| Nya kandidater | 73 | Ett stabilt negativt visnings-ID beräknas från den kontrollerade GBIF-nyckeln. Det används enbart i den lokala granskaren. |
| Bildfiler i katalogen | 200 | Varje profil har en godkänd desktop- och mobil-WebP, med bildtext, upphovsangivelse och kontrollsumma. |

I den ordinarie appen används databasens verkliga primärnycklar. Den här leveransen innehåller ingen SQL-migrering. Projektägarens separat godkända framtida registrering och publicering går genom B1:s befintliga importväg. Befintliga pin- och favoritrelationer använder samma nycklar som tidigare.

Alla 100 faktablad har `status: draft` och saknar redaktionell faktasignatur. Varje profil har fyra faktarutor, Description, Distribution & Habitat och källor. Under Size & Weight skiljs regionalt dokumenterade storlekar, vanligt fångad längd och extrema observationer åt. Faktarutan anger när ett intervall saknas. Ingen av de 100 posterna innehåller granskade illustrerade beteskategorier.

I den privata katalogen finns `redaktion/Artgranskning-100.csv` med en rad per art. Där finns exakt taxonidentitet, jämförelse mellan två taxonomiska källor, storleksunderlag, geografiska förbehåll, anatomiska kontrollpunkter och kvarstående redaktionella beslut. `delivery-lock.json` binder varje förberett faktablad och de tre bildvarianterna till SHA-256. Den medföljande originalkartan ligger i `redaktion/art_och_bildmanifest_100.csv`.

## Återskapa den privata katalogen från originalleveransen

Detta är frivilligt. Den färdigpaketerade privata katalogen kan användas direkt. För reproduktion behövs Python 3.9 eller senare, integrationsunderlaget, originalbildsarkivet och korrigeringsfilen från den här leveransen. Packa upp integrationsunderlaget utanför kodprojektet till exempelvis `..\100-underlag`. Ange mappen som direkt innehåller `register`, `web` och `originala_profiler_100`. Ange det faktiska filnamnet på originalarkivet om det exempelvis innehåller suffixet `(1)`.

```powershell
py -3 scripts\compendium\prepare_delivery.py `
  --source "..\100-underlag" `
  --masters "..\Fiskekartan_Agent_Gimp_100_godkanda_ORIGINAL(1).zip" `
  --editorial "$env:COMPENDIUM_REVIEW_INPUT\redaktion\artgranskning.json" `
  --output "..\100-aterbyggd"
```

Verktyget kontrollerar båda manifesten, artidentiteterna, varje master, båda WebP-filerna och ursprungsversionen av varje reviderad JSON. Originalens bytes kopieras. Vid fel kasseras den tillfälliga katalogen. Ett nytt försök använder en ny målsökväg. En lyckad körning skapar B1-indata och kontrollfilen. Granskningsrapporten och själva korrektionerna levereras separat i `redaktion`.

## Tester

Ange `COMPENDIUM_REVIEW_INPUT` till den privata katalogen även före webbläsarproven. Chrome eller Edge väljs lokalt på Windows. Vid behov kan `$env:COMPENDIUM_BROWSER` anges som den fullständiga sökvägen till webbläsarens körbara fil.

```powershell
npm test
npm run test:compendium
npm run test:compendium:preview
npm run test:compendium:delivery
py -3 -B -m unittest discover -s scripts/compendium/tests -p test_prepare_delivery.py
npm run test:compendium:browser
npm run build
npm run lint
npm run check:secrets
```

Det separata `npm run test:compendium:delivery:db` använder projektets markerade, disponibla FL5-testdatabas på loopback-port 55322. Ange `FL5_TEST_DB_URL` till den befintliga testinstansen enligt projektets lokala labbinstruktion. Det nya provet läser bara från databasen. Det förutsätter B2-registret innan någon av de 100 granskningsprofilerna har publicerats.

### Manuell kontroll

1. Öppna granskningslänken. Välj Global och Both. Öppna gädda, gå framåt och tillbaka och öppna Browse Species från artprofilen. Kontrollera artnamn, vetenskapligt namn, bild och faktarutor vid varje byte.
2. Välj svenska för artnamnen och sök sedan på `pike`, `gädda` och `Esox lucius`. Prova det tidigare namnet `Aspius aspius`. Välj Europa, sötvatten respektive saltvatten och kontrollera att Previous/Next följer listan. Prova Antarktis och återställ filtren från det tomma resultatet.
3. Prova en lång fisk och en plattfisk, exempelvis havsnejonöga och piggvar, på desktop och i webbläsarens smala och liggande mobilvy. Öppna källorna, scrolla faktan och använd kontrollerna med Tab, Enter och Escape. Granskningsservern är lokal för den dator där den startades.
4. Öppna huvudappen separat, utloggad och sedan inloggad. Kontrollera ordinarie artkatalog och öppna en tidigare fiskeplats och en favoritkopia. Pinens sparade arter ska fortfarande vara desamma. Kartknappen hör till B3.
5. Inför publicering, granska respektive rad i den privata artlistan, bekräfta typiska storlekar eller uttryckliga luckor, artbegrepp, spridningsstatus, illustrationens kännetecken samt användningsrättigheter. Spara granskare, datum och revision först efter beslut om den enskilda profilen.

## Ändrade kodfiler

| Filer | Ändring |
|---|---|
| `scripts/compendium/review-registry.mjs`, `scripts/compendium/preview.mjs` | Läser B1-registret och alias, kontrollerar identitet och visar kandidater i samma lokala B2-läsare. |
| `scripts/compendium/prepare_delivery.py` | Bygger privat B1-indata från verifierade bildmaster, artmanifest och redaktionella korrigeringar. |
| `vite.config.ts` | Upptäcker en privat leverans som av misstag lagts under publika byggresurser. |
| `scripts/compendium/catalog.mjs`, `src/species/catalogue.ts` | Validerar och förmedlar ett frivilligt vertikalt motivintervall för bilder. |
| `src/species/CompendiumProfile.tsx`, `src/species/compendium.css` | Befintlig B2-komponent placerar varje nytt motiv inom det befintliga bildutrymmet. Piloternas ursprungliga bildinställning används när intervallet saknas. |
| `scripts/compendium/tests/delivery.test.mjs`, `delivery-db.test.mjs`, `test_prepare_delivery.py` | Kontrollerar hela katalogen, identiteter, resurser, fel vid sammanställning, B1:s läsanrop och databasroller. |
| `scripts/compendium/tests/browser.test.mjs`, `preview.test.mjs`, `package.json` | Testar den explicit valda privata katalogen, mobil och desktop, filtrering, bläddring och isolering. |
| `docs/Fish-Compendium-100.md`, `docs/Fish-Compendium-B2.md` | Installationsinstruktion och hänvisning från den äldre pilotguiden. |

## Verifiering av leveransen · 1 december 2026

Git-arkivet angav hela B2-revisionen ovan och innehöll layoutjusteringen. Ett Git-arkiv saknar den ursprungliga arbetsgrenens metadata och osparade lokala ändringar. Utvecklingsgrenen `feature/fish-compendium-100` byggdes därför på en ren arbetskopia av arkivet. Patchen och commitserien provinstallerades var för sig på två nya uppackningar av samma B2-arkiv. Båda gav exakt samma filträd som leveransen, inklusive vid Git-normalisering av Windows-radslut.

| Kontroll | Utfall |
|---|---|
| Baslinjen före ändringar | 703 klienttester godkända. De tre externa originalpiloterna gick att öppna i B2:s webbläsarprov. |
| Leveransmaterial | 100 ursprungliga masterhashar och 200 webbhashar verifierade mot ägarens manifest. Tre pilot-JSON och sex pilotbilder byte-identiska med originalen. Ombyggnad från original gav samma kontrollfil. |
| B1:s importkontroll | 100 utkast validerade med `--check`. |
| Klient och lokal katalog | 703 klienttester, 27 B1-tester, fyra förhandsgranskningstester, tre katalogtester och fyra Python-tester godkända. |
| Chromium | Elva skärmformat från 320 × 568 till 2560 × 1080. Samtliga 100 profiler öppnades vid 1366 × 768 och 390 × 844. Kontroll av den faktiska bilden och dess proportioner, faktarutor och texter, fria kontroller, svenska och engelska namn, filtrerad bläddring och tomt resultat. Övriga skärmformat provade även ovanliga kroppsformer och de tre piloterna. Produktionsprovet öppnade Atlantis via gästmenyn och sökte igenom byggfilerna efter utkast och bilder. Alla tolv delprov och det omslutande testet passerade. |
| SQL i isolerad PostgreSQL 17.12 | Riktat skrivskyddat prov med 100 faktablad godkänt. Det använde projektets riktiga SQL för artregister, frödata, B1-publicering och läsfunktioner. 27 befintliga ID:n och 54 syntetiska artkopplingar med främmande nycklar var identiska före och efter B1:s dry-run. De 73 utkasten skapade inga registerrader. Både `anon` och `authenticated` fick tom lista och tomt detaljsvar för utkasten. |
| Befintliga B1-databastester | Nio utvalda prov passerade, inklusive identitetskonflikter, transaktionsåterställning och samtidiga revisioner på syntetiskt innehåll i testdatabasen. |
| Produktionsbygge, lint och hemlighetsskanning | TypeScript och Vite klarade bygget. Vite rapporterade storlek på befintliga programpaket. Lint avslutades med en befintlig React-varning i `MainMenuOverlay.tsx`. Hemlighetsskanningen godkändes. |

Den isolerade databasen använde en minimal pin-tabell som mål för registrets verkliga främmande nyckel. Det tionde B1-provet behöver Supabase Auth samt projektets riktiga RPC:er för att skapa en pin och favoritkopia. Det provet, full pgTAP och Supabase-HTTP-sviten återstår i komplett testmiljö. Docker och Podman saknades här. Den ordinarie klientens tester för pins och favoriter ingick i de 703 klientproven. Ingen anslutning gjordes till användarens Supabase-projekt.

Skärmproven kördes i Chromium med pekemulering på Linux. En fysisk Android-enhet, en verklig Windows-installation och produktionspublicering ingick inte i verifieringen. Inför publicering återstår också redaktionellt beslut för var och en av de 100 arterna. 58 har ett numeriskt representativt längdintervall och 26 ett viktintervall. För 37 av profilerna som saknar längdintervall finns i stället en separat uppgift om vanlig fångstlängd. Den privata artgranskningen visar exakt vilka uppgifter som återstår.
