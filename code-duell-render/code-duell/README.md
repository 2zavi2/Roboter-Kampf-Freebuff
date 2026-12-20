# Prompt-Roboter

Multiplayer-Spiel für den Browser: Bis zu 4 Spieler geben ihrer Roboter-KI einen
Befehl in normaler Sprache, zum Beispiel:

> Strecke deine Arme aus und laufe auf den Gegner zu und stoße ihn um.

Die KI übersetzt den Befehl in ein Kampf-Gehirn. Der Roboter führt es sofort aus
und reagiert 60-mal pro Sekunde. Man muss keinen Code schreiben. Man kann den
Befehl auch mitten im Kampf ändern.

## Spiel-Features

- Schräge 70°-Kamera auf eine Arena mit Wänden, Eckpfeilern mit Leuchtturm-Spitzen,
  Scheinwerferkegeln, Sechseck-Emblem und Warnstreifen. Silberne Kampfroboter mit
  Panzerplatten, Schulterplatten, Jetpack, Antenne, Leuchtaugen und Farbring.
  Dazu Explosionen, Funken, Rauch, Schockwellen und Sound (Ton lässt sich oben aus schalten).
- Grafik: Vier Maps mit eigenem Licht und Farbe – **Arena**, **Kisten-Arena**,
  **Dach bei Nacht** (Sterne, Skyline, Regen) und **Lavahalle** (glühende Risse,
  Glutfunken, roter Schimmer). Dazu Zuschauer-Tribüne, die bei Treffern jubelt,
  Wandbildschirme mit Laufschrift, Lauflicht an der Wand, wandernder Lichtkegel,
  nasse Bodenreflexe, Bodennebel und weiches Leuchten (Bloom) um helle Stellen.
- Roboter: wandernde Glanzstreifen auf dem Metall, weicher Schatten, Kratzer, Ruß
  und Funken bei wenig Leben, flackernde Augen bei 1–2 Leben, Ziel-Licht aus dem
  Auge, Rückstoß im Arm beim Schuss, Staubwolken beim Laufen, Sprint-Funken und
  Dampf in der Luft. Jeder Roboter-Typ sieht anders aus: Ramm-Bot (Armbänder,
  wütende Braue), Flip-Bot (Flügel am Jetpack), Schild-Bot (Schildarm) und
  Wirbel-Bot (Kreisel auf den Schultern). Teamband und Startnummer zeigen Team
  und Platz. Am Rundenende fährt die Kamera zum Sieger.
- Jeder Roboter hat 10 Leben. Laser und ein Stoß kosten 1 Leben.
- Fähigkeiten: laufen, umkreisen, Stürmen, Arme ausfahren, umstoßen (Gegner liegt
  0,8 s), Laser, Schutzschild, Sprint, Wirbel-Angriff, Ausweichen, Sprüche.
- Schrittfolgen: Die KI führt auch mehrteilige Befehle in Reihenfolge aus, z. B.
  „Erst springen, dann schießen, danach umstoßen.“ Der Plan hat dafür das Feld
  `sequence` (bis 6 Schritte). Danach kämpft die normale KI weiter.
- Luft-Tricks: **Backflip**, **Frontflip**, **Sideflip** und **Sprung**. Der Roboter
  springt wirklich in die Luft und dreht sich. Bodenschüsse fliegen unter ihm durch.
  Mit `trickShot: foot_shoot` feuert er mitten im Trick aus dem Fuß Laser.
  Beispiel-Befehl: „Mach einen Backflip und feuere aus dem Fuß in der Luft einen Laser ab.“
- Die KI übersetzt den Befehl in einen Plan mit Trick, Regeln, Strategie und
  Fähigkeiten. Im Kampf zielt sie mit Vorhalt, weicht Kugeln und Angriffen aus,
  tänzelt beim Schießen, wechselt das Ziel bei blockierten oder fliegenden Gegnern,
  meidet Ecken und kämpft in der Sturmzone.
- Computer-Bots: Der Host kann im Hauptmenü bis zu 4 Plätze mit Bots füllen.
  Bots haben feste Pläne (Ramm-Bot, Flip-Bot, Schild-Bot, Wirbel-Bot), schreiben
  im Chat und können wie Spieler gekickt werden.
- Map und Modus (Host im Hauptmenü): **Arena**, **Kisten-Arena**, **Dach bei Nacht**
  oder **Lavahalle**; in der Kisten-Arena stehen drei zerstörbare Kisten als Deckung
  (Kugeln prallen ab, Roboter laufen nicht durch; nach 6 Treffern zerbricht eine
  Kiste in Trümmer und Panzerteile). Dazu **Jeder für sich** oder **2 gegen 2**
  (Team Blau gegen Team Orange, eigene Treffer zählen nicht).
- Power-ups: Alle paar Sekunden erscheint ein leuchtendes Power-up: +3 Leben,
  Tempo (schneller laufen) oder Schnellfeuer (doppelte Schussrate).
- Countdown 3-2-1 vor jeder Runde. „Nochmal“ darf nach dem Rundenende jeder
  Spieler drücken.
- Schadenszahlen (-1), Combo-Anzeige (x2, x3 …) bei schnellen Treffern und
  Konfetti für den Sieger am Rundenende.
- Befehl-Vorschläge zum Anklicken und ein Verlauf der zuletzt gesendeten Befehle
  (im Browser gespeichert).
- Leise Hintergrundmusik über den Ton-Knopf (mit „🔇 Ton aus“ schaltet alles aus).
- Automatisches Neu-Verbinden: Bei kurzem Verbindungsabbruch versucht der Browser
  bis zu 8-mal, dem Raum wieder beizutreten.
- Multiplayer-Chat: Nachrichten erscheinen im Chat-Panel und als Sprechblase über
  dem eigenen Roboter. Neue Spieler sehen die letzten Nachrichten. Roboter mit
  „Sprüche“-Fähigkeit rufen auch Sprüche in den Chat, Bots plaudern mit, und
  Systemmeldungen zeigen Start und K.O.s.
- Aufbau der Seite: Die Map nimmt fast den ganzen Bildschirm ein, die
  Befehlsleiste sitzt direkt darüber (Beispiele, Verlauf und Roboter-Info unter
  „💡 Beispiele & Infos“). Chat und Spielerliste stehen rechts neben der Map und
  bleiben beim Scrollen sichtbar.
- Der Host (👑) kann Spieler im Hauptmenü mit „Kicken“ aus dem Raum entfernen.
- Sturmzone: Ab 42 Sekunden schrumpft die sichere Fläche. Wer draußen steht,
  verliert Leben. So endet jede Runde.

## Starten (lokal)

```bash
npm install
npm start
```

Dann `http://localhost:3000` öffnen. Ein Spieler erstellt einen Raum und teilt
den 4-stelligen Code oder den Link. Bis zu 4 Spieler treten bei.

## KI-Schlüssel

Ohne Schlüssel nutzt der Server das eingebaute „Blitz-Gehirn“. Es versteht
deutsche Stichworte und baut daraus den Plan. Das Spiel läuft damit sofort.

Für echte KI-Freiheit (jeder Wunsch wird frei übersetzt) setzt du diese
Umgebungsvariablen:

| Variable     | Bedeutung                         | Standard                     |
|--------------|-----------------------------------|------------------------------|
| `AI_API_KEY` | Schlüssel der KI                  | leer (Blitz-Gehirn)          |
| `AI_BASE_URL`| OpenAI-kompatible Adresse         | `https://api.openai.com/v1`  |
| `AI_MODEL`   | Modellname                        | `gpt-4o-mini`                |

Jeder OpenAI-kompatible Anbieter geht. Für schnelle Antworten eignet sich Groq:

```
AI_BASE_URL=https://api.groq.com/openai/v1
AI_MODEL=llama-3.3-70b-versatile
```

Der Schlüssel steht nur auf dem Server. Er kommt nie in den Browser.

## Auf GitHub legen

```bash
git init
git add .
git commit -m "Prompt-Roboter: Multiplayer-KI-Duell"
git branch -M main
git remote add origin https://github.com/DEIN-NAME/prompt-roboter.git
git push -u origin main
```

## Mit Render verbinden

1. Auf [render.com](https://render.com) anmelden.
2. **New → Web Service** wählen und das GitHub-Repo verbinden.
3. Einstellungen:
   - Runtime: **Node**
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Plan: **Free**
4. Unter **Environment** `AI_API_KEY` eintragen (optional, aber empfohlen).
5. **Create Web Service** klicken.

Alternativ liegt eine `render.yaml` bei. Damit legt Render den Dienst über
**New → Blueprint** selbst an. `AI_API_KEY` fragt Render beim Anlegen ab.

Render setzt den Port selbst über `PORT`. Der Server nutzt ihn automatisch.
HTTPS und WSS laufen über denselben Dienst.

## Hinweis zum kostenlosen Plan

Render schläft den Dienst nach 15 Minuten ohne Besuch ein. Der erste Aufruf
braucht dann etwa 30 bis 60 Sekunden. Danach läuft das Spiel normal.

## Aufbau

- `server.js` – Node.js-Server mit `ws`. Liefert die Seite aus, verwaltet Räume
  und rechnet das Duell (60 Schritte pro Sekunde).
- `brain.js` – Übersetzt den Befehl in ein Plan-JSON. Mit Schlüssel über eine
  KI, sonst über das eingebaute Blitz-Gehirn.
- `public/index.html` – Oberfläche und Zeichnen des Feldes: Kamera-Projektion,
  Roboter-Modelle (inklusive Saltos in der Luft), Partikel, Effekte, Chat,
  Kicken und Ton (Canvas 2D).
- Keine Datenbank nötig. Räume liegen nur im Speicher.
- Die Grafik ist reines Canvas 2D (keine Bilder, keine Bibliotheken).
