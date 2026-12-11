package dev.dayform.live2d

import android.content.res.AssetManager
import android.graphics.BitmapFactory
import android.opengl.GLES20 as GL
import android.opengl.GLUtils
import com.live2d.sdk.cubism.framework.CubismFramework
import com.live2d.sdk.cubism.framework.CubismModelSettingJson
import com.live2d.sdk.cubism.framework.math.CubismMatrix44
import com.live2d.sdk.cubism.framework.model.CubismUserModel
import com.live2d.sdk.cubism.framework.motion.CubismExpressionMotion
import com.live2d.sdk.cubism.framework.motion.CubismMotion
import com.live2d.sdk.cubism.framework.rendering.android.CubismOffscreenManagerAndroid
import com.live2d.sdk.cubism.framework.rendering.android.CubismRendererAndroid

/** Owned by one EGL context and used only on its render thread. */
internal class LeoModel(private val assets: AssetManager) : CubismUserModel() {
  private val pose = CubismMatrix44.create()
  private val clips = mutableMapOf<String, CubismMotion>()
  private val expressions = mutableMapOf<String, CubismExpressionMotion>()
  private val textures = mutableListOf<Int>()
  private var state: String? = null
  private var strength = 1f
  private var leftEye = -1
  private var rightEye = -1
  private var mouthIndex = -1

  fun load(width: Int, height: Int) {
    val setting = CubismModelSettingJson(read("leo.model3.json"))
    loadModel(read(setting.modelFileName), true)
    check(model != null) { "Leo MOC did not load" }
    model.saveParameters()
    leftEye = parameter("ParamEyeLOpen")
    rightEye = parameter("ParamEyeROpen")
    mouthIndex = parameter("ParamMouthOpenY")
    for (i in 0 until setting.motionGroupCount) {
      val group = setting.getMotionGroupName(i)
      clips[group] = CubismMotion.create(read(setting.getMotionFileName(group, 0)), true).apply {
        setLoop(group !in ONE_SHOTS)
        setFadeInTime(setting.getMotionFadeInTimeValue(group, 0))
        setFadeOutTime(setting.getMotionFadeOutTimeValue(group, 0))
      }
    }
    for (i in 0 until setting.expressionCount) {
      expressions[setting.getExpressionName(i)] = CubismExpressionMotion.create(read(setting.getExpressionFileName(i)))
    }
    setupRenderer(CubismRendererAndroid.create(width, height))
    val renderer = getRenderer<CubismRendererAndroid>()
    renderer.isPremultipliedAlpha(true)
    for (i in 0 until setting.textureCount) {
      val name = setting.getTextureFileName(i)
      val bitmap = assets.open("$ASSET_DIR/$name").use { BitmapFactory.decodeStream(it) }
      checkNotNull(bitmap) { "Leo texture did not load" }
      val ids = IntArray(1)
      try {
        GL.glGenTextures(1, ids, 0)
        check(ids[0] != 0)
        textures.add(ids[0])
        GL.glBindTexture(GL.GL_TEXTURE_2D, ids[0])
        GL.glTexParameteri(GL.GL_TEXTURE_2D, GL.GL_TEXTURE_MIN_FILTER, GL.GL_LINEAR)
        GL.glTexParameteri(GL.GL_TEXTURE_2D, GL.GL_TEXTURE_MAG_FILTER, GL.GL_LINEAR)
        GL.glTexParameteri(GL.GL_TEXTURE_2D, GL.GL_TEXTURE_WRAP_S, GL.GL_CLAMP_TO_EDGE)
        GL.glTexParameteri(GL.GL_TEXTURE_2D, GL.GL_TEXTURE_WRAP_T, GL.GL_CLAMP_TO_EDGE)
        GLUtils.texImage2D(GL.GL_TEXTURE_2D, 0, bitmap, 0)
        // R5's shader switches to mipmapped sampling when binding the atlas. Without
        // the mip levels GLES samples an incomplete texture as opaque black.
        GL.glGenerateMipmap(GL.GL_TEXTURE_2D)
        check(GL.glGetError() == GL.GL_NO_ERROR) { "Leo texture upload failed" }
        renderer.bindTexture(i, ids[0])
      } finally {
        bitmap.recycle()
      }
    }
    resize(width, height)
  }

  fun resize(width: Int, height: Int) {
    setRenderTargetSize(width, height)
    val scale = minOf(width / model.canvasWidth, height / model.canvasHeight) * 1.92f
    pose.loadIdentity()
    pose.scale(scale / width, scale / height)
  }

  fun render(delta: Float, motion: String, blink: Float, mouth: Float, reduceMotion: Boolean) {
    val next = if (motion in clips) motion else "idle"
    if (next != state) {
      state = next
      clips[next]?.let { motionManager.startMotion(it) }
      val expression = expressions[next] ?: expressions[when (next) {
        "greeting" -> "happy"
        "dragged" -> "surprised"
        else -> ""
      }]
      // Neutral states have no expression. Never leave the previous emotion applied.
      if (expression == null) expressionManager.stopAllMotions()
      else expressionManager.startMotion(expression)
    }
    model.loadParameters() // Always the neutral baseline; never accumulate multiply/add expressions.
    motionManager.updateMotion(model, delta)
    expressionManager.updateMotion(model, delta)
    if (mouth >= 0f) model.setParameterValue(mouthIndex, mouth)
    model.multiplyParameterValue(leftEye, blink)
    model.multiplyParameterValue(rightEye, blink)
    val target = if (reduceMotion) 0.25f else 1f
    strength += (target - strength) * (delta * 12f).coerceIn(0f, 1f)
    if (strength < 0.999f) {
      for (id in MOVEMENT) {
        val i = parameter(id)
        model.setParameterValue(i, model.getParameterValue(i) * strength)
      }
    }
    model.update()
    val renderer = getRenderer<CubismRendererAndroid>()
    renderer.setMvpMatrix(pose)
    val targets = CubismOffscreenManagerAndroid.getInstance()
    targets.beginFrameProcess()
    try {
      renderer.drawModel()
    } finally {
      targets.endFrameProcess()
      targets.releaseStaleRenderTextures()
    }
  }

  fun close() {
    if (textures.isNotEmpty()) GL.glDeleteTextures(textures.size, textures.toIntArray(), 0)
    if (model != null) delete()
  }

  private fun read(path: String) = assets.open("$ASSET_DIR/$path").use { it.readBytes() }

  private fun parameter(id: String): Int {
    val index = model.getParameterIndex(CubismFramework.getIdManager().getId(id))
    check(index in 0 until model.parameterCount) { "Missing Leo parameter: $id" }
    return index
  }

  companion object {
    private const val ASSET_DIR = "dayform-leo"
    private val ONE_SHOTS = setOf("greeting", "happy", "angry")
    private val MOVEMENT = arrayOf("ParamAngleZ", "ParamArmSwing", "ParamLegSwing", "ParamTail", "ParamHairFront", "ParamHairSide", "ParamHoodEar", "ParamAccessory")
  }
}
