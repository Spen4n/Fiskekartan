# Fiskekartan · Funktionsleverans 4

Med **Use My Location** kan en inloggad användare placera en ny fiskeplats med en engångsavläsning från enheten. Kartan visar en flyttbar utkastspinne och en uppskattning av noggrannheten. Användaren kan dra pinnen eller trycka på kartan, fortsätta till formuläret och spara. **Save fishing spot** skapar platsen med det senaste valet. **Private (default)** är förvalt.

Underlaget är `Fiskekartan-FL3-komplett.zip` med arkivrevision `6d372300352a5ad796f1d294ddc1ddbbe155f036` på `feature/fiskekartan-funktioner`. FL4 använder befintliga paket, API:er och databasschema. Installation kräver endast klientändringarna.

## Installation i Windows

1. Lägg `Fiskekartan-FL4.patch` i mappen **ovanför** projektet. Öppna PowerShell i projektets rot, där `package.json` finns. Kontrollera gren, senaste commit, lokala ändringar och att patchen går in på ert underlag.

   ```powershell
   git branch --show-current
   git log -1 --oneline
   git status --short
   git apply --check --ignore-space-change ..\Fiskekartan-FL4.patch
   ```

2. När kontrollen lyckas, kör följande två kommandon. Om Git rapporterar en konflikt, jämför den utpekade filen med motsvarande fil under `andrade-filer\` i ZIP-paketet och integrera era lokala ändringar. ZIP-filen innehåller även patchen och denna guide. Välj en installationsväg.

   ```powershell
   git apply --ignore-space-change ..\Fiskekartan-FL4.patch
   git status --short
   ```

3. Använd projektets ordinarie Node-miljö och FL3-konfiguration för Supabase. Kör `npm ci` om beroendena saknas. Starta därefter klienten.

   ```powershell
   npm test
   npm run build
   npm run dev
   ```

4. Öppna `http://localhost:5173` på datorn. För Android med lokal Supabase kan ni använda projektets USB-anslutning. Aktivera USB-felsökning på telefonen, anslut den och kör följande på datorn. Öppna sedan **samma localhost-adress på telefonen**. Med projektets vanliga lokala `VITE_SUPABASE_URL=http://127.0.0.1:54321` når den även API:t. En HTTPS-installation fungerar också. Vanlig HTTP till datorns LAN-adress ger normalt ingen platsbehörighet. [MDN om säkra webbsammanhang](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts)

   ```powershell
   adb reverse tcp:5173 tcp:5173
   adb reverse tcp:54321 tcp:54321
   ```

### Kör de separata serverproven

FL4 har **ingen SQL-migrering**. Filen under `supabase/tests/database/` är ett pgTAP-prov. Använd en separat lokal testinstans med projektets migreringar till och med FL3. Starta Docker Desktop och teststacken enligt projektets vanliga rutiner. Kör följande från roten av den projektkopia som hör till testinstansen.

```powershell
npm run test:db:pgtap -- supabase/tests/database/00000_helpers.test.sql supabase/tests/database/01000_creation_coordinates.test.sql
```

Den första filen installerar projektets testhjälpare. Den andra kör **14 kontroller** med två nyskapade syntetiska konton, en egen restriktionspolygon och ett känt kartutsnitt. Provet avslutas med `ROLLBACK`. När ni vill jämföra hela serverbaslinjen på testinstansen är ordningen `npm run test:db:pgtap` och därefter `npm run test:db`. Installationen och GPS-provet kräver ingen återställning av den befintliga databasen.

## Placering och integritet

- **Manuell placering.** Zooma till platt karta, nivå 7 eller högre. **+** följt av ett kartklick öppnar formuläret direkt. På dator fungerar också högerklick och **Add Fishing Spot**.
- **En avläsning per tryck.** **+ → Use My Location** anropar webbläsarens `getCurrentPosition`. Webbläsaren hanterar behörigheten. Kartan centreras och zoomar vid behov till nivå 12. Den guldfärgade utkastspinnen är ett lokalt MapLibre-handtag. Den tar ingen plats bland zonernas 3D-pins och har inget databas-ID.
- **Granskning.** Utkastet visar koordinater och en uppskattning i meter när enheten lämnar användbar noggrannhet. Efter en manuell justering försvinner GPS-uppskattningen. **Continue to details** öppnar formuläret. **Adjust on map** låter användaren återvända och behålla redan ifyllda fält och valda bilder.
- **Avbrott och fel.** Användaren kan välja en plats på kartan även medan avläsningen väntar. Ett sent svar efter kartval, påbörjad dragning, avbrott eller kontobyte ignoreras. Efter nekat tillstånd spärras GPS-knappen för det pågående utkastet. Efter att webbplatsens behörighet ändrats kan användaren starta en ny placering. Vid tillfälliga fel kan användaren själv försöka igen.
- **Tidsgränser och kartgräns.** Webbläsaren får 15 sekunder för själva avläsningen. Appen slutar vänta efter 30 sekunder även om behörighetsfrågan fortfarande visas. Webbläsarens egen fråga kan ligga kvar efter avbrott. En position bortom den platta Mercatorkartans latitudgräns, cirka ±85,0511°, ger ett meddelande och möjlighet till manuellt val. [W3C om tidsgränsen för platsavläsning](https://www.w3.org/TR/geolocation/#timeout-member)
- **Sparande och publicering.** Först vid **Save fishing spot** överförs de valda koordinaterna till befintliga `create_pin`. Serverns koordinatgränser och regler för publicering i restriktionsområden gäller där. Den sparade positionen är permanent. Valet **Public** upplyser om att även gäster kan se exakta koordinater. Samma upplysning visas om en privat pin senare görs offentlig.
- **Vilka data används?** Utkastet finns i minnet. Noggrannhet, höjd, riktning, hastighet och avläsningstid sparas inte med pinnen. FL4 skapar ingen platshistorik och skickar inget GPS-objekt till analys eller telemetri. När kartan centreras hämtar kartklienten som tidigare kartplattor och synliga zoner för det nya utsnittet. Kartutsnittet kan därför framgå av ordinarie läsanrop även vid avbruten placering.

## Ändrade filer

| Fil | Ändring |
| --- | --- |
| `src/pins/PinTools.tsx` | GPS-knapp, status, granskning och avslut när användaren lämnar kartan eller byter konto. |
| `src/pins/placement/usePinPlacement.ts` | Samlar kartklick, GPS och manuell justering kring ett utkast. Ogiltigförklarar äldre förfrågningar. |
| `src/pins/placement/deviceLocation.ts` | Läser position på begäran, validerar koordinater och översätter enhetsfel till användarmeddelanden. |
| `src/pins/placement/DraftPinMarker.tsx` | Kopplar en dragbar, tillfällig markör till kartan och städar bort den när granskningen avslutas. |
| `src/pins/forms/CreatePinForm.tsx` | Bevarar formuläret vid justering och sparar det senaste koordinatvalet. |
| `src/pins/forms/PinFormFields.tsx` | Visar upplysningen om exakta koordinater vid valet Public. |
| `src/pins/pins.css` | Anpassar placeringens kontroller för mobil och dator och håller den valda kartpunkten synlig. |
| `src/pins/placement/GpsPlacement.test.tsx` | Provar hela skapandeflödet med simulerade enhetssvar, fel, avbrott och försenade svar. |
| `src/pins/popup/PinPopup.test.tsx` | Kontrollerar att öppning och redigering av en sparad pin inte läser GPS eller erbjuder flytt. Kontrollerar även publiceringsupplysningen. |
| `supabase/tests/database/01000_creation_coordinates.test.sql` | Provar lagring, permanenta koordinater, restriktionsområde och sekretess i både tabell och kart-API. |
| `docs/Funktionsleverans-4.md` | Denna installationsguide och acceptansplan. |

## Manuella acceptansprov

Använd två testkonton, A och B, samt ett utloggat fönster. För publiceringsprovet kan ni använda en simulerad eller manuellt vald testpunkt. Ge varje skapad testpin ett särskiljande namn så att den går att följa mellan sessionerna.

| Prov | Gör så här | Godkänt när |
| --- | --- | --- |
| 1. Första behörighetsfrågan, dator och Android | Sätt webbplatsens platstillstånd till *Fråga*. Öppna kartan, logga in som A, öppna en befintlig pin och tryck sedan **+**. Tryck till sist **Use My Location**. | Den första platsfrågan kommer vid GPS-knappen. Efter *Tillåt* centreras kartan och visar en preliminär pin med koordinater och noggrannhet eller besked om okänd noggrannhet. |
| 2. Redan tillåten behörighet | Avbryt och starta om med platstillståndet kvar. Flytta kartan innan du trycker på GPS-knappen. | Kartan flyttar inte till enheten förrän knappen trycks. Webbläsaren får återanvända det beviljade tillståndet. |
| 3. Flytta före sparande | Dra utkastspinnen med mus och sedan med finger. Tryck även på en annan punkt. Välj **Continue to details**, fyll i namn och fiskekort, välj eventuellt en bild och använd **Adjust on map**. | Koordinaterna följer den senaste punkten. Noggrannheten från GPS försvinner vid manuellt val. Uppgifter och eventuell bild finns kvar när du återgår. Kontrollera stående och liggande mobil. |
| 4. Avbryt och sena svar | Avbryt dels under granskning, dels från det ifyllda formuläret. Prova också manuell placering eller avbrott medan en avläsning väntar. På dator kan en obesvarad, icke-blockerande behörighetsfråga användas för att fördröja svaret. | Ingen post skapas i **My Fishing Spots**. Ett senare svar påverkar varken kartan, den manuella punkten eller nästa utkast. Om webbläsaren låser interaktionen under sin fråga täcks ordningsfallen även av klienttesterna. |
| 5. Nekat tillstånd och fel | Neka platsåtkomst. Prova även med enhetsplats avstängd eller en simulerat otillgänglig position på datorn. Låt en behörighetsfråga stå obesvarad över 30 sekunder. | Varje fel ger begriplig återkoppling. Avslag ger ingen automatisk ny fråga. Välj en manuell punkt och spara en privat plats på vanligt sätt. |
| 6. Privat skapande och låsta koordinater | Som A, skapa via GPS, justera till en känd punkt och låt **Private (default)** vara valt. Spara och öppna platsen via **My Fishing Spots**. Öppna sedan redigeringen. | Först efter **Save fishing spot** finns platsen i listan. Kartan visar den vid den sist valda punkten. Redigeraren erbjuder vanliga pinuppgifter och saknar koordinatfält och flyttknapp. |
| 7. Privat läsning, två konton och gäst | Som B respektive gäst, hämta samma utsnitt på nytt. Kontrollera även klustrets områdeslista. På dator kan svaren från `get_map_zones` och `get_map_zone_detail` granskas i nätverkspanelen med testpinnens ID. | A kan öppna sin privata pin. Varken B eller gästen får testpinnens ID eller dess privata position. |
| 8. Publicering och visibilitetsbyte | Skapa en plats på en vald testpunkt med **Public**. Läs upplysningen, spara och öppna den som B och gäst. Gör platsen privat som A och hämta utsnittet på nytt i de andra sessionerna. | Valet upplyser om exakta koordinater före sparandet. B och gäst ser den offentliga platsen. Efter bytet saknas originalet vid deras nya hämtningar. |
| 9. Ordinarie kartfunktioner | Placera en pin med **+** och kartklick utan GPS. Prova också högerklick på dator. Öppna en sparad 3D-pin, en annan användares offentliga pin, dess favoritkopia och en zon med flera platser. | Manuellt skapande fungerar direkt. Förhandsvisning, popup, favoriter och zoner fungerar som i FL3. Utkastet dyker aldrig upp som favorit eller klustermedlem. |

## Verifieringsresultat

På FL3-underlaget passerade **591 av 591 klienttester**. Efter FL4 passerade **619 av 619** i 82 testfiler, inklusive befintliga prov för manuell placering, popup, bilder, favoriter och zoner. TypeScript och produktionsbygget med Vite passerade. Lint rapporterade en befintlig varning i `MainMenuOverlay.tsx`. Vite rapporterade stora befintliga JavaScript-paket.

I en webbrenderare kontrollerades utkastets formulärkontroller i fem skärmstorlekar, från 320 × 568 till 1280 × 800, även 568 × 320 och 844 × 390 i liggande läge. Knapparna var minst 44 CSS-pixlar höga och granskningspanelen höll kartans mitt fri i samtliga prov. Geolokalisering och kartans kamerahändelser simulerades i klientproven. Den faktiska platsdialogen på Windows och Android, enhetens GPS-noggrannhet och dragning på en fysisk telefon återstår att verifiera.

**Serververifieringen återstår.** Körningen av det riktade pgTAP-provet stoppades när den lokala PostgreSQL-porten `127.0.0.1:54322` avvisade anslutningen. Docker och Podman saknades. Inga av de 14 serverkontrollerna kördes, och HTTP-integrationsproven kördes inte mot en verklig instans. Er senast rapporterade FL3-körning var **841 av 851**. Orsaken till de tio äldre felen är fortfarande obekräftad.
