-keep class org.webrtc.** { *; }
-keep class com.xcloudsuite.app.bridge.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
