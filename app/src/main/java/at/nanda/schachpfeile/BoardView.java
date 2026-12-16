package at.nanda.schachpfeile;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.view.MotionEvent;
import android.view.View;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Durchsichtige Zeichenebene. Das Brett ist ein Quadrat (bx, by, bs) in Bildschirm-Pixeln,
 * das man im Kalibriermodus auf das echte Brett legt. Pfeile rasten in Feldmitten ein.
 */
public class BoardView extends View {

    public static final int MODE_VIEW = 0, MODE_DRAW = 1, MODE_CALIBRATE = 2;

    // Farben wie auf chess.com: Orange, Grün, Rot, Blau
    private static final int[] COLORS = {0xFFFFAA00, 0xFF9FCF3F, 0xFFF42A32, 0xFF48C1F9};

    private int mode = MODE_VIEW;
    private int colorIdx = 0;

    private float bx, by, bs;           // Brett: links, oben, Seitenlänge
    private final SharedPreferences prefs;

    /** Eine Markierung: Pfeil (f1,r1 -> f2,r2) oder Feld (f1,r1). r = Reihe von oben, f = Spalte von links. */
    private static class Mark {
        boolean arrow; int f1, r1, f2, r2, color;
    }
    private final Map<String, Mark> marks = new LinkedHashMap<>();

    // Ziehen
    private int[] startSq = null, curSq = null;
    private float lastX, lastY;
    private boolean resizing;

    private final Paint shaft = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();

    public BoardView(Context c) {
        super(c);
        prefs = c.getSharedPreferences("brett", Context.MODE_PRIVATE);
        bx = prefs.getFloat("bx", 0);
        by = prefs.getFloat("by", -1);
        bs = prefs.getFloat("bs", -1);

        shaft.setStyle(Paint.Style.STROKE);
        shaft.setStrokeJoin(Paint.Join.MITER);
        shaft.setStrokeCap(Paint.Cap.BUTT);
        fill.setStyle(Paint.Style.FILL);
        line.setStyle(Paint.Style.STROKE);
        text.setColor(0xFFFFFFFF);
        text.setTextSize(dp(15));
        text.setShadowLayer(dp(3), 0, 0, 0xFF000000);
    }

    // ---------------- Öffentliche Steuerung ----------------

    public int getMode() { return mode; }

    public void setMode(int m) {
        mode = m;
        startSq = curSq = null;
        invalidate();
    }

    public void nextColor() { colorIdx = (colorIdx + 1) % COLORS.length; }

    public int currentColor() { return COLORS[colorIdx]; }

    public void clear() { marks.clear(); invalidate(); }

    // ---------------- Größe / Standardposition ----------------

    @Override
    protected void onSizeChanged(int w, int h, int ow, int oh) {
        if (bs <= 0) {              // Noch nie kalibriert: Brett über volle Breite, mittig
            bs = w;
            bx = 0;
            by = (h - w) / 2f;
        }
    }

    private void save() {
        prefs.edit().putFloat("bx", bx).putFloat("by", by).putFloat("bs", bs).apply();
    }

    // ---------------- Zeichnen ----------------

    @Override
    protected void onDraw(Canvas c) {
        float q = bs / 8f;   // Feldgröße

        if (mode == MODE_CALIBRATE) {
            fill.setColor(0x3300FF00);
            c.drawRect(bx, by, bx + bs, by + bs, fill);
            line.setColor(0xFF00E000);
            line.setStrokeWidth(dp(1));
            for (int i = 1; i < 8; i++) {
                c.drawLine(bx + i * q, by, bx + i * q, by + bs, line);
                c.drawLine(bx, by + i * q, bx + bs, by + i * q, line);
            }
            line.setStrokeWidth(dp(3));
            c.drawRect(bx, by, bx + bs, by + bs, line);
            fill.setColor(0xFF00E000);
            c.drawCircle(bx + bs, by + bs, dp(16), fill);
            c.drawText("Rahmen ziehen = verschieben", bx + dp(8), by - dp(28), text);
            c.drawText("Grüner Punkt unten rechts = Größe", bx + dp(8), by - dp(8), text);
            return;
        }

        if (mode == MODE_DRAW) {     // Dezenter Rahmen zeigt: Zeichenmodus aktiv
            line.setColor(0x99FFFFFF);
            line.setStrokeWidth(dp(2));
            c.drawRect(bx, by, bx + bs, by + bs, line);
        }

        // Felder zuerst, Pfeile darüber
        for (Mark m : marks.values()) {
            if (m.arrow) continue;
            fill.setColor(m.color);
            fill.setAlpha(150);
            c.drawRect(bx + m.f1 * q, by + m.r1 * q, bx + (m.f1 + 1) * q, by + (m.r1 + 1) * q, fill);
        }
        for (Mark m : marks.values()) {
            if (m.arrow) drawArrow(c, m.f1, m.r1, m.f2, m.r2, m.color);
        }
        if (startSq != null && curSq != null && (startSq[0] != curSq[0] || startSq[1] != curSq[1])) {
            drawArrow(c, startSq[0], startSq[1], curSq[0], curSq[1], COLORS[colorIdx]);
        }
    }

    private void drawArrow(Canvas c, int f1, int r1, int f2, int r2, int color) {
        float q = bs / 8f;
        float shaftW = q * 0.21f, headLen = q * 0.37f, headW = q * 0.52f;

        float ax = bx + (f1 + 0.5f) * q, ay = by + (r1 + 0.5f) * q;   // Startfeld-Mitte
        float tx = bx + (f2 + 0.5f) * q, ty = by + (r2 + 0.5f) * q;   // Zielfeld-Mitte
        int df = f2 - f1, dr = r2 - r1;
        boolean knight = (Math.abs(df) == 1 && Math.abs(dr) == 2) || (Math.abs(df) == 2 && Math.abs(dr) == 1);

        // Letzter Knick vor der Spitze (Springer: L-Form, lange Seite zuerst)
        float px = ax, py = ay;
        if (knight) {
            if (Math.abs(dr) == 2) { px = ax; py = ty; } else { px = tx; py = ay; }
        }

        float len = (float) Math.hypot(tx - px, ty - py);
        float ux = (tx - px) / len, uy = (ty - py) / len;     // Richtung zur Spitze
        float nx = -uy, ny = ux;                               // Senkrechte
        float baseX = tx - ux * headLen, baseY = ty - uy * headLen;

        // Schaft
        path.reset();
        path.moveTo(ax, ay);
        if (knight) path.lineTo(px, py);
        path.lineTo(baseX, baseY);
        shaft.setColor(color);
        shaft.setStrokeWidth(shaftW);
        c.drawPath(path, shaft);

        // Spitze
        path.reset();
        path.moveTo(tx, ty);
        path.lineTo(baseX + nx * headW / 2, baseY + ny * headW / 2);
        path.lineTo(baseX - nx * headW / 2, baseY - ny * headW / 2);
        path.close();
        fill.setColor(color);
        c.drawPath(path, fill);
    }

    // ---------------- Berührung ----------------

    /** Welches Feld liegt unter dem Finger? null = außerhalb des Bretts. */
    private int[] square(float x, float y, boolean clamp) {
        float q = bs / 8f;
        int f = (int) Math.floor((x - bx) / q);
        int r = (int) Math.floor((y - by) / q);
        if (!clamp && (f < 0 || f > 7 || r < 0 || r > 7)) return null;
        return new int[]{Math.max(0, Math.min(7, f)), Math.max(0, Math.min(7, r))};
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        float x = e.getX(), y = e.getY();

        if (mode == MODE_CALIBRATE) {
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    resizing = Math.hypot(x - (bx + bs), y - (by + bs)) < dp(40);
                    lastX = x; lastY = y;
                    return true;
                case MotionEvent.ACTION_MOVE:
                    float dx = x - lastX, dy = y - lastY;
                    if (resizing) bs = Math.max(dp(120), bs + (dx + dy) / 2f);
                    else { bx += dx; by += dy; }
                    lastX = x; lastY = y;
                    invalidate();
                    return true;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    save();
                    return true;
            }
            return true;
        }

        if (mode != MODE_DRAW) return false;

        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                startSq = square(x, y, false);
                curSq = startSq;
                return true;
            case MotionEvent.ACTION_MOVE:
                if (startSq != null) { curSq = square(x, y, true); invalidate(); }
                return true;
            case MotionEvent.ACTION_UP:
                if (startSq != null) {
                    int[] end = square(x, y, true);
                    Mark m = new Mark();
                    m.color = COLORS[colorIdx];
                    m.f1 = startSq[0]; m.r1 = startSq[1];
                    String key;
                    if (end[0] == startSq[0] && end[1] == startSq[1]) {
                        m.arrow = false;
                        key = "s" + m.f1 + m.r1;
                    } else {
                        m.arrow = true; m.f2 = end[0]; m.r2 = end[1];
                        key = "a" + m.f1 + m.r1 + m.f2 + m.r2;
                    }
                    // Gleiches nochmal = entfernen, andere Farbe = umfärben
                    Mark old = marks.get(key);
                    if (old != null && old.color == m.color) marks.remove(key);
                    else marks.put(key, m);
                }
                startSq = curSq = null;
                invalidate();
                return true;
            case MotionEvent.ACTION_CANCEL:
                startSq = curSq = null;
                invalidate();
                return true;
        }
        return true;
    }

    private float dp(float v) {
        return v * getResources().getDisplayMetrics().density;
    }
}
