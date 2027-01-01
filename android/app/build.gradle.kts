plugins { id("com.android.application") }

android {
    namespace = "com.roadtripbutler.app"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.roadtripbutler.app" // can never change once the app is in a store; also in .well-known/assetlinks.json
        minSdk = 26
        targetSdk = 36
        versionCode = 1 // one more for each file given to a store
        versionName = "1.0"
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }
}

// Opens the site full screen in Chrome, or another browser that can, as a Trusted Web Activity. All the app does is in here; there is no code of our own.
dependencies { implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0") }
