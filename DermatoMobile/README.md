This is a new [**React Native**](https://reactnative.dev) project, bootstrapped using [`@react-native-community/cli`](https://github.com/react-native-community/cli).

# Releasing an Android update (Google Play)

From 1.4.0 the app is distributed on Google Play as `cloud.dermato.app`, and Play installs updates itself. Builds up to 1.3.x were sideloaded from GitHub releases as `com.dermatomobile`; that channel is retired.

1. Bump `"version"` in `package.json` (`MAJOR.MINOR.PATCH`, e.g. `1.4.0` → `1.4.1`). `android/app/build.gradle` derives `versionName` and `versionCode` from it, so don't edit those by hand. Play rejects a `versionCode` it has already seen.
2. Build the app bundle with `./gradlew bundleRelease`. It's signed with the **upload key** from `android/keystore.properties`; Google re-signs it with the app signing key it holds. Output: `android/app/build/outputs/bundle/release/app-release.aab`. On Windows, build from a short path such as `C:\a` with `CXX_BUILD_STAGING_DIR` set; see the comment in `android/app/build.gradle`.
3. Upload the `.aab` in Play Console (Testing or Production → Create new release) and roll it out.

Keep `android/keystore.properties` and the keystore it points to backed up somewhere safe. If the upload key is lost, Play Console support can reset it, but that takes days.

**Forced updates.** The app never offers optional updates: Play policy forbids apps from updating themselves outside Play. To force an update, for example after an API change old builds can't handle, set `ANDROID_MIN_SUPPORTED_VERSION=1.4.1` in the backend's `.env` and restart it. Older apps then show an "Update required" screen that opens the Play listing.

# Getting Started

> **Note**: Make sure you have completed the [Set Up Your Environment](https://reactnative.dev/docs/set-up-your-environment) guide before proceeding.

## Step 1: Start Metro

First, you will need to run **Metro**, the JavaScript build tool for React Native.

To start the Metro dev server, run the following command from the root of your React Native project:

```sh
# Using npm
npm start

# OR using Yarn
yarn start
```

## Step 2: Build and run your app

With Metro running, open a new terminal window/pane from the root of your React Native project, and use one of the following commands to build and run your Android or iOS app:

### Android

```sh
# Using npm
npm run android

# OR using Yarn
yarn android
```

### iOS

For iOS, remember to install CocoaPods dependencies (this only needs to be run on first clone or after updating native deps).

The first time you create a new project, run the Ruby bundler to install CocoaPods itself:

```sh
bundle install
```

Then, and every time you update your native dependencies, run:

```sh
bundle exec pod install
```

For more information, please visit [CocoaPods Getting Started guide](https://guides.cocoapods.org/using/getting-started.html).

```sh
# Using npm
npm run ios

# OR using Yarn
yarn ios
```

If everything is set up correctly, you should see your new app running in the Android Emulator, iOS Simulator, or your connected device.

This is one way to run your app — you can also build it directly from Android Studio or Xcode.

## Step 3: Modify your app

Now that you have successfully run the app, let's make changes!

Open `App.tsx` in your text editor of choice and make some changes. When you save, your app will automatically update and reflect these changes — this is powered by [Fast Refresh](https://reactnative.dev/docs/fast-refresh).

When you want to forcefully reload, for example to reset the state of your app, you can perform a full reload:

- **Android**: Press the <kbd>R</kbd> key twice or select **"Reload"** from the **Dev Menu**, accessed via <kbd>Ctrl</kbd> + <kbd>M</kbd> (Windows/Linux) or <kbd>Cmd ⌘</kbd> + <kbd>M</kbd> (macOS).
- **iOS**: Press <kbd>R</kbd> in iOS Simulator.

## Congratulations! :tada:

You've successfully run and modified your React Native App. :partying_face:

### Now what?

- If you want to add this new React Native code to an existing application, check out the [Integration guide](https://reactnative.dev/docs/integration-with-existing-apps).
- If you're curious to learn more about React Native, check out the [docs](https://reactnative.dev/docs/getting-started).

# Troubleshooting

If you're having issues getting the above steps to work, see the [Troubleshooting](https://reactnative.dev/docs/troubleshooting) page.

# Learn More

To learn more about React Native, take a look at the following resources:

- [React Native Website](https://reactnative.dev) - learn more about React Native.
- [Getting Started](https://reactnative.dev/docs/environment-setup) - an **overview** of React Native and how setup your environment.
- [Learn the Basics](https://reactnative.dev/docs/getting-started) - a **guided tour** of the React Native **basics**.
- [Blog](https://reactnative.dev/blog) - read the latest official React Native **Blog** posts.
- [`@facebook/react-native`](https://github.com/facebook/react-native) - the Open Source; GitHub **repository** for React Native.
