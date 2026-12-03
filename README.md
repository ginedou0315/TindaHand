# TindaHand

TindaHand is a phone-first inventory, checkout, and utang app for Philippine sari-sari stores. In **Store details**, owners can set the shop name and an optional owner name. Both are saved with the store records and included in backups.

## Build the mobile apps

Install Node.js 22 or newer, then run:

```sh
npm ci
npm run check
npm run mobile:sync
```

The Android and iOS projects bundle the files in `dist/`. Run `npm run mobile:sync` after changing those files.

### Android

Use JDK 21, Android Studio, and Android SDK Platform 36. Open the project with `npm run android:open`. For a debug APK, run `./gradlew assembleDebug` from the `android` directory. The APK is written to `android/app/build/outputs/apk/debug/`.

For Google Play, use **Generate Signed Bundle / APK** in Android Studio to create a signed **Android App Bundle**. Keep the upload key outside this repository. Upload the AAB to an internal testing track and run the device checks below before promoting it.

### iOS

Use an iPhone running iOS 16 or newer and a Mac with a version of Xcode accepted by App Store Connect. Open the project with `npm run ios:open`, select your Apple developer team in **Signing & Capabilities**, and test on an iPhone. Archive the app in Xcode and upload the signed build to App Store Connect for TestFlight and review.

The provisional identifier is `com.tindahand.app`. Confirm or replace it in Capacitor and both native projects before creating either store listing. Treat those identifiers as permanent after release. Increment the Android version code and the iOS build number for each submission.

## One-time paid download

Set a purchase price in **App Store Connect → Pricing and Availability** and **Google Play Console → App pricing**. Select the Philippines and any other desired territories. The app has no subscription or in-app checkout. The store handles payment before download. Confirm the price, developer agreements, payout and tax setup, age/content ratings, privacy disclosures, and support and privacy URLs in your developer accounts before submission.

Google Play cannot convert an app listing from free to paid after it has been offered free. Set the intended paid model before releasing it to customers.

## Device checks before selling

- Save a shop and owner name, restart the app, and confirm both names and the inventory survive.
- Scan a barcode with the rear camera, read a label photo, and test manual entry with no signal.
- Record a cash sale with change, undo it, then record an utang sale and partial payment.
- Export a backup using the app’s share sheet, then restore it on a test device. Verify the names, stock and outstanding balances.
- Test with camera access denied, large text enabled, and airplane mode. Product-label OCR needs internet access to load its recognition engine and language data. Inventory, manual entry, checkout and earnings use bundled assets and local storage.

The app stores one shop’s records on its device and does not sync records to a server. Back up before uninstalling or changing devices. Sharing a backup sends its contents to the destination selected by the user. Label recognition runs on the device after loading dependencies from jsDelivr and Project Naptha. Update your published privacy disclosures if you change this behavior or add analytics or cloud storage.
