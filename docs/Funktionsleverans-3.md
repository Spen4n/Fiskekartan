# Fiskekartan · Funktionsleverans 3

**Favoriter och kollapsbar artlista.** Underlaget är `Fiskekartan-FL2-komplett.zip`, med arkivrevision `51897ad962e00eafbd50066e4ee754f6cfa5ef29` på `feature/fiskekartan-funktioner`. Leveransen behöver en SQL-migrering. Installera den före den nya klienten.

## Installera i Windows

1. Öppna PowerShell i projektmappen med `package.json`. Lägg den nedladdade `Fiskekartan-FL3.patch` i mappen ovanför projektet. Kontrollera gren, revision och egna lokala ändringar.

   ```powershell
   git branch --show-current
   git log -1 --oneline
   git status --short
   git apply --check --ignore-space-change ..\Fiskekartan-FL3.patch
   ```

2. När kontrollen passerar, lägg in ändringarna. Vid konflikt visar Git vilka filer som skiljer sig. ZIP-paketet innehåller samma patch och kompletta versioner av de berörda filerna under `andrade-filer\`. Där går det att jämföra en berörd fil med den egna innan man integrerar lokala ändringar. Välj en av installationsvägarna.

   ```powershell
   git apply --ignore-space-change ..\Fiskekartan-FL3.patch
   git status --short
   ```

3. Använd projektets ordinarie Node-version och låsfil. Kör `npm ci` om beroendena saknas. FL3 tillför inga paket. För den **lokala testdatabasen** startar du Docker Desktop och kör följande. Projektets Supabase CLI använder den lokala databasen som standard för `migration up`.

   ```powershell
   npm run db:start
   npx supabase migration up
   ```

   Om er FL2-installation använder SQL Editor på en separat Supabase-instans, kontrollera att det är rätt projekt och att era FL1- och FL2-migreringar redan är installerade. Använd er vanliga backup eller återställningspunkt. Kör därefter hela `supabase/migrations/20261129100000_favourites.sql` en gång där och registrera versionen enligt ert befintliga migrationsflöde. Den vanliga installationen behöver ingen databasåterställning. SQL under `supabase/tests/` hör till den lokala provdatabasen.

4. Kör klientproven och produktionsbygget. Kör sedan serversviterna på den lokala teststacken i angiven ordning. Första serversviten installerar de hjälpfunktioner som nästa använder. För lagringsproven finns projektets anvisningar i `supabase/docs/local-testing.md`.

   ```powershell
   npm test
   npm run build
   npm run test:db:pgtap
   npm run test:db
   ```

5. Kontrollera att `VITE_SUPABASE_URL` och `VITE_SUPABASE_PUBLISHABLE_KEY` pekar på samma testprojekt som fick migreringen. Kör `npm run dev`. För fysisk Android mot den lokala stacken beskriver `supabase/docs/local-testing.md` projektets USB-anslutning via `adb reverse`.

## Så beter sig favoriterna

- **En annan fiskares offentliga plats.** *Add to favourites* anropar befintliga `favorite_pin`. Ett lyckat anrop skapar en privat kopia. Namn, beskrivning, fiskarter, koordinater, tillstånd och skaparens dåvarande 3D-design sparas. Originalets privata anteckning kopieras aldrig.
- **En egen fiskeplats.** Projektets tidigare stöd för egen favoritmarkering används. En egen markering skapar ingen extra pin och ger ingen popularitetspoäng. Att häva den behåller fiskeplatsen.
- **My Favourites.** Huvudmenyn på dator och mobil, den egna profilen och *My Fishing Spots* öppnar samma lista. Välj en rad för att se dess sparade design. *Open fishing spot* öppnar informationspanelen och *View on map* går till koordinaterna. Listan hämtar 24 rader per sida med en extra rad för att avgöra om nästa sida finns. Den fungerar även för kopior vars original har försvunnit.
- **Borttagning.** Från en offentlig originalpin används id:t på den inloggades kopia. Samma bekräftelse finns i kopian och i listan. Att ta bort kopian raderar också dess egna anteckningar och bilder uppladdade till just kopian. Delade bilder som fortfarande används av originalet eller någon annan kopia behåller sina referenser enligt bildsystemets regler.
- **Bilder när originalet ändras.** Om originalet blir privat spärras nya läsningar av dess bilder för kopians ägare. Om det åter blir offentligt kan kvarvarande aktiva bildreferenser visas igen. Om originalet raderas tas dess egna uppladdningar bort även från favoritkopior. Kopians sparade text, arter och design finns kvar. En tidigare utfärdad bildlänk kan fungera under återstoden av sin tio minuter långa giltighetstid.
- **Återkoppling och karta.** Klienten kontrollerar favoriten hos servern vid dubblett eller osäkert skrivsvar. Om även kontrollen misslyckas visas *Check favourite status*. Efter bekräftad ändring begär klienten en uppdatering av det aktiva kartutsnittet och en öppen publik pin läser om sitt antal. Andra öppna kartor hämtar vid förflyttning, återgång till synlig flik eller ordinarie 60-sekundersuppdatering. Representantens design och nivå följer FL2:s urval. Gränserna är 0–4, 5–24, 25–99 och 100+. Nivåerna finns i renderarens data.
- **Artlistan.** Områdesrubriken visar antalet unika arter och öppnas med tryck, Enter eller mellanslag. Artkorten har en egen rullyta på högst 38 procent av fönsterhöjden eller 18 rem, beroende på vilket som är minst. När man går tillbaka från ett artkort är listan fortfarande öppen. Nästa öppnade områdespanel börjar stängd. Rubrik, artnamn och tommeddelande följer dokumentets svenska eller engelska språk.

## Vad migreringen ändrar

`20261129100000_favourites.sql` ersätter definitionen av `favorite_pin(uuid)` och tillför tre personliga anrop. Den använder befintliga kopior, det unika indexet per användare och original samt databasens utlösare för räknaren. Den skriver inte om befintliga rader.

| Anrop eller behörighet | Syfte |
| --- | --- |
| `favorite_pin` | Låser originalet vid kopieringen och kontrollerar publicering, typ, konto och administrativ borttagning på servern. |
| `get_my_favorite` | Slår upp den inloggades egen markering eller kopia. Används också för att läsa tillbaka ett osäkert resultat. |
| `list_my_favorites` | Läser en sida av den inloggades samling. En kopia läses från sin egen sparade rad även när originalet är privat eller raderat. |
| `set_owned_favorite` | Kontrollerar ägarskap och radtyp. För en kopia återanvänds `delete_own_pin`. För ett eget original sätts önskat markeringsläge under radlås. |
| Direktläsning av `pins.is_favorite` | Tas bort för rollerna `anon` och `authenticated` så att skaparens personliga markering inte kan läsas på en offentlig pin. Eventuella egna klienter som läser kolumnen direkt behöver använda de personliga anropen eller `list_own_pins`. |

## Ändrade filer

Alla sökvägar är relativa till projektroten. Fullständiga filer finns i ZIP-paketet.

| Filer | Varför |
| --- | --- |
| `src/App.tsx`, `src/supabase/client.ts` | Ansluter favoritvyn och använder projektets befintliga Supabase-session. |
| `src/components/MainMenuItems.tsx`, `src/components/MainMenuOverlay.tsx`, `src/pins/MyFishingSpotsPanel.tsx` | Öppnar samma favoritlista från dator, mobil och den personliga platsvyn. |
| `src/profile/ProfilePanel.tsx`, `src/profile/ProfileView.tsx`, `src/profile/ProfilePanel.test.tsx` | Ersätter den egna profilens platshållare med en testad genväg. |
| `src/pins/favourites/favouritesApi.ts`, `FavouritesContext.ts`, `FavouritesProvider.tsx` i samma mapp | Läser och skriver via RPC, håller visning och meddelanden knutna till aktuell användare. |
| `src/pins/favourites/FavouriteAction.tsx`, `FavouritesPanel.tsx` i samma mapp | Spara, bekräfta borttagning, återhämta osäkra svar, visa och bläddra i listan. Återanvänder 3D-vyn och kartnavigeringen. |
| `src/pins/popup/PinPopup.tsx`, `PinPopupView.tsx`, `usePinPopupData.ts` i samma mapp | Kopplar rätt åtgärd till original och kopia och uppdaterar originalets visade antal. |
| `src/pins/zones/ZonePanel.tsx`, `src/pins/pins.css` | Tillgänglig rubrik, unik arträkning, avgränsad rullning och favoritlistans layout. |
| `src/pins/favourites/Favourites.test.tsx`, `favouritesApi.test.ts` i samma mapp, `src/pins/zones/MapDiscovery.test.tsx`, `ZonePanel.species.test.tsx` i samma mapp | Provar klientflöden, datafel, kartuppdatering, språk, tangentbord och stora artlistor. |
| `supabase/migrations/20261129100000_favourites.sql` | Databasändringen som beskrivs ovan. |
| `supabase/tests/database/00001_allowlist.test.sql`, `00990_favourite_actions.test.sql` i samma mapp, `supabase/tests/property/mapZones.http.test.ts` | Tillåtna roller, 48 nya pgTAP-kontroller och ett nytt HTTP-prov med samtidiga skrivningar via riktiga Auth-sessioner. |
| `docs/Funktionsleverans-3.md` | Den här installationsguiden och acceptansproven. |

## Manuella acceptansprov

Använd en testdatabas, två bekräftade konton **A** och **B** i separata webbläsarprofiler och ett privat fönster för **Gäst**. Kör på den platta kartan. Använd disponibla testplatser i de steg som raderar en pin.

| Prov | Gör så här | Godkänt resultat |
| --- | --- | --- |
| 1. Skapa provplatser | A skapar två offentliga platser nära varandra, med olika namn, och en privat plats. Lägg till beskrivning, fiskarter, ett foto och en privat anteckning på den offentliga plats som ska sparas. Anteckna dess namn, design och hjärtantal före testet. | B och Gäst kan öppna de offentliga platserna. Den privata platsen och A:s anteckning syns bara för A. |
| 2. Spara och prova dubblett | Öppna samma offentliga original i två B-flikar. Använd *Add to favourites* nära samtidigt. Uppdatera båda och öppna *My Favourites*. | Exakt en privat kopia finns. Originalets hjärtantal ökar med ett. Gäst får en inloggningshänvisning. A och Gäst kan inte öppna B:s kopia. |
| 3. Öppna och navigera | B väljer kopian i *My Favourites*, granskar förhandsvisningen och använder först *Open fishing spot*, sedan *View on map*. Prova också genvägarna från profilen och *My Fishing Spots*. | Namn och sparad 3D-design stämmer. Kartan går till rätt plats. Filtret *Map spots → My favourites* låter B hitta kopian även när en annan pin leder zonen. |
| 4. Verifiera ögonblickskopian | B skriver en egen privat anteckning på kopian. A ändrar originalets namn, beskrivning och artlista samt byter egen pin-design. Stäng och öppna både original och kopia på nytt. | Originalet visar de nya värdena. B:s kopia visar det gamla namnet, den gamla texten, de gamla arterna och den gamla designen samt B:s egen anteckning. |
| 5. Privat original och bilder | B laddar även upp ett eget foto till kopian. A gör originalet privat. Öppna kopian på nytt som B och hämta området på nytt som Gäst. Publicera sedan originalet igen. | När originalet är privat döljs dess bild och pin från obehöriga vid nya hämtningar. B behåller sin kopia och sitt eget foto. Efter återpublicering kan det kvarvarande originalfotot visas igen. |
| 6. Avbryt och ta bort | B väljer *Remove from favourites*, avbryter och kontrollerar listan. Upprepa och välj *Confirm removal*. Hämta originalet och kartan på nytt. | Avbryt behåller kopian och antalet. Bekräftelse tar bort B:s kopia ur listan och från B:s favoritfilter. Originalet och dess bild finns kvar. Hjärtantalet är tillbaka på utgångsvärdet. |
| 7. Otillgängligt original | B sparar igen. A gör originalet privat. B tar bort via favoritlistan. A publicerar och kontrollerar antalet. Upprepa med en ny kopia men låt A radera testoriginalet före B:s borttagning. | B kan ta bort kopian i båda fallen. Efter privatläget och återpubliceringen är antalet tillbaka på utgångsvärdet. Efter radering av originalet går kopians sparade text fortfarande att öppna fram till B:s egen borttagning. |
| 8. Zonrepresentanten | Använd två offentliga original i samma zon med noll favoriter. Välj i områdets platslista det original som **inte** är representant. Låt motparten spara det. För att se designbytet tydligt kan A och B äga var sitt original med olika 3D-designer. Använd en ny områdeshämtning hos Gäst med bara offentliga pins. Ta sedan bort favoriten. | Platsen med en favorit vinner och dess design används. Efter borttagning återkommer den tidigare vinnaren vid lika antal. Den aktiva kartan uppdateras hos den som ändrade sin favorit. |
| 9. Egen markering och utloggning | B markerar en egen normal pin och tar bort markeringen igen. Logga ut med den personliga listan öppen och logga sedan in som A. | B:s egen pin finns kvar och dess publika hjärtantal ökar inte. B:s privata lista och kopior visas aldrig för A eller Gäst. |
| 10. Många arter på dator och mobil | Skapa två nya offentliga pins i samma zon. Ange 15 arter på den första och andra arter samt några gemensamma på nästa så att unionen är över 15. Lägg en ytterligare art enbart på en privat pin i zonen. Öppna området som A, B och Gäst. | Sektionen startar stängd och räknar bara de unika arterna på de offentliga originalen. Pilen byter riktning. Tryck, Enter och mellanslag fungerar. Rulla till sista kortet, öppna det och gå tillbaka. Platslistan går att nå, även i stående mobil och liggande läge. |
| 11. Språk, tom lista och fel | Prova appens dokumentspråk `en` och `sv` (vid behov via webbläsarens utvecklarverktyg före ny öppning). Testa noll och en art samt en tom favoritsamling. Koppla tillfälligt från nätet, öppna listan och anslut igen. | Engelska visar *Fish in This Area (1 species)*. Svenska visar *Fiskar i området (1 art)* och *0 arter*. Tom lista förklaras. Efter läsfel går listan att hämta igen. Vid osäkert skrivsvar går det att kontrollera status utan att skickad ändring behöver upprepas. |

## Verifiering och kvarstående begränsningar

- ZIP-underlaget gav **572 godkända klienttester** före ändring. Leveransen ger **591 godkända klienttester i 81 filer**. TypeScript och Vites produktionsbygge passerade. Lint gav en tidigare varning i huvudmenyns profileffekt. Bygget varnar sedan tidigare för storleken på kartans JavaScript-paket.
- Layouten mättes med den renderade React-panelens HTML och projektets CSS i en separat webbmotor. Med 27 befintliga arter provades öppen och stängd panel i 320 × 568, 390 × 844, 844 × 390 och 1280 × 800. Sista kortet gick att nå på alla fyra. Korten hade jämn höjd, utan delade artnamnsord eller horisontellt överflöde. De två bredaste vyerna fick två kolumner. Fysisk mobil med pekinmatning och verklig 3D-rendering återstår.
- **Serververifiering återstår.** Den lokala PostgreSQL-porten 54322 avvisade anslutningen och Docker och Podman saknades. pgTAP kunde inte starta. Den fulla integrationskörningen nådde heller ingen databas. Miljöns automatiska godkännandegranskning stoppade dessutom ett oväntat försök till extern PostHog-telemetri under det kommandot. De nya roll-, bild-, samtidighets- och räknarproven måste fortfarande köras lokalt, liksom tidigare öppna serverprov från FL1 och FL2. Ingen migrering har applicerats på ert Supabase-projekt här.
- De automatiserade klientproven använder ersättningar för servern. De verifierar bland annat att återhämtningen inte skapar en andra skrivning, att kartan hämtas en gång per bekräftad ändring och att en misslyckad hämtning av hjärtantalet inte visar den gamla siffran. Verklig samtidighet, prestanda i en tät produktionskarta och fysisk mobil under nätavbrott återstår att bedöma i er miljö.
