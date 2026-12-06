package no.studyos.twa;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;

import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsCallback;
import androidx.browser.trusted.TrustedWebActivityDisplayMode;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;

import com.google.androidbrowserhelper.trusted.TwaLauncher;

/**
 * Trusted Web Activity launcher for Study-OS and Study-OS Live Pad Studio.
 *
 * Explicitly prefers Google Chrome when installed so tablets with Brave as default browser
 * still verify https://studyos.no/.well-known/assetlinks.json cleanly and open edge-to-edge
 * with zero URL bar inside Xiaomi HyperOS Workstation Mode / Android multi-window.
 */
public class StudyOsTwaActivity extends Activity {
    private static final String CHROME_PACKAGE = "com.android.chrome";
    private TwaLauncher twaLauncher;
    private boolean launched;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        launchTwa(resolveLaunchUri(getIntent()));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        launchTwa(resolveLaunchUri(intent));
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        if (launched) {
            finish();
        }
    }

    @Override
    protected void onDestroy() {
        if (twaLauncher != null) {
            twaLauncher.destroy();
            twaLauncher = null;
        }
        super.onDestroy();
    }

    private Uri resolveLaunchUri(Intent intent) {
        if (intent != null && Intent.ACTION_VIEW.equals(intent.getAction())) {
            Uri data = intent.getData();
            if (data != null && "https".equalsIgnoreCase(data.getScheme())
                    && "studyos.no".equalsIgnoreCase(data.getHost())) {
                return data;
            }
        }
        return Uri.parse(getString(R.string.launch_url));
    }

    private String resolvePreferredBrowser() {
        PackageManager pm = getPackageManager();
        try {
            if (pm.getApplicationInfo(CHROME_PACKAGE, 0).enabled) {
                return CHROME_PACKAGE;
            }
        } catch (PackageManager.NameNotFoundException ignored) {
            // Fall back to default Custom Tabs provider
        }
        return null;
    }

    private void launchTwa(Uri uri) {
        if (twaLauncher != null) {
            twaLauncher.destroy();
        }
        twaLauncher = new TwaLauncher(this, resolvePreferredBrowser());

        CustomTabColorSchemeParams lightColors = new CustomTabColorSchemeParams.Builder()
                .setToolbarColor(Color.parseColor("#0F766E"))
                .setNavigationBarColor(Color.parseColor("#F1F5F4"))
                .build();
        CustomTabColorSchemeParams darkColors = new CustomTabColorSchemeParams.Builder()
                .setToolbarColor(Color.parseColor("#090D0C"))
                .setNavigationBarColor(Color.parseColor("#090D0C"))
                .build();

        TrustedWebActivityIntentBuilder builder = new TrustedWebActivityIntentBuilder(uri)
                .setDefaultColorSchemeParams(lightColors)
                .setColorSchemeParams(androidx.browser.customtabs.CustomTabsIntent.COLOR_SCHEME_DARK, darkColors)
                .setDisplayMode(new TrustedWebActivityDisplayMode.DefaultMode());

        launched = false;
        twaLauncher.launch(builder, new CustomTabsCallback(), null, () -> launched = true);
    }
}
