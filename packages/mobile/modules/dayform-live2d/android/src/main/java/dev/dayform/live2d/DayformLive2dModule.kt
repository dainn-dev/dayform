package dev.dayform.live2d

import android.content.Context
import android.view.View
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

class DayformLive2dModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DayformLive2d")
    Function("isAvailable") { live2dAvailable() }
    View(LeoView::class) {
      Events("onRenderStatus")
      Prop("motion") { view: LeoView, value: String -> view.picture?.motion = value }
      Prop("blink") { view: LeoView, value: Double -> view.picture?.blink = value.toFloat().coerceIn(0f, 1f) }
      Prop("mouth") { view: LeoView, value: Double -> view.picture?.mouth = value.toFloat().coerceIn(-1f, 1f) }
      Prop("reduceMotion") { view: LeoView, value: Boolean -> view.picture?.reduceMotion = value }
      Prop("active") { view: LeoView, value: Boolean -> view.picture?.active = value }
    }
  }
}

internal interface LeoPicture {
  val view: View
  var motion: String
  var blink: Float
  var mouth: Float
  var reduceMotion: Boolean
  var active: Boolean
}

class LeoView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onRenderStatus by EventDispatcher<Map<String, Boolean>>()
  internal val picture = createLeoPicture(context) { ready -> onRenderStatus(mapOf("ready" to ready)) }

  init {
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    picture?.let { addView(it.view, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)) }
  }
}
