# TPA Premium Android

Android package for the offline TPA Premium Calculator. The app loads the bundled `app/src/main/assets/index.html` through Android WebView, so the calculator works without a network connection.

## Updating the calculator

Replace the bundled HTML, manifest, and icon from the `tpa-calculator` repository. The release workflow builds and signs the APK with the configured GitHub Actions keystore, then publishes it as a GitHub Release. The in-app updater checks this repository and downloads the APK asset.

The app keeps its application ID (`com.myapp.app`) so signed updates install over existing copies. On first launch after switching from the previous Kotlin app, the new UI maps each machine's first detail, presets, history, and machine states into the new format. The complete original preferences are also retained in the new local state, and the original Android preferences are left untouched as a backup.
