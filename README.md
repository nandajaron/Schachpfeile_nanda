# Schachpfeile – Android-App

Zeichnet Pfeile und Feldmarkierungen über jede App (z. B. Chess.com). Nur lokal sichtbar.

## APK bauen (Android Studio)
1. Ordner entpacken, in Android Studio: File > Open > Ordner "Schachpfeile"
2. Warten, bis "Gradle Sync" fertig ist (lädt beim ersten Mal ein paar hundert MB)
3. Build > Build App Bundle(s) / APK(s) > Build APK(s)
4. APK liegt in app/build/outputs/apk/debug/app-debug.apk -> aufs Handy kopieren und installieren

## Alternative ohne Android Studio: GitHub
Ordner in ein GitHub-Repo hochladen -> Reiter "Actions" -> "APK bauen" -> APK unter "Artifacts" herunterladen.
