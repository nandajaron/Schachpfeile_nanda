package at.nanda.schachpfeile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Hält zwei Fenster „über anderen Apps“:
 *  1. BoardView – durchsichtige Ebene über dem ganzen Bildschirm (die Pfeile)
 *  2. Bedienleiste – kleine, verschiebbare Knopfleiste
 */
public class OverlayService extends Service {

    private static final String CHANNEL = "schachpfeile";
    private static final String ACTION_STOP = "at.nanda.schachpfeile.STOP";

    private WindowManager wm;
    private BoardView board;
    private WindowManager.LayoutParams boardParams;
    private LinearLayout panel;
    private WindowManager.LayoutParams panelParams;
    private TextView btnDraw, btnColor, btnCalib;

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        startInForeground();

        wm = (WindowManager) getSystemService(WINDOW_SERVICE);

        // ---- Fenster 1: Zeichenebene ----
        board = new BoardView(this);
        boardParams = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                flagsFor(BoardView.MODE_VIEW),
                PixelFormat.TRANSLUCENT);
        boardParams.gravity = Gravity.TOP | Gravity.START;
        // Ab Android 12 werden Berührungen nur durch Overlays mit Deckkraft <= 0.8 durchgelassen
        boardParams.alpha = 0.8f;
        wm.addView(board, boardParams);

        // ---- Fenster 2: Bedienleiste ----
        buildPanel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) stopSelf();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        if (board != null) wm.removeView(board);
        if (panel != null) wm.removeView(panel);
        super.onDestroy();
    }

    // ------------------------------------------------------------------

    private int flagsFor(int mode) {
        int f = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        // Im Anzeigemodus gehen alle Berührungen durch zur App darunter
        if (mode == BoardView.MODE_VIEW) f |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
        return f;
    }

    private void setMode(int mode) {
        board.setMode(mode);
        boardParams.flags = flagsFor(mode);
        wm.updateViewLayout(board, boardParams);
        styleButton(btnDraw, mode == BoardView.MODE_DRAW ? 0xFF81B64C : 0xE6262421);
        styleButton(btnCalib, mode == BoardView.MODE_CALIBRATE ? 0xFF81B64C : 0xE6262421);
    }

    private void buildPanel() {
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.HORIZONTAL);
        panel.setGravity(Gravity.CENTER_VERTICAL);

        TextView handle = makeButton("⠿");
        handle.setTextSize(22);
        btnDraw = makeButton("✏");
        btnColor = makeButton("●");
        TextView btnClear = makeButton("🗑");
        btnCalib = makeButton("⚙");
        TextView btnClose = makeButton("✕");

        btnDraw.setOnClickListener(v ->
                setMode(board.getMode() == BoardView.MODE_DRAW ? BoardView.MODE_VIEW : BoardView.MODE_DRAW));
        btnColor.setOnClickListener(v -> {
            board.nextColor();
            btnColor.setTextColor(board.currentColor());
        });
        btnClear.setOnClickListener(v -> board.clear());
        btnCalib.setOnClickListener(v ->
                setMode(board.getMode() == BoardView.MODE_CALIBRATE ? BoardView.MODE_VIEW : BoardView.MODE_CALIBRATE));
        btnClose.setOnClickListener(v -> stopSelf());

        for (TextView t : new TextView[]{handle, btnDraw, btnColor, btnClear, btnCalib, btnClose}) panel.addView(t);
        btnColor.setTextColor(board.currentColor());
        btnColor.setTextSize(26);

        DisplayMetrics dm = getResources().getDisplayMetrics();
        panelParams = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT);
        panelParams.gravity = Gravity.TOP | Gravity.START;
        panelParams.x = Math.max(0, (dm.widthPixels - dp(6 * 50)) / 2);
        panelParams.y = dm.heightPixels - dp(130);
        wm.addView(panel, panelParams);

        // Leiste am Griff ⠿ verschieben
        handle.setOnTouchListener(new View.OnTouchListener() {
            float sx, sy; int px, py;
            @Override
            public boolean onTouch(View v, MotionEvent e) {
                switch (e.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        sx = e.getRawX(); sy = e.getRawY(); px = panelParams.x; py = panelParams.y;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        panelParams.x = px + (int) (e.getRawX() - sx);
                        panelParams.y = py + (int) (e.getRawY() - sy);
                        wm.updateViewLayout(panel, panelParams);
                        return true;
                }
                return false;
            }
        });
    }

    private TextView makeButton(String text) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextColor(Color.WHITE);
        t.setTextSize(20);
        t.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(46), dp(46));
        lp.leftMargin = dp(4);
        t.setLayoutParams(lp);
        styleButton(t, 0xE6262421);
        return t;
    }

    private void styleButton(TextView t, int color) {
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(color);
        bg.setStroke(dp(2), 0x55FFFFFF);
        t.setBackground(bg);
    }

    private void startInForeground() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(
                CHANNEL, "Schachpfeile", NotificationManager.IMPORTANCE_LOW));

        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1,
                new Intent(this, OverlayService.class).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE);

        Notification n = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle("Schachpfeile aktiv")
                .setContentText("Tippen zum Öffnen")
                .setContentIntent(open)
                .addAction(new Notification.Action.Builder(null, "Beenden", stop).build())
                .setOngoing(true)
                .build();

        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(1, n);
        }
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
