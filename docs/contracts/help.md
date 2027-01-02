# Help and the manual

Built in M15. The texts in `frontend/src/app/help/` are the source; those below were the drafts. `answers` is only in the manual, as each of its choices is explained where it is made. One text explains one choice. A small question mark beside the choice opens it in a dialog, and the manual shows the same texts by subject (user, 2026-12-30: "to not risk having dated texts scattered around"). No cursor with a question mark: a phone has none.

## The source

`frontend/src/app/help/`, all of it fetched when first needed, by `import()`:

| File | Holds |
|---|---|
| `help.sv.json`, `help.en.json` | `{"timing":{"title":"Svarstid","text":["...","..."]}}`: each entry of `text` is a paragraph, a list inside it is a bulleted list. No markup |
| `subjects.ts` | the subjects in order, and the ids in each |
| `manual-page.ts` | `/manual`, for anyone, without login; `/manual#timing` goes to a text |
| `help.ts` | `<app-help topic="timing" />`: the question mark. The type of `topic` is the ids of the English file, so an unknown one does not build |

- Texts are apart from `sv.json` and the `*.en.json` of the pages, as those are fetched by everyone who opens the page. Only the link to the manual is in the first download: at most 1 kB more.
- **The question mark** is a button at least as large as the app's other icon buttons, beside the heading or label that it explains and never inside it. Its name is "Hjälp: Svarstid". It opens the `Dialog` of `ui/`, with the title, the text, "Mer i handboken" (a new tab) and "Stäng". If the text cannot be fetched, the dialog says so and offers to try again. Nothing on the page moves, and what has been typed stays.
- **The manual** is a link beside the language button, "Handbok" / "Manual", on every page with that button except those of a running game, which nobody should leave by mistake. It opens in a new tab, as a page may hold unsaved work. It has a list of its subjects first, and is printable.
- **Choices already explained on the page** get no question mark. What a help text says is removed from the page only if it is said twice.

**Tests** (`tools/help.test.mjs`, with the ordinary ones):

- both languages have the same ids, with as many paragraphs and points;
- each id is in exactly one subject, and is opened by a `topic` somewhere, or is listed as only for the manual;
- each name in quotation marks, ”Starta spel” or “Start game”, is a text of the interface in that language. A button that gets a new name then fails the test until the help follows.

**Pictures:** none to begin with. A picture of the app must be made anew in both languages at each change of looks, and the studio already shows a live preview. If one is needed it is a drawing in the app's own components, as on the cards of "Vad vill du börja med?".

**Not chosen:** Markdown needs a parser in the browser or a step in the build, for texts that need two shapes. More keys in `sv.json` make the first download of everyone with Swedish larger. A manual on a site of its own ages by itself, and is the user's very worry.

## The texts

Drafts: whoever builds may improve them, keeping what they say. "Värden" and "spelarna", never "du" for either; "du" only in texts for players. Each says what the choice does and gives an example.

### Subject: Kom igång / Getting started (only in the manual)

**`start-make`** Göra ett quiz / Making a quiz

> - Logga in och öppna ”Mina quiz”. Skriv ett namn och tryck på ”Skapa quiz”.
> - Tryck på ”Lägg till fråga” och välj ett förslag. Allt i det går att ändra.
> - Den gula rutan i studion säger vad som fattas. Prova att svara på mobilen i förhandsvisningen och tryck på ”Spara frågan”.
> - ”Testa” spelar igenom hela quizet utan andra spelare.
> - Under ”Färdiga quiz” finns sådana som går att spela direkt. ”Gör en kopia” ger ett eget att ändra i.

> - Log in and open “Your quizzes”. Type a name and press “Create quiz”.
> - Press “Add question” and choose a suggestion. Everything in it can be changed.
> - The yellow box in the studio says what is missing. Try answering on the phone in the preview, then press “Save question”.
> - “Try” plays the whole quiz without other players.
> - Under “Ready-made quizzes” are some that can be played at once. “Make a copy” gives one of your own to change.

**`start-host`** Hålla i ett spel / Hosting a game

> - ”Starta spel” öppnar värdens skärm med en PIN-kod och en QR-kod. Visa den på en tv eller projektor, så att alla ser.
> - Spelarna går med på sina telefoner. De behöver inget konto.
> - ”Starta spelet” visar den första frågan. Sedan går värden vidare i sin egen takt.
> - Laddas värdens sida om fortsätter spelet där det var.

> - “Start game” opens the host’s screen with a PIN and a QR code. Show it on a TV or projector for everyone to see.
> - The players join on their phones. They need no account.
> - “Start the game” shows the first question. The host then goes on at any pace.
> - If the host’s page is reloaded, the game goes on where it was.

**`start-play`** Spela med / Playing

> - Skanna QR-koden på värdens skärm, eller öppna adressen och skriv PIN-koden. Välj ett smeknamn och tryck på ”Gå med”.
> - Välj eller skriv ditt svar och tryck på ”Skicka svar”. Fram till dess går det att ändra, men inte efteråt.
> - Det som är valt men inte skickat räknas ändå när frågan stängs. Det räknas då som skickat i den stunden, så ger snabbare svar mer poäng lönar det sig att skicka.
> - Tappar telefonen kontakten ansluter den igen av sig själv, och poängen är kvar.
> - Den som är inloggad när den går med hittar spelet efteråt under ”Mina spel”.

> - Scan the QR code on the host’s screen, or open the address and type the PIN. Choose a nickname and press “Join”.
> - Choose or write your answer and press “Send answer”. Until then it can be changed, but not afterwards.
> - What is chosen but not sent still counts when the question closes. It then counts as sent at that moment, so where faster answers score more, sending pays.
> - If the phone loses the connection it connects again by itself, and the points remain.
> - Whoever is logged in when joining finds the game afterwards under “Your games”.

**`start-alone`** Spela på egen hand / Playing on your own

> Det finns två sätt utan värd:
> - ”Öva” är för den som har quizet: utan klocka, och så många gånger man vill.
> - ”Dela” ger en länk. Alla som har den spelar när det passar dem och hamnar i samma ställning.

> There are two ways without a host:
> - “Practise” is for whoever has the quiz: without a clock, and as often as wanted.
> - “Share” gives a link. Everyone who has it plays when it suits them, and lands on the same scoreboard.

### Subject: Quizet / The quiz

**`timing`** Svarstid / Time to answer. Opened at the quiz's timing, and at a question's own.

> - ”Tidsgräns, snabbare svar ger mer poäng”: ett rätt svar direkt ger alla poäng, och i sista stund hälften. Passar tävlingar.
> - ”Tidsgräns, snabbhet ger inga extra poäng”: alla rätta svar inom tiden ger lika mycket. Passar när spelarna behöver tänka.
> - ”Ingen tidsgräns”: frågan är öppen tills alla har svarat, eller tills värden går vidare.
>
> Valet gäller hela quizet. En enskild fråga kan ha ett eget. Frågor med ledtrådar eller flera delar ger aldrig extra poäng för snabbhet.

> - “Time limit, faster answers score more”: a right answer at once gives all the points, and at the last moment half. Suits competitions.
> - “Time limit, speed gives no extra points”: every right answer in time gives the same. Suits questions that need thought.
> - “No time limit”: the question is open until everyone has answered, or until the host goes on.
>
> The choice is for the whole quiz. A single question can have its own. Questions with clues or several parts never give extra points for speed.

**`playback`** Var ljud och video spelas / Where sound and video play. Opened at the choice.

> - ”På värdens skärm”: ljudet kommer från värdens dator eller tv. Bäst när alla är i samma rum.
> - ”På spelarnas enheter (passar små grupper)”: var och en trycker på en knapp och lyssnar själv. Bäst när spelarna sitter på olika ställen, till exempel i ett videosamtal.
>
> När någon övar eller spelar med en länk är det alltid den egna enheten som spelar.

> - “On the host’s screen”: the sound comes from the host’s computer or TV. Best when everyone is in the same room.
> - “On the players’ devices (suits small groups)”: each player presses a button and listens alone. Best when the players are in different places, such as in a video call.
>
> For practice, and for a shared link, the own device always plays.

**`share`** Dela med länk / Sharing by a link. Opened on the page of shared links.

> - Länken spelar quizet som det var när länken skapades. Ändras quizet behövs en ny länk, och den får en egen ställning.
> - Alla som får länken kan spela, utan konto. Namnen i ställningen syns för alla som har den.
> - Fri text rättas mot de svar som står i frågan, eftersom ingen värd är med.
> - En stängd länk släpper inte in nya spelare, men de som har börjat kan spela klart.
> - Varje svar skickas med ”Skicka svar”. Det som är valt men inte skickat räknas när tiden är slut, som skickat i den stunden.

> - The link plays the quiz as it was when the link was made. After a change a new link is needed, with a scoreboard of its own.
> - Everyone who gets the link can play, without an account. The names on the scoreboard are seen by all who have it.
> - Free text is judged by the answers in the question, as no host is there.
> - A closed link lets no new players in, but those who have begun can finish.
> - Every answer is sent with “Send answer”. What is chosen but not sent counts when time is up, as sent at that moment.

**`practice`** Öva / Practising. Opened on the practice page.

> - Det rätta svaret visas efter varje fråga. Ingen klocka går.
> - Svaret skickas med ”Skicka svar”. Med ”Visa rätt eller fel direkt” rättas det som skrivs, namnges eller dras redan när det fylls i, och då räknas det första svaret. Val bland svar rättas först med knappen.
> - ”Öva på det som blev fel” frågar bara om det som inte satt, tills allt är rätt.
> - Det bästa resultatet sparas, och bara från en omgång med alla frågor. Ingen annan ser det.

> - The right answer is shown after each question. No clock runs.
> - An answer is sent with “Send answer”. With “Show right or wrong at once”, what is typed, named or dragged is told as soon as it is filled in, and the first answer counts. A choice among answers is judged only with the button.
> - “Practise what was wrong” asks only about what was missed, until all of it is right.
> - The best result is saved, and only from a round with all the questions. Nobody else sees it.

### Subject: Studion / The studio

**`areas`** Områden / Areas. Opened at the first area's heading.

> En fråga byggs av områden: rutor under eller bredvid varandra. I ett område ligger texter, bilder, ljud, en karta eller annat.
>
> ”Spelarna svarar här” slås på i det område som har svaren att välja bland. Kartor, skalor och skrivrutor har egna val för hur spelarna svarar. Allt annat är bara att titta på.
>
> Exempel: frågan överst, en bild till vänster och fyra svar till höger är tre områden.

> A question is built from areas: boxes below or beside one another. An area holds texts, pictures, sound, a map or other things.
>
> “Players answer here” is turned on in the area with the answers to choose from. Maps, scales and text fields have their own choices for how players answer. Everything else is only to look at.
>
> Example: the question at the top, a picture to the left and four answers to the right are three areas.

**`answers`** Väljer, parar ihop eller sorterar / Pick, match pairs or sort. Opened beside the word "Spelarna" of that choice.

> - ”väljer”: spelarna trycker på det rätta. Exempel: vilken är Sveriges huvudstad?
> - ”parar ihop”: varje sak har en egen partner. Exempel: Oslo hör till Norge och Rom till Italien. Lika många saker som partner.
> - ”sorterar”: det finns några grupper, och flera saker hör till samma. Exempel: häst och val är däggdjur, örn och uggla är fåglar.
>
> Att para ihop och sortera ger poäng för varje sak som hamnar rätt. Spelarna får sakerna i blandad ordning.

> - “pick”: the players press what is right. Example: which is the capital of Sweden?
> - “match pairs”: each thing has a partner of its own. Example: Oslo belongs to Norway and Rome to Italy. As many things as partners.
> - “sort”: there are a few groups, and several things belong to the same. Example: horse and whale are mammals, eagle and owl are birds.
>
> Pairs and sorting give points for each thing that is put right. The players get the things in a mixed order.

**`map`** Rätt svar och markerat / Right answer and marked. Opened at a map's choice of how players answer.

> - ”sätter en nål”: spelarna pekar ut något på kartan. ”Rätt svar” är dit nålen ska, och syns först när frågan är stängd. ”Visa markerat för spelarna” är något de ser hela tiden, som ett land som frågan handlar om.
> - ”namnger det markerade”: tvärtom. Spelarna ser vad som är markerat och skriver vad det heter. ”Markera en hel grupp” tar till exempel alla länder i Europa på en gång.
>
> Är det rätta ett land eller en region måste nålen sitta innanför gränsen.

> - “place a pin”: the players point something out on the map. “Right answer” is where the pin belongs, and shows only when the question is closed. “Show marked to the players” is something they see all the time, such as a country that the question is about.
> - “name what is marked”: the other way round. The players see what is marked and type its name. “Mark a whole group” takes, for example, all countries in Europe at once.
>
> If the right answer is a country or a region, the pin must be inside its border.

**`near`** Nästan rätt / Nearly right. Opened at "Rätt inom" of a map, a number and a scale.

> Två avstånd bestämmer poängen när spelarna gissar nära:
> - Inom det första ger svaret alla poäng.
> - Från det andra ger svaret inga poäng. Däremellan sjunker de jämnt.
>
> Exempel: rätt inom 50 km och inga poäng från 250 km. En nål 150 km från staden ger då hälften.
>
> Med 1 poäng per fråga avrundas allt som inte är helt rätt ned till 0. Höj frågans poäng för att nära ska löna sig.

> Two distances decide the points when players guess close:
> - Within the first, the answer gives all the points.
> - From the second, it gives none. In between they fall evenly.
>
> Example: right within 50 km and no points from 250 km. A pin 150 km from the city then gives half.
>
> With 1 point a question, everything that is not fully right is rounded down to 0. Raise the question’s points to make close guesses pay.

**`parts`** Frågor med flera delar / Questions with several parts. Opened at the points of such a question.

> Frågan har flera saker att få rätt, som 47 länder att namnge. ”Poäng för varje rätt” ges för var och en av dem.
>
> Under ”Poäng” kan svaren vara värda olika mycket. Valet ”olika för varje svar” ger varje svar sina egna poäng, och ”efter antal rätt” ger poäng för hur många som blev rätt, till exempel 1 poäng för ett rätt, 3 för två och 5 för alla tre. Då finns inget minus, och för nästan rätt bara ett avstånd.
>
> ”Minus för varje fel” och ”Minus för varje missad” är 0 från början. Med minus för fel lönar det sig inte att chansa. Missad betyder att spelaren inte svarade på den delen.
>
> Exempel: 10 poäng för rätt och 5 minus för fel. Åtta rätt och två fel ger 70. En fråga ger aldrig mindre än 0.

> The question has several things to get right, such as 47 countries to name. “Points for each right” are given for every one of them.
>
> Under “Points”, answers can be worth different amounts. The choice “different for each answer” gives each answer points of its own, and “by how many are right” gives points for the number of right ones, such as 1 point for one right, 3 for two and 5 for all three. Then there is no minus, and nearly right has one distance.
>
> “Minus for each wrong” and “Minus for each missed” begin at 0. With a minus for wrong answers, guessing does not pay. Missed means that the player gave no answer to that part.
>
> Example: 10 points for right and minus 5 for wrong. Eight right and two wrong give 70. A question never gives less than 0.

**`scale`** Så rättas en skala / How a scale is judged. Opened at "Rätt är" under "Fler val".

> - ”nära värdet”: varje sak ska hamna nära sitt tal. Exempel: när månlandningen var, på en skala med årtal.
> - ”rätt ordning”: bara ordningen räknas, inte var på linjen. Exempel: planeterna från minst till störst.
>
> ”Varje steg är lika många gånger större” är för tal som skiljer sig mycket, som folkmängder: 1 miljon, 10 miljoner och 100 miljoner får då lika långt mellan sig. Avstånden anges i procent.
>
> Skalan mellan ”årtal” är för år före och efter Kristus, som när Kleopatra dog: bredvid varje år väljs ”f.Kr.” eller ”e.Kr.”.

> - “near the value”: each thing belongs near its number. Example: when the moon landing was, on a scale of years.
> - “the right order”: only the order counts, not where on the line. Example: the planets from smallest to largest.
>
> “Each step is so many times larger” is for numbers that differ a lot, such as populations: 1 million, 10 million and 100 million then stand equally far apart. The distances are given in percent.
>
> A scale of “years” is for years before and after Christ, such as when Cleopatra died: “BC” or “AD” is chosen beside each year.

**`typing`** Hur text rättas / How typed answers are judged. Opened at "Spelarna skriver".

> - ”fri text”: ett svar som står i listan är rätt direkt, oavsett stora och små bokstäver. Andra svar visas för värden, som avgör under spelet. Skriv därför gärna flera stavningar.
> - ”ett tal”: rättas av sig själv, även nästan rätt om frågan tillåter det.
> - ”ur en lista”: spelarna får förslag medan de skriver, så stavningen spelar ingen roll. Inget behöver bedömas.

> - “free text”: an answer on the list is right at once, whether in capitals or not. Other answers are shown to the host, who decides during the game. Several spellings on the list therefore help.
> - “a number”: judged by itself, also as nearly right if the question allows it.
> - “from a list”: the players get suggestions as they type, so spelling does not matter. Nothing needs judging.

**`clues`** Ledtrådar / Clues. Opened at the switch.

> Frågan börjar svårt och blir lättare. Varje ledtråd visar något nytt och sänker poängen.
>
> Exempel: ”Landet har 21 öar” ger 5 poäng, ”Huvudstaden börjar på B” ger 3 och flaggan ger 1.
>
> Alla spelare får ledtrådarna samtidigt. Den som svarar tidigt får poängen för ledtråden som visades då, och svaret går inte att ändra. Tiden gäller varje ledtråd för sig.
>
> Med ”Byt ut den förra” tar en ny ledtråd platsen för den förra i samma område. Välj ”hela tiden” för det som ska stå kvar, som själva frågan.

> The question begins hard and becomes easier. Each clue shows something new and lowers the points.
>
> Example: “The country has 21 islands” gives 5 points, “Its capital begins with B” gives 3 and the flag gives 1.
>
> All players get the clues at the same time. Whoever answers early gets the points of the clue shown then, and the answer cannot be changed. The time is for each clue by itself.
>
> With “Replace the one before”, a new clue takes the place of the one before in the same area. Choose “all the time” for what should stay, such as the question itself.

**`clips`** Delar av ett ljud eller en video / Parts of a sound or video. Opened at "Lägg till en del".

> Utan delar spelas hela filen. En del är en bit av den, från en tid till en annan. Delarna spelas i den ordning de står, med en kort paus emellan.
>
> ”Börja här” och ”Sluta här” tar tiden där uppspelningen är just nu.
>
> Med ledtrådar kan delarna komma en i taget. Exempel: introt ger 5 poäng, versen 3 och refrängen 1.

> Without parts the whole file is played. A part is a piece of it, from one time to another. The parts play in the order they stand, with a short pause between them.
>
> “Start here” and “End here” take the time where the playing is right now.
>
> With clues, the parts can come one at a time. Example: the intro gives 5 points, the verse 3 and the chorus 1.

### Subject: Under spelet / During the game

**`phone`** Får du inte in telefonen? / Phone won’t connect? The dialog that the lobby has already: its texts, `host.help.*`, move here, and the address is shown below them.

**`judging`** Bedöma svar / Judging answers. Opened where answers are judged.

> Här står svar i fri text som inte fanns i frågans lista. Lika svar från flera spelare står på en rad, och ett tryck gäller för alla.
> - Poängen räknas om direkt när värden trycker på ”Rätt”.
> - ”Resten är fel” avgör alla som är kvar.
>
> Nästa fråga väntar tills allt är bedömt. När frågan är avslutad öppnas listan av sig själv på storskärmen, så att ingen får en ledtråd. Vill värden hellre bedöma medan frågan är öppen går det på telefonen: tryck på ”Bedöm på telefonen”.

> Here are free text answers that were not on the question’s list. Equal answers from several players are one row, and one press is for all of them.
> - The points are counted again as soon as the host presses “Right”.
> - “The rest are wrong” decides all that remain.
>
> The next question waits until all are judged. When the question is closed, the list opens by itself on the big screen, so that no player gets a hint. A host who would rather judge while the question is open can do so on a phone: press “Judge on your phone”.

### Subject: Konto och administration / Account and administration

**`administrator`** Vad en administratör kan göra / What an administrator can do. Opened at "Gör till administratör".

> En administratör ser alla användare och kan öppna deras quiz och filer, ta bort dem, ge ett nytt lösenord och bestämma vilka som får registrera sig. En administratör kan också göra andra till administratörer.
>
> Ett nytt lösenord från en administratör tar bort rollen, för säkerhets skull.

> An administrator sees all users and can open their quizzes and files, delete them, give a new password and decide who may register. An administrator can also make others administrators.
>
> A new password from an administrator takes the role away, to be safe.

**`privacy`** Vad som sparas / What is stored (only in the manual; ADR 0035 adds a paragraph)

> - Om den som har ett konto: användarnamnet, lösenordet i en form som ingen kan läsa, e-postadressen om inbjudan hade en, samt quiz, filer och spel.
> - Om den som spelar utan konto: smeknamnet, svaren och poängen, i historiken hos spelare med konto. De tas bort när värden tar bort sitt konto.
> - Kakor används bara för inloggning och spelet. Inget skickas till annonsörer.
> - ”Ta bort kontot” under ”Mitt konto” tar bort konto, quiz, filer och delade länkar direkt.
>
> Den som driver den här installationen ansvarar för uppgifterna och kan se dem.

> - About someone with an account: the user name, the password in a form that nobody can read, the email address if the invite had one, and quizzes, files and games.
> - About someone who plays without one: the nickname, answers and points, in the history of players with an account. They are removed when the host deletes the account.
> - Cookies are used only for logging in and for the game. Nothing is sent to advertisers.
> - “Delete account” under “Your account” removes the account, quizzes, files and shared links at once.
>
> Whoever runs this installation is responsible for the data and can see it.

Whoever builds `privacy` checks each line against the code first, backups and logs included. It describes the app and is no legal advice.
