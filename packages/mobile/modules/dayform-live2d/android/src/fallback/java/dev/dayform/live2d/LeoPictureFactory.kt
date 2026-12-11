package dev.dayform.live2d

import android.content.Context

/** Built when DAYFORM_LIVE2D_SDK_PATH was not set: JS falls back to the WebP renderer (AssistantFigure.tsx). */
internal fun live2dAvailable() = false

internal fun createLeoPicture(context: Context, onReady: (Boolean) -> Unit): LeoPicture? = null
