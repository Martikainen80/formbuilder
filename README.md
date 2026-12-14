# FormBuilder — Adaptives Indoor-Cycling & AI Coaching

Eine moderne Web-App als Alternative zu Zwift:
* **Smart-Trainer-Steuerung (Web Bluetooth FTMS `0x1826`)** für **Wahoo KICKR CORE** und **Tacx NEO** (ERG-Modus für strukturierte Intervalle & SIM-Modus für automatische Steigungssimulation)
* **3D-Strecken & ClimbPro-Höhenprofil** (Sustenpass, Gotthard Tremola, Alpe d'Huez + eigener GPX-Upload)
* **Gemini AI Coach** (Google Vertex AI / Gemini via Firebase Cloud Functions) — erstellt & passt Trainingspläne dynamisch auf Basis deiner Form an
* **Whoop Integration** — trackt Recovery, HRV, Ruhepuls (RHR) und Schlaf als Grundlage für deine tägliche Trainingssteuerung
* **Direkter Strava-Export** — generiert Strava-kompatible TCX-Dateien (inkl. Watt, Puls, Trittfrequenz & GPS) und lädt sie direkt zu Strava hoch

---

## Lokal starten (inkl. Simulator-Modus)

```bash
npm install
npm run dev
```

Die App startet sofort im **Demo-/Simulator-Modus** — du kannst ERG-Workouts, 3D-Passfahrten, den Gemini-Coach und den Strava-Export direkt testen, bevor du API-Keys hinterlegst.

---

## Hinweis für iPhone 15 Pro & iPad

Apple blockiert Web Bluetooth in Safari und Chrome auf iOS/iPadOS.
* **Planen, Chatten mit Gemini, Whoop-Statistiken:** Funktioniert direkt in Safari & Chrome.
* **Live-Fahrt mit KICKR CORE / Tacx NEO auf iPhone/iPad:** Öffne die Firebase-URL einfach in der kostenlosen iOS-App **Bluefy** (oder nutze Chrome auf einem Laptop/Android-Tablet).

---

## Firebase Hosting, Vertex AI / Gemini, Whoop & Strava verbinden

1. **Firebase-Projekt anlegen** (Region `europe-west6` Zürich empfohlen) und Blaze-Plan aktivieren.
2. `.env.example` nach `.env` kopieren und die Firebase-Werte eintragen.
3. Secrets für die Cloud Functions setzen:
   ```bash
   firebase functions:secrets:set GEMINI_API_KEY
   firebase functions:secrets:set STRAVA_ACCESS_TOKEN
   firebase functions:secrets:set WHOOP_ACCESS_TOKEN
   ```
4. Bauen und deployen:
   ```bash
   npm run build
   cd functions && npm install && npm run build && cd ..
   firebase deploy
   ```
