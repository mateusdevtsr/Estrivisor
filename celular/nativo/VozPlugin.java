package com.estrivisor.celular;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Chamado pelo app quando entra/sai de uma chamada de voz.
// iniciar: liga o aviso "Na chamada" (serviço em primeiro plano do tipo microfone) — sem ele o Android
//          corta o microfone quando a tela apaga ou a pessoa troca de app — e põe o som no alto-falante
//          (se não tiver fone), porque chamadas no Android saem pelo fone de ouvido do aparelho por padrão.
// parar:   desliga tudo e volta o áudio ao normal.
@CapacitorPlugin(name = "VozCelular")
public class VozPlugin extends Plugin {

    @PluginMethod
    public void iniciar(PluginCall call) {
        Context ctx = getContext();
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            call.reject("sem-permissao-microfone");
            return;
        }
        try {
            Intent i = new Intent(ctx, VozServico.class);
            i.putExtra("texto", call.getString("texto", "Você está numa chamada de voz"));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i);
            else ctx.startService(i);
            ajustarSaida(ctx, true);
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void parar(PluginCall call) {
        Context ctx = getContext();
        try { ctx.stopService(new Intent(ctx, VozServico.class)); } catch (Exception e) { /* já estava parado */ }
        ajustarSaida(ctx, false);
        call.resolve();
    }

    // Tela cheia de uma transmissão: esconde as barras do Android, deita a tela (segue o sensor, dos dois lados)
    // e não deixa a tela apagar. Desligando, volta tudo ao normal.
    @PluginMethod
    public void telaCheia(PluginCall call) {
        final boolean ligar = Boolean.TRUE.equals(call.getBoolean("ligar", false));
        final Activity atividade = getActivity();
        if (atividade == null) { call.reject("sem-tela"); return; }
        atividade.runOnUiThread(() -> {
            try {
                Window janela = atividade.getWindow();
                WindowInsetsControllerCompat controle = WindowCompat.getInsetsController(janela, janela.getDecorView());
                if (ligar) {
                    controle.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    controle.hide(WindowInsetsCompat.Type.systemBars());
                    atividade.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                    janela.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    controle.show(WindowInsetsCompat.Type.systemBars());
                    atividade.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                    janela.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
                call.resolve();
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    @SuppressWarnings("deprecation")
    private void ajustarSaida(Context ctx, boolean naChamada) {
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (naChamada) {
                boolean temFone = am.isWiredHeadsetOn() || am.isBluetoothA2dpOn() || am.isBluetoothScoOn();
                am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                am.setSpeakerphoneOn(!temFone);
            } else {
                am.setSpeakerphoneOn(false);
                am.setMode(AudioManager.MODE_NORMAL);
            }
        } catch (Exception e) {
            // sem acesso ao áudio: fica como o sistema decidir
        }
    }
}
