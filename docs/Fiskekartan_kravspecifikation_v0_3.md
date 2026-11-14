# Fiskekartan — Sammanställd krav- och designspecifikation

**Version:** 0.3 — reviderat arbetsutkast för granskning  
**Sammanställd:** 13 november 2026  
**Status:** Inga funktioner är implementerade på grundval av detta dokument. Detta är underlag för fortsatt planering med Kiro, inte en order att börja koda.  
**Prioritering:** En fungerande, säker världskarta med ett tydligt visuellt uttryck före en maximal mängd funktioner.  
**Hackathon:** Kiroween 2026; användaren uppskattar cirka 40–50 timmars arbete. Tidigare uppgift om deadline är den 4 december 2026, **ej omverifierad här**.

> **VIKTIGT TILL KIRO:** Skilj fastställda beteenden från produktambitioner och ännu oavgjorda implementeringsdetaljer. Fråga inte om sådant som uttryckligen redan beslutats. Föreslå en genomförbar leveransordning, visa kompromisser, håll användaren delaktig i kodgranskning och testning. **Börja inte implementera innan användaren säger till.** Alla användarsynliga texter ska vara på engelska om inget annat uttryckligen gäller.

---

## 1. Vision, plattform och arbetssätt

Fiskekartan är en global, mobilanpassad fiskeapp som förenar en praktiskt användbar karta med en genomarbetad spelinspirerad formgivning. Applikationen är **inte ett spel**, men hämtar inspiration från exempelvis *Fishing Planet* vad gäller atmosfär, artinformation och presentation.

Användare ska kunna utforska offentliga fiskeplatser utan konto, spara egna privata och offentliga pins, hitta platser som andra delat, se vilka fiskarter som registrerats och utforska ett gemensamt Fish Compendium. Målet är en produkt som på sikt kan växa, men utvecklas av **en person med AI-stöd**: begränsa löpande modereringsbehov, administrationsarbete och tjänstekostnader.

- Primär plattform: responsiv webbapp; PWA och eventuell installerbar mobilapp kan utredas.
- Verktyg: Kiro för AI-assisterad utveckling, Git/GitHub för versionshantering.
- Teknikförslag, **inte slutligt låsta**: React + TypeScript; MapLibre GL JS (globprojektion och anpassad karta); en licensierad kartdataleverantör; Supabase Auth/PostgreSQL/RLS/Storage; Three.js/React Three Fiber där 3D faktiskt behövs.
- Kostnadsprincip: inga köp, betalda uppgraderingar eller externa tokenpaket utan uttryckligt godkännande. Välj kartdata och hosting med kontrollerbara villkor.
- Utvecklingsprincip: bygg, testa, granska och förstå stegvis. Först kontroll av sekretess och datamodell; därefter visuell finslipning.

## 2. Kravstatus och prioriteringar

Det finns **många fastställda produktbeslut**, men inte alla är realistiska inom 40–50 timmar. Följande nivåer är en **föreslagen arbetsplan**, inte en ändring av de produktbeslut användaren fattat.

| Nivå | Inriktning | Exempel |
|---|---|---|
| **P0: fungerande kärna** | Ska få demonstrerbar funktion först | Glob/startskärm → dynamisk karta; läs offentliga pins som gäst; inloggning; skapa/ändra/ta bort privata och offentliga pins; åtkomstskydd; grundläggande popup; tillståndsstatus; **obligatorisk placeringsspärr >200 m från verifierat vatten** |
| **P1: önskad hackathon-målbild** | Nästa steg om tid och säkerhet räcker | Personlig 3D Pin Creator och animationer; kluster/favoriter; artkort och Fish Compendium; kart- och artsökning; profiler, bilder/galleri; förfinad UI; verifierade områdeskontroller |
| **P2: bonus** | Bara om basen är säker och stabil | Mer komplett artdatabas/illustrationer, avancerade designanimationer och extra visuell finslipning |
| **Senare** | Utanför första leveransen | XP, nivåer, avancerade troféer, Community/forum, News-system, regional dynamisk heat-ranking, landfilter i Compendium, fritt Pin Creator-skapande, fristående fotoalbum, global regleringsdatabas, satellitläge, kartlutning, kosmetiska köp |

**Produktmål för artdatabasen:** minst **100 fiskarter** i första bredare versionen. Det är ett uttalat önskemål, men måste tidsplaneras tillsammans med tillförlitliga artfakta och AI-illustrationer. Utelämna hellre okänd information än att fabricera den.

**Viktig leveransgräns:** öppna inte bred publik publicering, bilduppladdning eller självregistrering utan att sekretess, säkerhet, moderering, licenser och tillämpliga rättsliga skyldigheter är genomgångna. En hackathondemo kan använda avgränsat testinnehåll.

---

## 3. Visuell identitet och designreferenser

**Godkänd övergripande stil:** premium, mörk skogsgrön/djupblå sjömiljö, varma brons- och gulddetaljer, diskreta undervattensljus, snygga fiskillustrationer. Inspel från antikgrekiska slingrande vågornament får förekomma sparsamt — inte täcka hela gränssnittet. Läsbarhet och funktion prioriteras framför effekter.

**Huvudreferenser:**
1. **Startmeny/jordglob:** senast godkända bilden med nedskalade bronsornament, jämnt läsbar jordglob, mörk sjömiljö, grönt ljus ovanifrån, diskreta silhuetter av gädda/abborre. Denna ersätter tidigare mer ornamenterade skisser.
2. **Inzoomad World Map:** senast föredragna stiliserade Karlskronakonceptet med naturtrogna färger, tydliga kuster/orter och spelinspirerat gränssnitt. Bilden är **inte korrekt geografi eller juridiskt verifierade områdesgränser**.
3. **Pin-popup:** den godkända stora mörkgröna/guldinramade popupen med 3D-pin till vänster, platsinfo till höger och fiskkort längst ned; senare diskret bildgallerilänk.
4. **Fish Compendium:** godkänd Arctic Char-konceptbild med en stor fiskillustration, tydliga faktapaneler, distribution och en illustrerad valfri Preferred Baits-sektion.
5. **My Profile:** två godkända mobilkoncept med egen/offentlig profil; avancerat pin-emblem och XP i bilden är **framtidsidéer, inte krav för första versionen**.

AI-bilderna är konstnärliga mål, **inte garanterat pixelperfekta renderingsresultat**. Den verkliga dynamiska kartan måste bygga på korrekt kartdata.

## 4. World Map är startsidan — jordglob och kartläge

**Fundamental UI-princip:** World Map är **själva huvudmenyn**. Det finns inte en separat hemskärm som man måste lämna för att komma till kartan. Läget styrs av kartans zoomnivå.

### 4.1 Helt utzoomad / Globe Overview
- En stor roterbar jordglob är centralt blickfång. Användaren kan dra/snurrar globen med mus och pekgester. Långsam automatisk rotation när användaren inte interagerar.
- Jordgloben är **ren i första versionen**: inga pins, kluster, ortnamn eller kontinenttexter på själva globen.
- Belysningen ska vara **mjuk och tillräckligt jämn** för att landmassorna förblir läsbara; tydligt 3D-djup men ingen nästan svart natthalva.
- Bakgrunden ska kännas som **mörkt sötvatten med lätt kosmisk stämning**: gröna ljusstrålar ovanifrån, sparsamma partiklar och svagt synliga fisk-silhuetter (gädda, abborre) bakom globen.
- Vänster meny: **World Map**, **Fish Compendium**, **My Profile**, **Options**. Bronsornament och diskreta vågmotiv.
- Höger: **Trophies** och **News** är tills vidare enbart **visuella platshållare** som hjälper layouten. Ingen funktionalitet, navigering eller klickbarhet ingår i hackathonkraven. Om tid saknas får de döljas utan att påverka kartan.
- Kontinentgenvägar kan finnas i en liten meny. Val av exempelvis Europe förflyttar kameran med en förvald mittpunkt/zoom eller geografiskt område; **landmassorna behöver inte vara klickbara**.

### 4.2 Övergång och detaljkarta
- När användaren zoomar in glider vänstermenyn **åt vänster** och eventuella högerpaneler **åt höger**. Kartan fyller efterhand hela skärmen.
- Övergång tillbaka sker genom utzoomning, med samma logik i omvänd riktning.
- Glob → platt, mer detaljerad kartprojektion ska så långt möjligt ske i en sammanhängande kartupplevelse utan avbrott.
- Den inzoomade kartan visas uppifrån, i **stiliserad men geografiskt tydlig 2D**. Ingen lutning i första versionen; tilltänkt möjlighet till vanlig kartrotation.
- Kartans klassiska funktioner behålls: orter, vägar, vatten, terräng, kustlinjer och tydliga etiketter; grön/blå färgpalett och spelinspirerade kontroller.
- Scrollhjul/pinch = primär zoom. Dra = flytta kartan. Diskreta +/−-knappar som alternativ.
- **Menyikon uppe vänster** i fullkartläge för Compendium, My Profile, Options utan att zooma ut.
- **Förstoringsglas uppe höger** öppnar två separata söklägen: Places och Fish Species.
- **Kompass under förstoringsglaset:** synlig men nedtonad i norrläge; tydligare vid kartrotation; klick återställer norr uppåt.
- **My Location** nere till höger nära zoomkontroller; GPS endast efter aktivt klick och webbläsarens samtycke. Ingen bakgrundsspårning.
- Vid reducerad rörelse-inställning ska dekorativa animationer kunna minskas eller pausas.

## 5. Sökning på World Map

**Två uttryckligt åtskilda lägen:**

1. **Places:** sökning efter orter, länder, sjöar och geografiska namn via en geokodningstjänst. Vald träff flyttar kartan till platsen.
2. **Fish Species:** sökning i den gemensamma artkatalogen, filtrerar pins på kartan. Kartan behåller användarens aktuella position när artsökning/rensning görs.

Artsökning ska förstå alla registrerade språknamn även när användarens valda visningsspråk är ett annat. Matcha i datamodellen på **stabilt art-ID**, inte enbart fri text.

**Flerartssyntax:**
- `+` = AND: varje matchande **enskild** pin måste ha alla arter i gruppen.
- `,` = OR: en pin matchar om den uppfyller någon grupp.
- `+` binder hårdare än `,`. `Arctic Char + Brown Trout, European Perch` betyder `(Arctic Char AND Brown Trout) OR European Perch`.
- Autocomplete/artförslag gör det enklare att skapa uttryck på mobil.
- Aktiva filter syns tydligt. **Clear Filters** återställer pins, men **behåller aktuell kartposition och zoom**.
- Kartans kluster bygger på de pins som matchar aktuellt filter och som användaren har behörighet till.

## 6. Skapa och förvalta fiskeplatser (pins)

- Gäster får utforska offentliga pins; inloggning behövs för att skapa/spara egna och för att favorisera.
- Skapande kan påbörjas genom att välja plats på kartan eller aktivt använda aktuell GPS-position. **Exakt UI-läge för att undvika oavsiktliga klick är ännu inte beslutat.**
- Obligatoriska fält: **geografiska koordinater**, **platsnamn**, och **Fishing Permit Required?** med `Yes / No / Unknown`.
- **Obligatorisk geografisk validering:** vald position måste ligga **högst 200 meter från ett verifierbart, relevant vattenområde**. Annars **nekas placering och sparande**; detta gäller både Private/Public och vid **flytt av befintliga pins**, oavsett om koordinaten kommer från kartklick eller aktiv GPS. Se avsnitt 15.
- Vid `Yes` får skaparen frivilligt beskriva vilken typ av tillstånd/kort som krävs. Uppgifterna är användargenererade och inte verifierad juridisk rådgivning.
- Frivilligt: beskrivning, fiskarter, offentliga platsbilder och särskilda **privata anteckningar**. Även en offentlig pin får ha privata anteckningar som bara ägaren kan se.
- **Privat är standard** för ny pin. Personlig standard (Private/Public) kan ändras i Options och åsidosättas vid skapandet.
- Ägaren kan redigera namn, text, arter, bilder, position, synlighet och radera pinnen. Andra kan inte ändra originalet.
- Offentliga pins visar ägarens **klickbara användarnamn**, inte e-postadress.
- Publicerade och privata pins måste skyddas korrekt i databas/API, inte bara visuellt döljas.

### 6.1 Borttagning
Ägaren erbjuds två explicita val:
- **Make Private:** originalpin och dess bilder blir privata men sparas; åtgärden kan ångras senare.
- **Delete Permanently:** originalpin och dess egna kopplade bilder tas bort permanent efter bekräftelse.

Observera: andra personers sedan tidigare skapade **privata text-/positionsögonblickskopior** följer separata regler i avsnitt 9, och särskilda modereringsåtgärder kan radera dem.

## 7. 3D Pin Creator och visuell status

Varje användare har **en personlig pin-design**, som styr alla egna befintliga och nya pins samt favoritkopior som hen äger. Den kan redigeras i My Profile → Pin Creator. Det finns en standarddesign för nya användare.

- **1–3 geometriska grundformer**, från ett rimligt urval (t.ex. sfär, kub, cylinder, kon, pyramid, diamant). Exakt antal grundformer är inte låst.
- **Tre förvalda storlekar** per form: Small, Medium, Large.
- **48 förvalda enfärgade kulörer**, inklusive vitt; **en färg per form**. Ingen egen ritning, egna dekaler, texturer eller fri färgblandning i första versionen.
- Former läggs i **lodrät stapel** med gemensam central axel och valbar ordningsföljd. Ett litet synligt mellanrum är tillåtet; formerna måste inte vidröra varandra.
- Rotera varje form oberoende i steg om **15°** kring X, Y och Z. Kameran kan roteras och zoomas separat; Reset Rotation/Reset View är önskvärt.
- Former får en **subtil oberoende svävande rörelse** så att konstruktionen inte ser stel ut. Prestandaanpassning vid många kartpins och möjlighet att minska rörelse behövs.
- Begränsad konstruktion (ingen fri X/Y/Z-förflyttning och inga ritverktyg) för att minska risk för olämpliga symboler och modereringsbörda.

### 7.1 Private, Public, Popular
Samma personliga färgkombination och former i alla lägen:
- **Private:** behåller användarens färger; ett litet, tydligt **hänglås bredvid** konstruktionen. Hänglåset följer mjukt med pinnen men hålls rättvänt.
- **Public:** samma färgade pin, utan hänglåset.
- **Popular:** offentlig pin med animerade **flammor ovanför**, baserade på unika aktiva favoriseringar.

| Unika aktiva favoriter | Effekt |
|---:|---|
| 0–4 | Ingen eld |
| 5–24 | Små orange flammor |
| 25–99 | Tydligare orange flammor |
| 100+ | **Blå flammor**, samma storlek/intensitet som nivån 25–99 |

Trösklarna ska vara enkla att konfigurera senare. De bygger på **aktiva, unika** favoritrelationer och kan sjunka när en favorit tas bort.

## 8. Kluster och områdesinformation

- När kartan är utzoomad grupperas närliggande **synliga och behöriga** pins till kluster; klustret visar antal.
- Markören ärver konstruktion och flammeffekt från den **mest favoriserade underordnade synliga pinnen**, inte från summerad popularitet.
- **Enkelklick/tap** öppnar klustrets informationspanel; **dubbelklick/dubbeltryck** zoomar mot klustret. Undvik att dubbelklick också utlöser enkelklicks-popup av misstag.
- Klusterpanelen visar representation av den populäraste pinnen, antal pins och sektionen **“Fish in This Area”**.
- Fish in This Area visar **unionen av alla unika fiskarter** från klustrets underordnade, för användaren synliga pins; dubbletter tas bort med art-ID.
- Arterna sorteras **alfabetiskt på användarens valda namn-språk** och visas i samma horisontella, klickbara fiskkortsgalleri som i en vanlig pin-popup. Kluster har **ingen 15-artsgräns**.
- Klick på ett fiskkort växlar panelen till artfakta med stor illustration till vänster och kort information till höger; tillbakaknapp återgår till klusterpanelen.
- Vid ett aktivt fiskartsfilter ingår **endast matchande pins** i klustret, men Fish in This Area visar **alla registrerade arter** på just dessa matchande pins, även om de inte var söktermen.
- Framtida **Dynamic Regional Popularity/Heat System:** populära områden relativt varandra med zoomberoende normalisering. **Inte första versionen.**

## 9. Favoriter som privata ögonblickskopior

- Favorisering av en annan användares **offentliga pin** skapar en fristående **privat ögonblickskopia** av dåvarande offentlig text, geografisk position och artuppgifter.
- Ägaren till favoritkopian kan redigera sin kopia; framtida ändringar/flyttar hos originalet ändrar inte den sparade kopians text eller position.
- **Inga privata anteckningar kopieras från originalägaren.**
- **Bilder dupliceras inte.** Kopian refererar endast till bilder som fortfarande är offentligt åtkomliga hos originalet; när de raderas eller privatiseras slutar de visas.
- En användare får ha högst **en aktiv favoritrelation per originalpin**.
- När man tar bort sin favorit krävs bekräftelse om förlust av kopia och egna anteckningar; relation och kopia tas bort och originalets aktiva favoritantal minskar.
- När originalet **görs privat**: gamla favoritkopior med tidigare offentligt sparad **text och position finns kvar**, men bilder blir otillgängliga. Inga nya favoriseringar av originalet tillåts medan det är privat.
- När originalet **görs offentligt igen**: befintliga favoritrelationer fortsätter att gälla och samma användare behöver inte favoritmarkera igen. Tidigare favoritkopior förblir frysta.
- När originalet **tas bort av administratör för regelbrott**: **alla** av originalet härledda favoritkopior, text/positioner, anteckningar och relationer ska försvinna ur appen (central borttagningslogik). Appen kan inte radera information som någon redan kopierat utanför tjänsten.
- Vid **vanlig permanent radering** av originalet ska text-/positionsögonblickskopior enligt den ursprungliga snapshotprincipen kunna bestå, men inga originalbilder; identifierbar information/dataskydd måste granskas juridiskt innan publik lansering.

## 10. Pin-popup och artvy

Godkänd riktning: stor horisontell panel ovanpå kartan, mörk turkos/skoggrön med gulddetaljer.

- **Vänster:** stor visualisering av pinägarens 3D-pin.
- **Höger:** platsnamn, beskrivning, permit-status, klickbart skaparnamn **utan extra profilavatar**, favorit/rapport vid behörighet.
- **Nedre delen:** horisontell rad med illustrerade fiskkort. Skaparen väljer själv **högst 15** framhävda arter i önskad ordning. Cirka tre synliga kort på dator, mobilanpassad visning med sidbläddring.
- Diskret **“View Gallery”**-länk/knapp för pin-bilder — inga stora foton som dominerar den godkända popupen. Klick öppnar större bildvisning; bilder är en sekundär funktion.
- Klick på fiskkort **växlar innehållet i samma popup**, utan separat artsida: fiskillustrationen tar 3D-pinnens plats **till vänster** och kortfattad universell artinformation visas **till höger** (typiskt storleksintervall, habitat, diet/föda och eventuellt verifierade betestyper). Tillbakaknapp återställer platsinformationen.
- Artfakta är **gemensamma** för arten och kan inte ändras av pinskaparen. Egna lokala betestips lämnas i pinnens **vanliga beskrivning**, inte i artprofilen.
- Kartinteraktion: på dator ger hover en **liten förhandsvisning** med platsnamn och fiskbilder; klick öppnar hela popupen. På mobil ger första trycket liten förhandsvisning, andra trycket/tryck på förhandsvisning öppnar hela popupen. Tryck utanför stänger förhandsvisningen, X stänger hela popupen.
- Privata anteckningar syns bara för ägaren.

## 11. Fish Compendium

- Öppet för **alla besökare**, också utan inloggning; ingen XP-/unlock-mekanism.
- **Minst 100 arter** är mål för den första fullare versionen. Bas kan importeras från **Wikidata** (namn, vetenskapliga namn, taxonomi), kompletteras med granskade sakuppgifter från pålitliga källor. Wikipedia-text ska inte kopieras obetänksamt: kontrollera CC BY-SA-villkor och attribuering eller skriv egna korta texter baserade på faktakällor. Inga Fishing Planet-texter/bilder får masskopieras.
- Artillustrationer ska i början vara **AI-genererade** i sammanhängande spelinspirerad stil. Riktiga foton kan senare ersätta dem. Illustrerade artdrag och faktainnehåll behöver kvalitetskontroll.
- En **unik central artpost per biologisk art**, inte duplicerade databaspersoner per världsdel/vattenmiljö.
- Navigering: **kontinent/världsdel först** → **Freshwater/Saltwater** → alfabetiskt sorterade arter. En art kan finnas i flera världsdelar och både söt- och saltvatten när biologiskt relevant.
- **Globalt sökfält** kan hitta alla registrerade arter oberoende av aktuell region. Ett **frivilligt regionfilter** begränsar träffar till vald världsdel; vattenmiljö kan också filtreras. Global sökning känner igen registrerade namn på andra språk.
- Ingen användarstyrd funktion för att föreslå nya arter i första versionen; artkatalogen utökas centralt för att undvika modereringsbörda. Forum/Community är en senare idé.
- **Föreslaget smidigt granskningsflöde för utvecklaren:** massimportera artutkast och källhänvisningar till en redigerbar CSV/kalkylblad eller enkel intern administratörsvy; granska/förbättra fakta och namn, länka godkända illustrationer och sätt status `draft`/`approved`. Endast godkända artposter publiceras. Detta är ett implementeringsförslag som ska hålla manuell handpåläggning låg, inte ett krav på ett stort adminsystem eller användargenererade artförslag.

### 11.1 Artprofilens innehåll
**Grundinnehåll:** illustrerad fisk, namn + vetenskapligt namn, relevanta Key Facts (storlek/vikt, familj, föda etc. när verifierade), **Habitat**, **Description**, **Distribution** (artens faktiska geografiska utbredning, **inte användarpins**).

**Preferred Baits:** valfri sektion med illustrerade beteskategorier **bara när tillräckligt välgrundad information finns**. Döljs annars. Inte obligatoriskt för varje art.

**Find on World Map:** öppnar världskartan med aktuell art aktiv som pin-filter och kameran anpassad till **alla tillgängliga matchande pins**. Om inga finns visas ett tydligt engelskt meddelande utan meningslös kameraflytt. Träffarna visar **användarregistrerade fiskeplatser**, inte hela artens naturliga utbredning.

### 11.2 Mobil-layout
Ordningen vid vertikal scroll är fastställd:
1. Fiskillustration + Key Facts
2. Description
3. Distribution + Habitat
4. Preferred Baits sist, **om information finns**

**Find on World Map** uppe till höger, **sticky** under scroll och utan att skymma innehåll. **Browse Species** uppe till vänster öppnar utfällbar meny med regioner, vattenmiljöer och arter. Det globala sökfältet finns i den menyn. Alla artnamn och knappar i appen är på engelska om inte användarens valda artnamnsspråk gäller.

## 12. Språk för fiskartnamn

- Appens menyer, instruktioner och övriga användargränssnitt är **på engelska**.
- Vid **första uppstart** — även som gäst — väljer besökaren vilket språk **fiskartnamnen** ska visas på. Inställningen sparas lokalt och kan ändras under **Options → Fish Name Language**; för inloggade kan den sparas på kontot för flera enheter.
- Ett huvudnamn visas i valt språk, inte engelskt och svenskt namn bredvid varandra som standard. Vetenskapligt namn kan visas separat.
- Om översatt namn saknas används engelskt namn som **fallback**.
- Vid val av annat språk än engelska visas en diskret varning både vid första valet och i Options: **“Note: Fish names in languages other than English may vary by region or be unavailable for some species.”**
- Artsökning fungerar på **alla registrerade översatta namn**, oberoende av valt visningsspråk.

## 13. My Profile, andra profiler och gallerier

**My Profile** är en huvudmenysektion för inloggad användare; separat från **Options**. Profilen visar användarnamn, stor personlig 3D-pin, statistik och tre funktioner:
- **My Fishing Spots:** alla egna offentliga och privata pins i **samma lista**, med synlighetsdistinktion via pinutseende (ingen separat Private Spots-flik behövs).
- **My Gallery:** alla bilder som användaren laddat upp **genom sina pins**, aldrig fristående profiluppladdningar i första versionen.
- **Pin Creator:** redigeraren enligt avsnitt 7.

**My Fishing Spots** har även fliken **Favorites** för användarens privata favoritkopior.

**View on Map** i My Spots och Favorites: alla listade pins **förvalda**, användaren kan markera/avmarkera valfria poster. Klick öppnar kartan med **bara urvalet**, inga andra användares pins, och automatisk inramning/zoom. Lätt att lämna urvalsläget.

**My Gallery:** två visningslägen:
- **By Fishing Spot** (standard): bilder grupperas efter originalpinens namn.
- **All Photos:** gemensamt bildflöde, nyast först.

Varje bild är kopplad till **pin-ID i databasen**, inte till inbäddad GPS-information i bildfilen. Bilder kan öppnas stort och har **View Fishing Spot**. Om pinnen byter namn uppdateras galleriet genom relationen. Vid privatisering blir bilderna privata; vid permanent radering av originalet raderas dess bildfiler.

**Offentlig profil:** klickbart användarnamn från offentlig pin öppnar profilen med personlig pin, offentliga fiskeplatser och bilder från offentliga pins. Ingen åtkomst till privata pins, privata anteckningar eller användarens egna favoritkopior. Besökare får även välja flera **Public Spots** och **View on Map** med enbart dessa.

### 13.1 Statistik
| Egen profil | Offentlig profil |
|---|---|
| **My Spots** = antal egna pins | **Public Spots** = antal offentliga originalpins |
| **Photos** = antal egna tillåtna bilder | **Photos** = antal offentligt synliga bilder |
| **My Favorites** = hur många andra pins användaren har favoritmarkerat | **Favorites Received** = totalen av aktiva favoriseringar på ägarens offentliga pins |

My Spots/Public Spots, Photos och My Favorites är klickbara genvägar. Favorites Received är **bara en siffra**, inte en lista över vilka som favoriserat.

**Kontoidentitet:** unikt användarnamn, byte högst en gång per 30 dagar, stabilt internt ID. E-postadresser är aldrig offentliga. E-post/lösenord med verifiering och återställning är föredragen inloggning. Ingen automatisk radering bara på grund av inaktivitet, med reservation för lagkrav.

## 14. Bilder, metadata och innehållspolicy

- Initialt avsedda offentliga bilder: **fiske- och naturbilder utan identifierbara personer**, med rättigheter som användaren har att publicera. Användarbilder är sekundära i UX, inte socialt flöde.
- Vid första publicering av offentliga bilder visas tydliga bildregler med alternativet **“Don't show again”**; lagra accepterad regelversion/tidsstämpel och visa igen vid väsentlig förändring. Detta är inte samma sak som juridiskt samtycke.
- **Ta bort EXIF och känsliga metadata inklusive GPS** på serversidan genom att skapa rensad bildvariant, och behåll inte uppladdat original. Skydda filtyper, storlekar och åtkomst.
- Relation mellan bild och plats är en databasrelation (`image.pin_id`), inte bildens egna koordinater.
- Privata bilder måste skyddas även i Storage och URL-generering. Ändrat original från Public till Private drar tillbaka bildåtkomst från andra, även om deras frysta favoritkopia med text/position finns kvar.
- Inget separat Instagram-liknande bildflöde eller fristående fotoalbum i första versionen. Det kan utvecklas senare.

## 15. Geografiska restriktioner, fiskekort och moderering

**Fiskekort/regler:** samhället bidrar genom det obligatoriska permit-statusfältet och frivilliga detaljer på varje pin. Ingen global databas eller automatiskt regleringslager före hackathonet. Presentera alltid användargenererade tillståndsuppgifter med lämplig reservation, inte som myndighetsbesked.

**Vattennära placering (obligatoriskt):** En pin får **inte skapas eller flyttas** om den valda koordinaten ligger **mer än 200 meter från ett kvalificerande, verifierbart vattenområde**. Vid giltig vattenyta är avståndet noll; annars beräknas närmaste geografiska avstånd i meter till vattengeometrin (inte skärmpixlar eller kartans blå/gröna färger). Valideringen gäller **både privata och offentliga pins**, oavsett om positionen valts genom kartan eller via explicit GPS.

- **Hård spärr:** om avståndet är `>200 m` nekas placeringen och sparandet. Användaren får ett tydligt meddelande på engelska, t.ex. **“Too Far From Water — Fishing spots must be placed within 200 meters of a recognized body of water. Please choose another location.”**
- Kontrollera **även vid uppdatering av en pins position** och alltid på **serversidan**. Klientkontroll och förhandsmarkering får bara vara användarhjälp; ingen klient kan kringgå regeln via API.
- **Om vattengeometri saknas, är otillräcklig eller inte kan verifieras:** godkänn **inte** placeringen automatiskt. Visa i stället **“Location Could Not Be Verified — Water proximity could not be confirmed here. Please try another location.”** och låt användaren försöka igen. Det är ett medvetet fail-closed-beteende, men kan minska täckningen tills bra data finns.
- Som datakälla kan man pröva **OpenStreetMap-baserade vattenpolygoner och vattenvägar samt kust-/havspolygoner**, med datakontroll, lämpliga licensvillkor och lokalt index/cache. Filtrera bort uppenbart irrelevanta objekt som diken, dränering och dekorativa bassänger. Närmare definition av godtagbara vattentyper och täckningsgrad verifieras före driftsättning.
- Teknisk kandidat: **PostGIS `ST_DWithin` med `geography` och 200 meter** (eller motsvarande geodetisk distanskontroll). Den visuella kartstilen får aldrig styra godkännande.
- Regeln innebär **inte** att fiske är lagligt/tillåtet vid vattnet; permit-status och dokumenterade spärrzoner kontrolleras separat.

**Skyddsområden/publicering:** applikationen ska i största möjliga utsträckning blockera **skapande och flytt av både privata och offentliga pins** inom **verifierade, dokumenterade områden** där platspublicering/registrering inte ska tillåtas. Säkerhetskontrollen sker **på serversidan**. Hitta inte på geografiska gränser; juridisk status och källa måste verifieras. Global täckning kan inte garanteras. Ett fiskeförbud innebär **inte automatiskt** att en pin är förbjuden; hantera dessa regler separat. Ingen geodata över känsliga gränser ska exponeras ovarsamt.

**Rapporter:** vanliga felaktigheter/spam kräver inloggning; rapportering av misstänkt olagligt innehåll ska kunna ske även som gäst med skydd mot missbruk. Inget automatiskt borttagande enbart för att många rapporterar; administratör beslutar. Administratörsmodererad borttagning för regelbrott ska kaskadradera original, originalbilder, associerade favoritkopior och deras in-app-data enligt avsnitt 9.

**Skalbarhet:** användaren utvecklar ensam; minimera funktioner som kräver ständig manuell moderering. Global verifiering av fiskeregler och öppna forum är inte hackathonkrav.

**Rättslig genomgång före bred lansering:** GDPR, upphovsrätt, eventuellt DSA, användarvillkor, bildrättigheter, rapporteringsflöde och hur kvarvarande favoritkopior påverkar rätten till radering. Dokumentet ger inte juridiskt klartecken.

## 16. Föreslagen datamodell — för arkitekturdiskussion

Förslag på huvudentiteter, **inte fastslaget SQL-schema**:

- `users/auth` och `profiles` (user ID, username, namnbytesdatum, fish_name_language)
- `pin_designs` och `pin_design_shapes` (en design per användare; 1–3 former, ordning, typ, storlek, rotationsvärden, färg)
- `pins` (owner_id, lat/lon, name, permit_status, permit_details, description, visibility, timestamps, status)
- `pin_private_notes` separat åtkomstskyddad data
- `species` (stabil ID, vetenskapligt namn, gemensamma korta artfakta och media)
- `species_names`, `species_regions`, `species_water_types`, `pin_species` (ordning och max 15 per originalpin)
- `pin_images` (pin_id, lagringsreferens, uppladdningsdatum; originalmetadata inte behövlig)
- `favorites` (original_pin_id, user_id; unik aktivrelation) samt `favorite_snapshots` (privat copy-ID, frozen text/position, egna anteckningar; länkar till originalbilder endast via åtkomstkontroll)
- `reports` och auditlogg för modereringsbeslut
- `restricted_zones` / serverkontroll med verifierat ursprung och regelklass
- `water_features` eller indexerad geodatakälla med kvalificerade vattenytor/vattendrag/kuster, dataursprung och uppdateringsdatum för servervalidering av **högst 200 m** vid create/update; exakta tabeller och dataflöden fastställs i arkitekturfasen

Använd **RLS och servervalidering** för ägande, privata anteckningar, privata bilder, offentlighetsstatus och skyddade positioner. Kontrollera även att sparade favoritkopior inte går att finna av obehöriga genom sök, kluster eller API. Publicera aldrig serverhemligheter i frontend eller Git.

## 17. Testbara acceptanskriterier (urval)

1. Gäst kan öppna glob/World Map och läsa offentlig pin men inte privat pin eller privat bild via direkt API-anrop.
2. Zoom på glob växlar från huvudmenyn till detaljerad karta; menyblocken glider undan och kan återkomma vid utzoomning.
3. Plats- och fisksökning är separata. Fisksökning med `+` och `,` ger korrekt AND/OR-beteende på **enskilda pins** och rensning behåller kartvyn.
4. Inloggad användare kan skapa privat pin med position, platsnamn och permit-status; redigera, flytta, publicera och privatisera den, **förutsatt att placeringsreglerna klaras**.
5. En annan användare kan inte läsa/redigera privat pin eller privata anteckningar till en offentlig pin.
6. Pin Creator tillåter 1–3 former, 48 färger, S/M/L, rotation i 15°-steg och sparad design som påverkar alla egna pins.
7. Private har samma färger som Public men ett separat hänglås. Popular använder 5/25/100-gränser och blå eld vid 100+.
8. Kluster visar antal och populäraste pinnens design/effekt; enkelklick ger sammanfattning, dubbelklick zoomar. Artlistan är unik, alfabetisk och följer behörigheter.
9. Efter favorisering kan originalet privatiseras och återpubliceras utan att favoritrelationen försvinner; gamla snapshots förändras inte. Bilder går inte längre att läsa efter privatisering.
10. Ta bort favorit kräver bekräftelse och tar bort kopians egna data. Administrativ borttagning av original för regelbrott kaskadraderar kopior i appen.
11. Besökare kan använda Compendium utan konto; regionfilter och global sökning fungerar även med alternativa registrerade språknamn.
12. Artens Distribution visar biogeografisk utbredning, medan Find on World Map visar **användarregistrerade platser** och ramar in matchande pins.
13. Om veriferade betesuppgifter saknas visas inte Preferred Baits. Appen hittar aldrig på artfakta i bakgrunden.
14. My Gallery grupperar per originalpin eller visar All Photos; offentlig profil visar inga privata bilder; metadata såsom EXIF GPS avlägsnas före lagring.
15. Pins som försöker skapas eller flyttas in i en korrekt verifierad spärrzon nekas på serversidan, om zonkontrollen är implementerad.
16. **Vattenavstånd:** skapande och flytt inom **200 m** från godkänd vattengeometri kan sparas om andra krav också uppfylls; avstånd **över 200 m** ger ett servernekat svar och ett begripligt felmeddelande, i både privat och offentligt läge. Försök via direkt API-anrop får inte gå förbi spärren.
17. Om vattenavstånd **inte kan verifieras** ska platsen nekas med ett **annat, korrekt** meddelande än ”för långt från vatten”. Testa både sjö, vattendrag och kust där tillförlitliga data finns.
18. Trophies och News är bara platshållare; ingen dold eller utlovad funktionalitet byggs utan särskilt beslut.

## 18. Fortfarande öppna frågor — återkom utan att blanda ihop dem med beslut

- **Exakt utvecklingsordning och leveransgräns** under de cirka 40–50 timmarna. Användaren vill ha en realistisk bedömning och tydliga kompromisser.
- Om en särskild **Add Fishing Spot/placeringsläge** ska krävas för att undvika oavsiktliga karttryck är inte fastställt.
- Exakt innehåll och placering av **kontinentgenvägar** i glob-UI, och anpassning vid olika skärmstorlekar.
- Exakt antal geometriska **formtyper** i Pin Creator (1–3 former per konstruktion är däremot fastställt).
- Eventuell senare funktionalitet för **Trophies** och **News** är inte beslutad. I nuvarande omfattning är de **icke-funktionella designplatshållare**.
- Omfattning och datakvalitetskontroll för **100+ arter** och deras illustrationer; licens och villkor för vald kart-/geokodningstjänst.
- **Vattenvalideringens datakälla, täckning och vilka vattenobjekt som räknas** (sjöar, åar, kust m.m.) måste granskas praktiskt. Den fastställda produktsregeln är en hård 200-metersgräns, inte ett förslag.
- Exakta internationella källor och täckningsgrad för skyddade områden. Rättslig bedömning av snapshots vid kontoradering och vanlig originalborttagning.
- Eventuell prestandafallback för **många samtidigt synliga animerade 3D-pins**, samt konfiguration för minskad rörelse.

---

## 19. Instruktion för nästa steg med Kiro

1. Granska detta som **produktbeslut + prioriteringsförslag**, inte som order att koda allt samtidigt.
2. Föreslå en **realistisk implementation i etapper**, där säker datamodell, glob/karta och grundläggande pins fungerar före extra visuella och sociala funktioner.
3. För varje etapp: specificera verifierbar funktion, beroenden, risker, testfall, och vad som kan skjutas upp utan att förstöra produktvisionen.
4. Stäm av säkerhet och kostnader för valda tjänster. Be om användarens beslut vid verkligt öppna frågor — men upprepa inte redan fattade beslut.
5. När användaren uttryckligen godkänner genomförandet: arbeta på en egen Git-branch, lägg aldrig hemliga nycklar i repositoryt, och hjälp användaren förstå/granska AI-genererad kod.
