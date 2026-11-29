# Fiskekartan · Funktionsleverans 6

Basen är det bifogade arkivet `Fiskekartan-FL5-komplett.zip`. Arkivets Git-revision är `e6f0db883010662624b60ef33380912fd923b9b9`. Leveransen innehåller en Git-patch, den här guiden och alla 26 ändrade eller nya filer under `andrade-filer/`.

**Ingen SQL-migrering eller ny npm-installation behövs i ett redan fungerande FL5-projekt.** Den nya SQL-filen är ett automatiserat prov för en separat testdatabas.

## Installera på Windows

1. Packa upp leveranspaketet utanför projektet. Lägg patchen en nivå ovanför projektmappen. Öppna PowerShell i Fiskekartans projektrot. Kontrollera grenen, revisionen och eventuella egna ändringar.

   ```powershell
   git branch --show-current
   git rev-parse HEAD
   git status --short
   git apply --check --ignore-space-change ..\Fiskekartan-FL6.patch
   ```

2. När kontrollen lyckas, applicera patchen. Om en senare lokal ändring gör att kontrollen misslyckas visar `andrade-filer/` de berörda filerna i fulltext för jämförelse.

   ```powershell
   git apply --ignore-space-change ..\Fiskekartan-FL6.patch
   npm test
   npm run build
   ```

   Om beroendena saknas, kör först `npm ci` med samma Node-miljö som för FL5. För manuell provning, starta klienten med `npm run dev`. Ett konto med tillhörande rad i `public.user_settings` behövs för att spara ett förval.

## Så fungerar de två tilläggen

**Options → Default visibility for new fishing spots** läser det inloggade kontots inställning. Välj **Private** eller **Public** och tryck på **Save default visibility**. För Public visas vad gäster och andra användare kan se. Appen bekräftar sparandet först när Supabase skickat tillbaka den uppdaterade raden. Om förbindelsen bryts går det att försöka igen, även att uttryckligen återgå till Private. **Authenticator** finns kvar under Options.

Varje nytt skapandeformulär hämtar förvalet på nytt. Det gäller både ett kartklick och **Use My Location → Continue to details**. Under inläsningen visas Private. Den som vill spara direkt kan välja synligheten själv, även genom att välja den redan markerade Private. Ett senare svar kan inte skriva över det valet. Vid läsfel går det att fortsätta med Private. När användaren justerar positionen på kartan bevaras formulärets val. Knappen **Save fishing spot** skickar alltid den synlighet som formuläret visar.

**Fishing permit information (optional)** finns under den obligatoriska fiskekortsfrågan vid skapande och redigering. Fältet kan användas för alla tre svaren. Räknaren följer databasens 500 Unicode-kodpunkter, inklusive radbrytningar. Ägaren kan tömma fältet. Ett tomt fält sparas som `NULL`. Informationspanelen visar svaret på fiskekortsfrågan i huvudet och eventuell kompletterande text i en egen läsbar sektion. Texten återges som vanlig text. [PostgreSQL om char_length](https://www.postgresql.org/docs/17/functions-string.html)

### Befintligt serverstöd

| Funktion | Kodväg och avgränsning |
|---|---|
| Personligt förval | Läsning och uppdatering använder den delade Supabase-klienten, det aktuella konto-ID:t och endast kolumnen `user_settings.default_pin_visibility`. Tabellens befintliga ägarpolicyer gäller. Nya konton får `private` av databasen. |
| Ny pin | `create_pin` får uttryckligt `p_visibility` och `p_permit_info`. Det förhindrar att serverns eget förval av misstag används när formuläret visas i privat reservläge. |
| Redigering | `save_pin_edit` får ändrad fiskekortstext, inklusive `null` vid tömning, i samma atomära anrop som övriga ändringar. Databasens ägarkontroll och längdgräns gäller. |
| Favoritkopia | Befintliga `favorite_pin` kopierar `permit_info` vid favoritmarkeringen. Senare ändringar gäller den redigerade pinnen. Ägaren kan redigera sin privata kopia. |

## Serverprov i separat testinstans

Använd den disponibla stacken från FL5. Den använder API-port `55321` och databasport `55322`. Följande startar en ny stack med Docker Desktop. Om ni redan kör en märkt, disponibel FL5-stack på dessa portar kan ni sätta `$lab` till dess projektmapp i stället och kopiera `supabase/tests/database/01030_pin_defaults_and_permits.test.sql` till motsvarande testmapp där. Kör från Fiskekartans projektrot.

```powershell
$lab = & .\scripts\New-FL5TestStack.ps1
$cli = (Resolve-Path .\node_modules\.bin\supabase.cmd).Path
$env:FL5_TEST_STACK = $lab
$env:FL5_TEST_DB_URL = 'postgresql://postgres:postgres@127.0.0.1:55322/postgres'
$tap = @(
  'supabase/tests/database/00000_helpers.test.sql'
  'supabase/tests/database/00001_allowlist.test.sql'
  'supabase/tests/database/00200_security_meta.test.sql'
  'supabase/tests/database/01000_creation_coordinates.test.sql'
  'supabase/tests/database/01010_map_preview.test.sql'
  'supabase/tests/database/01020_moderation.test.sql'
  'supabase/tests/database/01030_pin_defaults_and_permits.test.sql'
)
& $cli --workdir $lab test db @tap
npm run test:db -- supabase/tests/property/pinDefaultsHttp.test.ts supabase/tests/property/moderationHttp.test.ts supabase/tests/property/moderationConcurrency.test.ts
```

FL6-filen ska visa **27 utförda pgTAP-kontroller**. Den använder syntetiska konton och `ROLLBACK`, och hoppar över provningen om märkningen för den separata instansen saknas. HTTP-provet skapar disponibla konton i teststacken och använder två separata klienter, utloggning, ny inloggning samt försök som en annan användare och gäst. Vitest ska visa **fyra utförda integrationsfall**, varav ett nytt för FL6. En överhoppad körning ger inget besked om serverfunktionerna. Kommandot `& $cli --workdir $lab stop` stoppar den disponibla stacken när ni är klara.

## Manuell acceptans på dator och Android

Använd två testkonton, A och B, och en utloggad webbläsarprofil. Använd en disponibel plats om ni gör den offentlig under provet.

| Prov | Förväntat resultat |
|---|---|
| Öppna Options på ett nytt konto. Välj Public och spara. Logga ut och logga in som A på en annan enhet. | Kontot började med Private. Options och nästa nya formulär visar därefter Public. Varningen nämner exakta koordinater och gäster. |
| Sätt Private i ett enskilt skapandeformulär och spara pinnen. Öppna ett nytt formulär. | Den sparade pinnen är privat och går bara att öppna som dess ägare. Nästa formulär har fortfarande Public som förval. Äldre pins och favoritkopior har kvar sin synlighet. |
| På Android, tryck **Use My Location**, kontrollera kartpunkten och välj **Continue to details**. Justera punkt, avbryt en gång och spara sedan ett nytt försök. | GPS och granskning skapar ingen pin på egen hand. Förval och manuella val visas korrekt. En sparad pin hamnar på den senast valda punkten. |
| Prova långsam eller avbruten anslutning när ett formulär öppnas. Välj Private innan svaret kommer. Bryt även anslutningen när ett nytt förval sparas under Options. | Ett sent svar behåller ditt manuella val. Ett läsfel ger privat reservläge. Ett osäkert sparresultat visas med en möjlighet att försöka igen. |
| Ange tillståndstext med radbrytning. Prova Yes, No och Don't know. Klistra in över 500 tecken. Spara. | Frågan kräver fortfarande ett svar. Tilläggstexten är frivillig. Räknaren stannar på 500. Informationspanelen går att läsa på smal skärm. |
| Lägg till text på en äldre pin. Ändra den, töm fältet helt och öppna pinnen på nytt efter varje sparande. | Ändringen visas. Vid tömning försvinner textsektionen och svaret på fiskekortsfrågan finns kvar. |
| A publicerar tillståndstexten ”Regel A”. B sparar en favorit. A ändrar till ”Regel B”. | B ser ”Regel A” på sin privata kopia och ”Regel B” på originalet. Gästens offentliga panel visar ”Regel B”. B kan bara redigera sin egen kopia. |

## Verifiering och begränsningar

- **Klient och bygge.** Utgångsarkivet klarade 656 klienttester här. FL6 klarade 686 av 686, TypeScript och produktionsbygget. Befintlig lintvarning i `MainMenuOverlay` och byggvarningen för stora JavaScript-paket kvarstår.
- **Layout.** Nio nya kontroller för Options, skapandeformulär och popup samt 72 tidigare kart- och modereringskontroller passerade i Qt WebEngine. De nya proven använder 320 × 568, 760 × 360 och 1280 × 800 CSS-pixlar. De kan köras från `/tests/browser/pin-options.html` på Vites lokala adress. På den smalaste storleken har FL5:s skapandeformulär redan 13 px horisontellt överhäng i testmotorn. Det nya fältet ökar inte detta. Fysisk Android och Windows återstår som manuella prov.
- **Databas.** Den separata Supabase-stacken kunde inte starta här eftersom Docker och Podman saknas. pgTAP och HTTP-filerna försökte ansluta till den separata testporten. Inga serverfall kördes. FL6:s 27 pgTAP-prov och det nya HTTP-provet återstår därför, liksom en ny körning av FL4-/FL5-regressionerna mot servern. Era tidigare lokala resultat för FL5 var 116 riktade databastester och tre integrationsfall. De gäller FL5-revisionen.
- **Paket.** Patchen kontrollerades och applicerades på nya uppackningar av FL5-arkivet med ursprungliga radslut, LF och Gits Windows-inställning. De ändrade filerna jämfördes mot leveransen och övriga arkivfiler jämfördes byte för byte.

## Ändrade filer

| Område | Filer och syfte |
|---|---|
| Options och databasanslutning | `src/App.tsx`, `src/components/MainMenuOverlay.tsx`, `src/supabase/backend.ts`, `src/supabase/client.ts`, `src/pins/PinVisibilityOptions.tsx`, `src/pins/usePinVisibilityPreference.ts`, `src/pins/pinSettingsApi.ts` kopplar kontots förval till den delade klienten och de befintliga menyerna. |
| Formulär och popup | `src/pins/forms/CreatePinForm.tsx`, `EditPinForm.tsx`, `PinFormFields.tsx`, `src/pins/api.ts`, `src/pins/popup/PinPopup.tsx`, `PinPopupView.tsx` hanterar val, inmatning, återkoppling och visning. |
| Klientprov | `src/pins/PinVisibilityPreference.test.tsx`, `pinSettingsApi.test.ts`, `forms/CreatePinForm.text.test.tsx`, `forms/EditPinForm.photos.test.tsx`, `placement/GpsPlacement.test.tsx` och `popup/PinPopup.test.tsx` provar beteendet och de nya etiketterna. |
| Server- och layoutprov | `supabase/tests/database/01030_pin_defaults_and_permits.test.sql`, `supabase/tests/property/pinDefaultsHttp.test.ts`, `disposableHttpClients.ts`, `moderationHttp.test.ts`, `tests/browser/pin-options.html` och `pin-options.tsx`. FL5- och FL6-proven delar hjälpkod för testkonton i den disponibla instansen. |
| Integration | `docs/FL6-pinsystem.md` är denna guide. |
