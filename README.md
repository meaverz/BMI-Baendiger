# BMI Bändigen

Installierbare Web-App ohne Build-Schritt. Alle Einträge liegen im Browser des jeweiligen Geräts.

## Online stellen

Die Kamera funktioniert nur über `https://`. Der Inhalt dieses Ordners muss daher auf einen Webspace, zum Beispiel GitHub Pages:

1. Dieses Repository öffnen.
2. Settings → Pages → Branch `main`, Ordner `/ (root)` auswählen.
3. https://meaverz.github.io/BMI-Baendiger/ am Handy öffnen. iPhone: Teilen → Zum Home-Bildschirm. Android: Menü → App installieren.

Auf dem iPhone hat die installierte App einen eigenen Speicher, getrennt von Safari. Links von Freunden dort unter "Freunde" einfügen.

## Automatischer Abgleich mit Freunden (optional)

Ohne Einrichtung teilt man Tageslinks. Damit sich alles von selbst aktualisiert:

1. Auf supabase.com ein kostenloses Projekt anlegen.
2. Im SQL Editor den Inhalt von `supabase.sql` ausführen.
3. Projekt-URL und den "publishable" (oder "anon") Key in `config.js` eintragen und neu hochladen. Dieser Key darf öffentlich sein, der "secret"/"service_role" Key niemals.
4. In der App unter "Freunde" eine Gruppe erstellen und den Einladungslink verschicken.

Übertragen werden nur Name und Prozentwerte.

## Entwickeln

`node test.mjs` prüft Berechnung, Barcode-Logik und Beispieldaten. Lokal starten: `python3 -m http.server`.

Produktdaten: Open Food Facts (ODbL). Scanner: ZXing (Apache 2.0). Schrift: Archivo (OFL).
