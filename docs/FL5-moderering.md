# Fiskekartan · Funktionsleverans 5

Utgångsarkivet är `Fiskekartan-UI-komplett.zip`, revision **`8e945b701f683fcb6232861c57cdfd7c448cfd78`**. Samtliga 422 filer överensstämmer med föregående UI-leverans efter normalisering av radslut. ZIP-filens Git-kommentar anger revisionen. Den innehåller ingen Git-objektdatabas, och någon ansluten fjärrgren fanns inte tillgänglig för en oberoende kontroll av grenens senaste commit. Kommandona nedan visar den lokala revisionen.

**Prova permanenta åtgärder i det separata testprojektet först.** Paketet innehåller den samlade patchen, denna guide och de 34 ändrade eller nya filerna i fulltext under `andrade-filer`. De två SQL-migreringarna ingår. Själva installationen raderar inga befintliga pins, bilder eller konton.

## Integration på Windows

1. Lägg patchen en nivå ovanför projektet. Öppna PowerShell i projektmappen. Jämför utdata med grenen `feature/fiskekartan-funktioner` och revisionen ovan. Om ni har egna senare ändringar kan ni jämföra de berörda filerna före applicering.

   ```powershell
   git branch --show-current
   git log -1 --format=%H
   git status --short
   git apply --check --ignore-space-change ..\Fiskekartan-FL5.patch
   git apply --ignore-space-change ..\Fiskekartan-FL5.patch
   ```

2. Använd projektets befintliga Node-miljö. Kör `npm ci` om beroendena saknas, sedan `npm test` och `npm run build`. FL5 tillför inga npm-beroenden.

3. Starta Docker Desktop. Kör följande från projektroten. Skriptet skapar en ny tillfällig projektmapp, ett unikt Supabase-projekt-ID, egna containrar och volymer. Det använder databasport **55322**, API-port **55321**, Studio-port **55323** och e-posttestport **55324**. Det kopierar kod och migrationer till testprojektet, stänger av projektets seed-filer och väljer städarbetarens Vault och databascontainer utifrån det nya projekt-ID:t. Om en port är upptagen avbryter uppstarten. Befintliga projekt stoppas inte.

   ```powershell
   $lab = & .\scripts\New-FL5TestStack.ps1
   $cli = (Resolve-Path .\node_modules\.bin\supabase.cmd).Path
   & $cli --workdir $lab migration list
   $env:FL5_TEST_STACK = $lab
   $env:FL5_TEST_DB_URL = 'postgresql://postgres:postgres@127.0.0.1:55322/postgres'
   ```

4. Kör de riktade serverproven i den nya instansen. Hjälparna och listan över tillåtna API-rättigheter installeras bara i testdatabasen. Samtidighetsproven och HTTP-provet lämnar disponibla testkonton och testposter i denna instans. pgTAP-provet för moderering använder en transaktion med `ROLLBACK`. Det hoppar över sina raderingsfall om testprojektets särskilda markering saknas.

   ```powershell
   & $cli --workdir $lab test db supabase/tests/database/00000_helpers.test.sql supabase/tests/database/00001_allowlist.test.sql supabase/tests/database/00200_security_meta.test.sql supabase/tests/database/01000_creation_coordinates.test.sql supabase/tests/database/01010_map_preview.test.sql supabase/tests/database/01020_moderation.test.sql
   npm run test:db -- supabase/tests/property/moderationConcurrency.test.ts supabase/tests/property/moderationHttp.test.ts
   ```

   Kontrollera att FL5-SQL-provet faktiskt kör **76 kontroller** och att de tre integrationsfallen körs. Samtidighetsproven väntar tills PostgreSQL rapporterar en verklig låskonflikt mellan två anslutningar. HTTP-provet använder teststackens faktiska Auth, PostgREST, en gäst, bekräftade engångskonton och en ny TOTP-faktor. Det verifierar även åtkomst efter återkallad roll. Det vanliga kommandot `npm run test:db` innehåller äldre sviter med annan anslutningskonfiguration. De två uttryckliga filsökvägarna ovan håller FL5-körningen i testprojektet.

5. Rikta webbklienten till testinstansen i samma PowerShell-fönster. Kommandot läser enbart den publika klientnyckeln till Vites miljö. Testinstansens servernyckel ska aldrig läggas i en `VITE_`-variabel eller delas i en testutskrift.

   ```powershell
   $publicLine = & $cli --workdir $lab status -o env 2>$null | Where-Object { $_ -match '^ANON_KEY=' } | Select-Object -First 1
   if (!$publicLine) { throw 'Den lokala teststackens publika nyckel saknas.' }
   $env:VITE_SUPABASE_URL = 'http://127.0.0.1:55321'
   $env:VITE_SUPABASE_PUBLISHABLE_KEY = ($publicLine -replace '^ANON_KEY=', '').Trim('"')
   npm run dev
   ```

   Öppna appens adress från Vite. På samma adress finns `/tests/browser/moderation.html` och `/tests/browser/map-preview.html`. De visar resultaten för sex modereringslayouter respektive 66 tidigare kartlayoutkontroller. Stäng testservern med Ctrl+C. Kommandot `& $cli --workdir $lab stop` stoppar endast testprojektet. Använd ett nytt PowerShell-fönster för att gå tillbaka till ert vanliga projekts miljö.

6. Efter godkända acceptansprov granskar ni migrationerna i versionsordning. Inför installation i en bestående miljö, ta er ordinarie databasbackup och kontrollera även backup av själva Storage-filerna. En databasbackup ensam återställer inga borttagna bildfiler. Kontrollera målprojekt och migrationslista. Använd sedan projektets vanliga migrationsrutin för just den instansen. Installera `20261129213000_moderation_cases.sql` och `20261129214000_moderation_actions.sql` före den nya klienten. Inga testhjälpare ska installeras i publik drift. Om klienten behöver backas kan den föregående UI-versionen köras mot det utökade schemat.

## Första administratören och rollfördelningen

1. Skapa och e-postbekräfta projektägarens konto i rätt miljö. Logga in och öppna **Options → Authenticator**. Lägg till Fiskekartan i autentiseringsappen och verifiera den första sexsiffriga koden. Gör motsvarande för ett blivande moderatorkonto.
2. Projektägaren kontrollerar kontots UUID i Supabase Studio under **Authentication → Users** och jämför med det arbetskonto som just MFA-verifierades. Granska även användarnamnet. Kontots självdeklarerade metadata ger inga roller.
3. En behörig databasoperatör kör nedanstående mall i **den avsedda** instansens SQL-editor. Ersätt båda platshållarna lokalt. Koden kontrollerar det enskilda bekräftade kontot, profilen och en verifierad TOTP-faktor. Operatören dokumenterar tilldelningen i projektets driftlogg. Den här initiala behörigheten är avsiktligt utanför webbklienten.

   ```sql
   do $bootstrap$
   declare
     wanted uuid := '<kontrollerat konto-UUID>';
     expected_name text := '<kontrollerat användarnamn>';
   begin
     if not exists (
       select 1 from auth.users u
       join public.profiles p on p.user_id = u.id
       where u.id = wanted and p.username = expected_name
         and u.email_confirmed_at is not null and u.deleted_at is null
         and p.deletion_requested_at is null
         and exists (select 1 from auth.mfa_factors f where f.user_id = u.id
                     and f.factor_type = 'totp' and f.status = 'verified')
     ) then raise exception 'Kontroll av ägarkontot misslyckades'; end if;
     insert into public.admin_users (user_id, granted_by, note)
       values (wanted, current_user, 'Initial project owner')
       on conflict (user_id) do nothing;
   end
   $bootstrap$;
   ```

4. Återgå till appfliken. En ny serverkontroll görs när fliken får fokus. **Administration** begär en kod om sessionen behöver höjas till AAL2. Administratören kan därefter tilldela eller återkalla en moderatorroll med användarens kontrollerade UUID och en motivering. En moderator kan aldrig tilldela roller. För att återkalla en administratör använder projektägaren det specifika verifierade UUID:t i administratörstabellen genom sin ordinarie DBA-rutin.

| Åtgärd | Gäst | Medlem | Moderator med AAL2 | Administratör med AAL2 |
|---|---|---|---|---|
| Rapportera offentlig pin eller en viss offentlig galleribild | Olagligt innehåll och integritetsintrång | Sex orsaker | Sex orsaker | Sex orsaker |
| Läsa ärenden och deras beslutslogg, påbörja granskning, eskalera, avslå | Nej | Nej | Ja | Ja |
| Permanent åtgärd för rapporterat objekt | Nej | Nej | Nej | Ja |
| Hantera moderatorer och läsa samlad administrativ logg | Nej | Nej | Nej | Ja |

Alla känsliga RPC-anrop läser rollen i databasen och kontrollerar MFA i den verifierade sessionen. Administratörer använder den befintliga `public.admin_users` och `private.assert_admin()`. Moderatorernas tilldelningar ligger i `private.moderators`. Rollraden låses medan en privilegierad transaktion pågår. Vid samtidig återkallelse får transaktionerna en ordning. Nya anrop efter den genomförda återkallelsen nekas även med samma inloggning. [Supabase om MFA och AAL2](https://supabase.com/docs/guides/auth/auth-mfa)

## Rapportering, avisering och sekretess

- **Report** finns i den offentliga originalpinnens panel. Öppna en bild och välj **Report photo** för att rapportera just den bilden. Formuläret visar bilden när dess aktuella länk finns, bindande bild-ID och tillåtna orsaker. Svenska och engelska följer sidans befintliga `lang`. Inskickning ändrar aldrig innehållets synlighet.
- En gästbiljett signeras på servern, gäller högst fem minuter och binds till exakt pin och eventuell bild. Klienten löser ett litet arbetsprov. Databasen verifierar signaturen och arbetsprovet samt förbrukar biljetten en gång. Enbart uthämtning av biljetter förbrukar ingen rapportkvot. Gränserna vid förbrukning är 12 per pin och 300 totalt per tio minuter. Högst sex gästrapporter per pin och timme registreras. Ingen IP-adress eller spårningscookie används. Belastning på en populär pin kan därför även begränsa legitima gäster. Detta skydd ersätter inte trafikbegränsning vid ett framtida överbelastningsangrepp.
- Ett bekräftat konto får rapportera högst tolv olika mål under 24 timmar. Även försök på privata, saknade och felkopplade mål förbrukar samma kvot. Kvotkontrollen sparar ett kontobundet hashvärde för varje mål. En rapportör registreras en gång per öppet objektärende. Ytterligare anmälningar från samma konto om samma objekt inom 24 timmar ger samma kvittens. Privata, saknade eller felkopplade objekt skapar inga ärenden och ger samma kvittens. Bilder och pins grupperas var för sig.
- Rapportörens konto-ID lagras skyddat. Granskningspanelen visar gäst eller medlem, rapportens text och tidpunkt. Ärendet kan visas med offentlig beskrivning, skaparnamn, behöriga bilder och **Visa på kartan** så länge källan är offentlig. Om den blir privat eller försvinner får nästa läsning endast kvarvarande ärendemetadata. En öppen granskning kontrolleras på nytt när fliken återfår fokus och var 45:e sekund medan den syns. Privat text, kopieanteckningar och privata koordinater hämtas aldrig till granskningspanelen.
- Menysiffran räknar nya och pågående **ärenden**. Översikten visar också antalet enskilda rapporter, avslagna och åtgärdade ärenden samt totalt avslutade ärenden. Pollning sker i en synlig flik ungefär var 45:e sekund för personal, var tredje minut för vanliga inloggade konton och vid återgång till fliken. En avslutad åtgärd uppdaterar översikten direkt.
- E-post är en separat driftfråga. Arkivet innehåller Auth-mejl, lokal e-posttestning och en Storage-arbetare. Det finns ingen generell avsändare för modereringsaviseringar. För en senare anslutning behövs vald avsändare, serverhemligheter och konfiguration av leverans. En transaktionell utskickskö kan skicka ärende-ID, prioritetsklass och en länk till den MFA-skyddade panelen efter commit, med deduplicering och återförsök. Rapporttext, namn, bilder och koordinater hör inte hemma i mejlet. Ingen e-postleverantör har anslutits. [Supabase om Auth och SMTP](https://supabase.com/docs/guides/auth/auth-smtp)

## Vad permanent radering innebär

| Val | Resultat |
|---|---|
| **Delete Pin** | Originalet raderas. Kopior förblir privata med sparad text, arter, design och anteckningar. I enlighet med projektets D-41 dras originalets uppladdade bilder tillbaka överallt. Egna bilder uppladdade till kvarvarande kopior behålls. |
| **Delete Pin & All Copies** | Original och exakt de favoritkopior som har originalets ID raderas. Anteckningar, arter och bildplatser följer respektive pin. Egna uppladdningar till en raderad kopia följer samma städregler. Favoritantalet uppdateras av befintliga triggers. |
| **Remove image from this spot** | Enbart platsens referens tas bort. Ett fortfarande refererat objekt behålls enligt projektets läsregler. När sista referensen tas bort används den befintliga städkön. |
| **Delete image everywhere** | Den specifikt rapporterade bilden spärras globalt, samtliga referenser tas bort och filstädning köas. Själva fiskeplatserna och deras övriga bilder bevaras. |

Åtgärderna är bundna till ett redan inskickat offentligt ärende. En bildrapport kan inte användas för att radera en pin. Servern förbereder ett beslut från aktuell ärendeversion och granskad revision. Den visar verkligt antal favoritkopior eller bildreferenser och utfärdar en bekräftelse bunden till ärende, administratör och åtgärd. Administratören måste ange en motivering. Kaskad och global bildradering kräver dessutom exakt text **DELETE följt av ärende-ID**. Biljetten gäller tre minuter. Efter en förlorad svarsförbindelse går det att läsa ärendet igen. Ett upprepat anrop med samma redan använda bekräftelse utför inga nya raderingar.

Servern låser originalet på samma sätt som `favorite_pin`, låser kopior i stabil ordning och jämför vilka kopior som faktiskt ingår. Om uppsättningen ändrats krävs ny bekräftelse även vid oförändrat antal. Innehåll, databasens bildreferenser, köposter, ärendestatus och logg uppdateras i en transaktion. En konkurrerande favorit får antingen gå före och ogiltigförklara bekräftelsen, eller möta ett borttaget original. [PostgreSQL om radlås](https://www.postgresql.org/docs/current/explicit-locking.html)

**Om originalet dras tillbaka under utredningen** visas objekt-ID i bekräftelsen. Privat namn, position och nytt innehåll lämnas inte ut. Administratören kan fortfarande åtgärda det dokumenterade objektet med obligatorisk inskriven bekräftelse. Om ägaren redan har raderat originalet kan en befintlig rapport om originalet användas för att radera dess faktiskt kvarvarande kopior. Då visar bekräftelsen uttryckligen att originalet har försvunnit. Behörigheten ger ingen allmän sökfunktion för privata pins eller kopior.

**Fysisk filstädning är asynkron.** Nya behörighetskontroller ser den genomförda ändringen direkt. Projektet utfärdar signerade länkar med giltighet 600 sekunder och lagrar WebP med `cacheControl=600`. En redan utfärdad URL, en cachelagrad respons eller en tidigare nedladdning kan finnas kvar. Objektet tas bort av den befintliga Storage-arbetaren. Följ upp färdig eller misslyckad städkö och prova en tidigare länk från en ny webbläsarsession. CDN-cache och tokens har separata livstider. [Supabase om signerade länkar och cache](https://supabase.com/docs/guides/storage/cdn/smart-cdn)

## Manuell acceptans i testprojektet

Använd fem separata webbläsarprofiler eller sessioner. Låt A vara platsägare, B vara medlem, M moderator, D administratör och G utloggad gäst. För att prova två kopior kan M även spara en favorit som vanlig inloggad användare.

| Vem | Utför | Kontrollera |
|---|---|---|
| A, B, M | A skapar tre offentliga testplatser med bilder och arter samt en privat plats. B och M sparar samma original. B lägger egen bild och privat anteckning på kopian. | Originalen och kopiorna går att öppna före proven. Spara ID för en orelaterad pin och bild som kontrollobjekt. |
| G, B | Rapportera en offentlig pin och en specifik bild. B rapporterar samma pin igen. Öppna en privat pin som A. | G får två orsaker, B sex. Pinnen och bilden får olika ärenden. Samma medlemsdubblett ger ingen extra post. Rapportering visas på offentliga original. |
| M, D | Logga in utan ny MFA-verifiering och öppna Administration. Verifiera koden. Låt G skicka en ny rapport medan D är inloggad. | Före koden visas inga ärenden eller antal. Därefter uppdateras indikator och översikt. M kan granska, eskalera och avslå. En avslagen rapport försvinner ur antalet obehandlade. |
| D, B | Välj **Delete Pin** på en disponibel originalpin med en kopia och godkänn. | Originalets innehåll försvinner. B:s text, arter, design, privata anteckning och egen bild finns kvar. Originalets bilder saknar nya giltiga referenser. |
| D, B, M | Förbered **Delete Pin & All Copies**. Lägg till eller ta bort en favorit i annan session före bekräftelse. Granska igen och bekräfta med korrekt antal och inskriven text. | Föråldrad bekräftelse nekas. Rättad bekräftelse raderar endast det angivna originalet och dess kopior. Kontrollobjektet förblir åtkomligt. Upprepad begäran skapar ingen ny loggpost. |
| D, B | På två olika rapporterade bilder, välj först lokal referensborttagning och sedan global radering. Kontrollera gallerier, gamla länkar och städkön. | Endast angiven referens respektive exakt bild påverkas. Övriga bilder och pins finns kvar. Registrera även tiden till fysisk radering. |
| A, M, D | Gör ett rapporterat original privat. Öppna ärendet på nytt. Radera sedan originalet som A och granska igen som D om det finns kopior kvar. | Privat innehåll, privata koordinater och kartlänk saknas. M kan handlägga ärendet. D ser endast fallets giltiga åtgärder och ett verifierat antal inför ett eventuellt kaskadbeslut. |
| D, M, G, B | D återkallar M:s roll medan M är inloggad. Kontrollera även menyn som G och B. Läs beslutsloggen som D. | M:s nästa serveranrop nekas. G och B kan aldrig läsa kön eller loggen. Loggen visar aktör, objekt, ärende, beslut, tid, eventuell motivering och påverkat antal. |
| D, G på mobil | Öppna ärende respektive bildrapport på smal skärm. Prova även Tab, Escape och bekräftelser utan mus. | Innehållet kan rullas vertikalt, fel och bekräftelser går att läsa och det innersta formuläret kan stängas separat. |

## Logg, gallring och drift

Rapporttext och administrativ motivering visas som vanlig text. Ärende- och loggtabellerna finns i det skyddade schemat `private`. Webbroller har inga direkta rättigheter till tabellerna. De definierade RPC-anropen kan skapa loggposter och läsa tillåtna fält. Panelen erbjuder ingen redigering eller radering av logg. Loggen bevarar identifierare och beslut. Bilder, positionshistorik och kopior av borttagna beskrivningar lagras inte i loggen. Databasägare och driftbackuper ligger utanför appens behörighetsmodell.

**Föreslagen gallring att besluta om inför publik drift** är att behålla öppna ärenden under handläggningen, radera eller avidentifiera rapportörs-ID och fritext 90 dagar efter avslut och ompröva bevarande av minimerad beslutsmetadata efter ett år. Undantag vid pågående utredning behöver en motivering och ett nytt granskningsdatum. Förslaget är ingen automatisk gallring av ärenden eller beslut. Ett timjobb rensar förbrukade gästbiljetter efter en timme, medlemmarnas kvotposter efter 24 timmar och bekräftelser som varit utgångna i ett dygn.

Projektets testhjälpare kan skapa testanvändare och simulera roller. Databasens testägare får använda den specifika hjälparen som tilldelar admin. `anon` och `authenticated` saknar nu även den rättigheten i testmiljön. **Exponera aldrig schemana `private` eller `tests` i Data API.** Produktionsinstallationer använder endast migrationerna. Schemaexponeringen i det bifogade arkivet är `public` och `graphql_public`.

## Ändrade filer

| Filer | Ansvar |
|---|---|
| `supabase/migrations/20261129213000_moderation_cases.sql` | Skyddad ärende- och logglagring, biljetter, kvoter, offentligt granskningsunderlag, status och handläggning. |
| `supabase/migrations/20261129214000_moderation_actions.sql` | Bekräftelse, atomär radering, moderatorroller och läsning av administrativ logg. |
| `src/moderation/moderationApi.ts`, `ModerationContext.ts`, `ModerationProvider.tsx`, `labels.ts` | Typade API-anrop, sessionsbunden avisering, svenskt och engelskt gränssnitt. |
| `src/moderation/ReportDialog.tsx`, `Authenticator.tsx`, `Administration.tsx`, `CaseReview.tsx`, `ModDialog.tsx`, `moderation.css` | Rapportformulär, MFA, kö, granskning, rollhantering, bekräftelser och temaanpassning. |
| `src/App.tsx`, `src/supabase/client.ts`, `src/components/MainMenuItems.tsx`, `MainMenuOverlay.tsx` | Delar den inloggade klienten och ansluter administrativa funktioner till ordinarie dator- och mobilmenyer. |
| `src/pins/popup/PinPopup.tsx`, `PinPopupView.tsx`, `GalleryViewer.tsx` | Startar rätt rapport från en offentlig pin eller en specifik förstorad bild. |
| `src/moderation/moderation.test.tsx`, `moderationApi.test.ts`, `ModerationProvider.test.tsx`, `src/pins/popup/PinPopup.test.tsx` | Klientprov för roller, MFA, biljetter, aviseringar, beslut, objektspecifik bildrapport och popupinteraktioner. |
| `supabase/tests/database/00000_helpers.test.sql`, `00001_allowlist.test.sql`, `01020_moderation.test.sql` | Begränsar testtilldelning, uppdaterar exakta API-grants och provar modereringskontraktet med pgTAP. |
| `supabase/tests/property/fl5Lab.ts`, `moderationConcurrency.test.ts`, `moderationHttp.test.ts` | Märkt testinstans, riktiga konkurrerande transaktioner, signerade HTTP-sessioner och TOTP. |
| `tests/browser/moderation.html`, `moderation.tsx` | Körbara layoutprov för rapportformulär och kaskadbeslut på tre skärmstorlekar. |
| `scripts/New-FL5TestStack.ps1`, `setup-local-storage-worker.ps1` | Skapar separat Windows-testmiljö och väljer städarbetarens container ur målprojektets konfiguration. |
| `docs/FL5-moderering.md` | Installation, säkerhetsmodell, testplan och verifieringsstatus. |

## Verifieringsstatus

- **Klient och bygge.** 656 av 656 klienttester samt TypeScript och produktionsbygget passerade. Det ursprungliga underlaget hade 633 godkända klienttester. Lint behåller den tidigare varningen i `MainMenuOverlay.tsx`. Produktionsbygget har även den befintliga varningen för stora JavaScript-paket.
- **Webbläsarlayout.** Sex nya modereringsprov och de 66 tidigare kartlayoutproven passerade i Qt WebEngine med verkliga komponenter och CSS och syntetiska kartsvar. De nya proven använder 320 × 568, 760 × 360 och 1280 × 800 CSS-pixlar. Fysisk mobil och Windows ingick inte.
- **Server.** Start av den isolerade stacken stoppades eftersom Docker och Podman saknades. Den riktade pgTAP-körningen och de två testfilerna för samtidighet och HTTP försökte ansluta till den separata porten 55322 och fick `ECONNREFUSED`. **Inga av FL5:s 76 pgTAP-kontroller eller tre serverintegrationsfall kunde verifieras här.** Fysisk Storage-radering, autentiseringsmejl, verklig MFA och samtidiga raderingar behöver verifieras i er disponibla stack. Migrationerna har inte körts mot ert projekt.
- De 16 tidigare hover-databasproven och de tio äldre kända databasfelen har separat verifieringsstatus. Ingen databas har återställts. Ingen extern e-posttjänst eller betaltjänst har anslutits.
