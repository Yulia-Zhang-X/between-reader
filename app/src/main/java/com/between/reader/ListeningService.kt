package com.between.reader

import android.app.*
import android.content.Intent
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import java.lang.ref.WeakReference

/** The reader owns the sentence queue, including loop and chapter transitions. */
class ListeningService : Service() {
    companion object {
        var reader = WeakReference<MainActivity>(null)
        private const val CHANNEL = "reading"
    }
    private lateinit var session: MediaSession
    private val timer = Handler(Looper.getMainLooper())
    private val expire = Runnable { stopSelf() }
    private fun control(action: String) {
        reader.get()?.controlAudio(action) ?: stopSelf()
    }
    override fun onCreate() {
        super.onCreate()
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "英文听读", NotificationManager.IMPORTANCE_LOW))
        session = MediaSession(this, "Between")
        session.setCallback(object : MediaSession.Callback() {
            override fun onPause() = control("pause")
            override fun onPlay() = control("play")
            override fun onSkipToPrevious() = control("prev")
            override fun onSkipToNext() = control("next")
            override fun onStop() = control("stop")
        })
        session.setMetadata(MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, "英文听读")
            .putString(MediaMetadata.METADATA_KEY_ARTIST, "Between").build())
        session.isActive = true
    }
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action
        if (action != "playing" && action != "paused") {
            control(action ?: "stop")
            return START_NOT_STICKY
        }
        val playing = action == "playing"
        val title = intent?.getStringExtra("title")?.takeIf { it.isNotBlank() }
        timer.removeCallbacks(expire)
        if (!playing) timer.postDelayed(expire, 300000)
        session.setMetadata(MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title ?: "英文听读")
            .putString(MediaMetadata.METADATA_KEY_ARTIST, "Between").build())
        session.setPlaybackState(PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_PLAY or
                PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_SKIP_TO_PREVIOUS or
                PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_STOP)
            .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
                PlaybackState.PLAYBACK_POSITION_UNKNOWN, if (playing) 1f else 0f).build())
        fun button(req: Int, command: String, icon: Int, titleText: String): Notification.Action {
            val pi = PendingIntent.getService(this, req, Intent(this, ListeningService::class.java)
                .setAction(command), PendingIntent.FLAG_IMMUTABLE)
            return Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this,icon),titleText,pi).build()
        }
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE)
        startForeground(101, Notification.Builder(this, CHANNEL)
            .setContentTitle(title ?: "Between · 英文听读").setContentText(if (playing) "朗读中" else "已暂停")
            .setSmallIcon(android.R.drawable.ic_media_play).setContentIntent(open)
            .setOnlyAlertOnce(true).setOngoing(playing)
            .addAction(button(1, "prev", android.R.drawable.ic_media_previous,"上一句"))
            .addAction(if (playing) button(2, "pause",android.R.drawable.ic_media_pause,"暂停")
                else button(2, "play",android.R.drawable.ic_media_play,"继续"))
            .addAction(button(3, "next",android.R.drawable.ic_media_next,"下一句"))
            .addAction(button(4, "stop", android.R.drawable.ic_menu_close_clear_cancel,"停止"))
            .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken)
                .setShowActionsInCompactView(0,1,2)).build())
        return START_NOT_STICKY
    }
    override fun onBind(intent: Intent?) = null
    override fun onDestroy() {
        timer.removeCallbacks(expire)
        session.release()
        super.onDestroy()
    }
}
