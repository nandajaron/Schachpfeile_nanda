package at.nanda.schachpfeile;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/** Startbildschirm: Berechtigung erteilen und Zeichenebene starten/stoppen. */
public class MainActivity extends Activity {

    private TextView status;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        int pad = dp(24);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(pad, pad * 2, pad, pad);
        root.setBackgroundColor(Color.parseColor("#312E2B"));

        TextView title = new TextView(this);
        title.setText("Schachpfeile");
        title.setTextSize(30);
        title.setTextColor(Color.WHITE);
        root.addView(title);

        TextView info = new TextView(this);
        info.setText("Zeichnet Pfeile und Feldmarkierungen über jede App (z. B. Chess.com) – "
                + "nur auf deinem Bildschirm sichtbar.\n\n"
                + "1. Berechtigung „Über anderen Apps anzeigen“ erteilen\n"
                + "2. Starten\n"
                + "3. In Chess.com einmal ⚙ drücken und den grünen Rahmen genau auf das Brett ziehen\n"
                + "4. ✏ an = zeichnen, ✏ aus = normal spielen");
        info.setTextSize(16);
        info.setTextColor(Color.parseColor("#DDDDDD"));
        info.setPadding(0, pad, 0, pad);
        root.addView(info);

        status = new TextView(this);
        status.setTextSize(16);
        status.setPadding(0, 0, 0, pad);
        root.addView(status);

        Button perm = button("Berechtigung erteilen");
        perm.setOnClickListener(v -> startActivity(new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getPackageName()))));
        root.addView(perm);

        Button start = button("Starten");
        start.setOnClickListener(v -> {
            if (!Settings.canDrawOverlays(this)) {
                Toast.makeText(this, "Zuerst die Berechtigung erteilen", Toast.LENGTH_LONG).show();
                return;
            }
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
            }
            startForegroundService(new Intent(this, OverlayService.class));
            Toast.makeText(this, "Läuft – jetzt Chess.com öffnen", Toast.LENGTH_SHORT).show();
        });
        root.addView(start);

        Button stop = button("Beenden");
        stop.setOnClickListener(v -> stopService(new Intent(this, OverlayService.class)));
        root.addView(stop);

        setContentView(root);
    }

    @Override
    protected void onResume() {
        super.onResume();
        boolean ok = Settings.canDrawOverlays(this);
        status.setText(ok ? "✔ Berechtigung erteilt" : "✘ Berechtigung fehlt noch");
        status.setTextColor(ok ? Color.parseColor("#81B64C") : Color.parseColor("#F42A32"));
    }

    private Button button(String text) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextSize(17);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(8);
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        b.setLayoutParams(lp);
        return b;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
