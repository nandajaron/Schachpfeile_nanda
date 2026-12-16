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
        info.setText("EMPFOHLEN – Chess.com mit Pfeilen:\n"
                + "Öffnet Chess.com in der App. Die Stellung wird direkt gelesen:\n"
                + "• Pfeile verschwinden automatisch nach jedem Zug (AUTO)\n"
                + "• Pfeile rasten auf erlaubte Felder der Figur ein (ZIEL)\n"
                + "• Figur antippen = Pfeile zu allen möglichen Zügen\n"
                + "• Leeres Feld antippen = Feld markieren\n"
                + "• GEGNER = alle erlaubten Züge des Gegners (rot)\n"
                + "• ICH = alle deine erlaubten Züge (blau)\n\n"
                + "Overlay über anderen Apps (nur manuell):\n"
                + "Berechtigung erteilen → Starten → mit ⚙ Rahmen aufs Brett legen.");
        info.setTextSize(16);
        info.setTextColor(Color.parseColor("#DDDDDD"));
        info.setPadding(0, pad, 0, pad);
        root.addView(info);

        status = new TextView(this);
        status.setTextSize(16);
        status.setPadding(0, 0, 0, pad);
        root.addView(status);

        Button chess = button("♟ Chess.com mit Pfeilen öffnen");
        chess.setOnClickListener(v -> startActivity(new Intent(this, ChessActivity.class)));
        root.addView(chess);

        Button perm = button("Overlay: Berechtigung erteilen");
        perm.setOnClickListener(v -> startActivity(new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getPackageName()))));
        root.addView(perm);

        Button start = button("Overlay starten");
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

        Button stop = button("Overlay beenden");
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
