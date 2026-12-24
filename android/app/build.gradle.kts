plugins { id("com.android.application") }

android {
    namespace = "me.pallabdas.mohar"
    compileSdk = 36
    defaultConfig {
        applicationId = "me.pallabdas.mohar"
        minSdk = 28 // the first version with the system's own fingerprint window
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        // Another server for tests: ./gradlew assembleDebug -Pmohar.host=http://localhost:8787 (then: adb reverse tcp:8787 tcp:8787)
        buildConfigField("String", "HOST", "\"${providers.gradleProperty("mohar.host").getOrElse("https://mohar.pallabdas.me")}\"")
    }
    buildFeatures { buildConfig = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
}

dependencies {
    // The fingerprint library brings versions of these two from 2021. With them the back button always closes the app on Android 16.
    implementation("androidx.activity:activity:1.10.1")
    implementation("androidx.fragment:fragment:1.9.2")
    implementation("androidx.biometric:biometric:1.4.0")
    implementation("androidx.core:core:1.20.0")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20261213")
}
