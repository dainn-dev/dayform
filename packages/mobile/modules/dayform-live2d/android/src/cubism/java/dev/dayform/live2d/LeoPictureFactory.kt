package dev.dayform.live2d

import android.content.Context

internal fun live2dAvailable() = true

internal fun createLeoPicture(context: Context, onReady: (Boolean) -> Unit): LeoPicture =
  LeoGLPicture(context, onReady)
