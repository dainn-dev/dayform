package dev.dayform.live2d

import android.content.Context
import android.content.res.AssetManager
import android.graphics.SurfaceTexture
import android.opengl.EGL14 as EGL
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLSurface
import android.opengl.GLES20 as GL
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Log
import android.view.TextureView
import android.view.View
import com.live2d.sdk.cubism.framework.CubismFramework
import com.live2d.sdk.cubism.framework.rendering.android.CubismOffscreenManagerAndroid
import com.live2d.sdk.cubism.framework.rendering.android.CubismShaderAndroid

/** TextureView composes in the RN view tree (including rotation, drag and overlays), unlike SurfaceView. */
internal class LeoGLPicture(context: Context, private val report: (Boolean) -> Unit) :
  TextureView(context), LeoPicture, TextureView.SurfaceTextureListener {
  override val view: View get() = this
  @Volatile override var motion = "idle"
  @Volatile override var blink = 1f
  @Volatile override var mouth = -1f
  @Volatile override var reduceMotion = false
  @Volatile override var active = false
    set(value) {
      field = value
      RenderThread.handler.post { RenderThread.wake(this) }
    }

  private val appAssets = context.applicationContext.assets
  // Main thread only. Gates events from a destroyed or replaced surface.
  private var attachedTexture: SurfaceTexture? = null

  init {
    isOpaque = false
    surfaceTextureListener = this
  }

  override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) {
    attachedTexture = texture
    RenderThread.handler.post { RenderThread.attach(this, texture, appAssets, width, height) }
  }

  override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) {
    RenderThread.handler.post { RenderThread.resize(texture, width, height) }
  }

  override fun onSurfaceTextureUpdated(texture: SurfaceTexture) = Unit

  override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
    attachedTexture = null
    report(false)
    // EGL releases the window first; TextureView doesn't own the release after false.
    RenderThread.handler.post { RenderThread.detach(texture) }
    return false
  }

  private fun status(texture: SurfaceTexture, ready: Boolean) {
    post { if (attachedTexture === texture) report(ready) }
  }

  /** Cubism's shaders and framebuffer pool are process-wide. Keep one EGL context at a time. */
  private object RenderThread {
    val handler = Handler(HandlerThread("DayformLeo").apply { start() }.looper)
    private var current: Session? = null
    private val tick = Runnable { draw() }

    fun attach(owner: LeoGLPicture, texture: SurfaceTexture, assets: AssetManager, width: Int, height: Int) {
      stop()
      val session = Session(owner, texture, assets, width, height)
      current = session
      draw()
    }

    fun detach(texture: SurfaceTexture) {
      if (current?.texture === texture) stop()
      texture.release()
    }

    fun resize(texture: SurfaceTexture, width: Int, height: Int) {
      val session = current?.takeIf { it.texture === texture } ?: return
      session.width = width
      session.height = height
      wake(session.owner)
    }

    fun wake(owner: LeoGLPicture) {
      val session = current?.takeIf { it.owner === owner } ?: return
      handler.removeCallbacks(tick)
      session.lastFrame = 0L
      if (owner.active) draw()
    }

    private fun draw() {
      val session = current ?: return
      if (!session.owner.active || session.width <= 0 || session.height <= 0) return
      try {
        session.draw()
        handler.postDelayed(tick, 33L)
      } catch (e: Exception) {
        fail(session, e)
      } catch (e: LinkageError) {
        fail(session, e) // missing/incompatible JNI library on this ABI
      }
    }

    private fun fail(session: Session, error: Throwable) {
      Log.w("DayformLeo", "Live2D rendering unavailable", error)
      session.owner.status(session.texture, false)
      stop()
    }

    private fun stop() {
      handler.removeCallbacks(tick)
      val session = current
      current = null
      if (session != null) {
        session.close()
        session.owner.status(session.texture, false)
      }
    }
  }

  private class Session(
    val owner: LeoGLPicture, val texture: SurfaceTexture, private val assets: AssetManager,
    var width: Int, var height: Int,
  ) {
    private var display: EGLDisplay = EGL.EGL_NO_DISPLAY
    private var context: EGLContext = EGL.EGL_NO_CONTEXT
    private var surface: EGLSurface = EGL.EGL_NO_SURFACE
    private var model: LeoModel? = null
    private var viewportWidth = 0
    private var viewportHeight = 0
    private var ready = false
    var lastFrame = 0L

    private fun open() {
      display = EGL.eglGetDisplay(EGL.EGL_DEFAULT_DISPLAY)
      check(display != EGL.EGL_NO_DISPLAY && EGL.eglInitialize(display, null, 0, null, 0))
      val configs = arrayOfNulls<EGLConfig>(1)
      val count = IntArray(1)
      check(EGL.eglChooseConfig(display, intArrayOf(
        EGL.EGL_SURFACE_TYPE, EGL.EGL_WINDOW_BIT,
        EGL.EGL_RENDERABLE_TYPE, EGL.EGL_OPENGL_ES2_BIT,
        EGL.EGL_RED_SIZE, 8, EGL.EGL_GREEN_SIZE, 8, EGL.EGL_BLUE_SIZE, 8, EGL.EGL_ALPHA_SIZE, 8,
        EGL.EGL_NONE,
      ), 0, configs, 0, 1, count, 0) && count[0] > 0)
      val config = checkNotNull(configs[0])
      context = EGL.eglCreateContext(display, config, EGL.EGL_NO_CONTEXT, intArrayOf(EGL.EGL_CONTEXT_CLIENT_VERSION, 2, EGL.EGL_NONE), 0)
      check(context != EGL.EGL_NO_CONTEXT)
      surface = EGL.eglCreateWindowSurface(display, config, texture, intArrayOf(EGL.EGL_NONE), 0)
      check(surface != EGL.EGL_NO_SURFACE && EGL.eglMakeCurrent(display, surface, surface, context))
      if (!CubismFramework.isStarted()) {
        check(CubismFramework.startUp(CubismFramework.Option().apply {
          loadFileFunction = com.live2d.sdk.cubism.framework.ICubismLoadFileFunction { path ->
            assets.open(path).use { it.readBytes() }
          }
        }))
      }
      if (!CubismFramework.isInitialized()) CubismFramework.initialize()
      val loaded = LeoModel(assets)
      model = loaded
      loaded.load(width, height)
    }

    fun draw() {
      if (model == null) open()
      val leo = checkNotNull(model)
      if (width != viewportWidth || height != viewportHeight) {
        viewportWidth = width
        viewportHeight = height
        GL.glViewport(0, 0, width, height)
        leo.resize(width, height)
      }
      val now = SystemClock.uptimeMillis()
      val delta = if (lastFrame == 0L) 0f else ((now - lastFrame) / 1000f).coerceAtMost(0.1f)
      lastFrame = now
      GL.glClearColor(0f, 0f, 0f, 0f)
      GL.glClear(GL.GL_COLOR_BUFFER_BIT)
      leo.render(delta, owner.motion, owner.blink, owner.mouth, owner.reduceMotion)
      check(EGL.eglSwapBuffers(display, surface))
      if (!ready) {
        ready = true
        owner.status(texture, true)
      }
    }

    fun close() {
      if (display == EGL.EGL_NO_DISPLAY) return
      // Never let a cleanup error prevent releasing EGL or falling back to frames.
      if (model != null) runCatching {
        try {
          model?.close()
        } finally {
          CubismOffscreenManagerAndroid.releaseInstance()
          CubismShaderAndroid.deleteInstance()
        }
      }.onFailure { Log.w("DayformLeo", "Live2D cleanup failed", it) }
      model = null
      EGL.eglMakeCurrent(display, EGL.EGL_NO_SURFACE, EGL.EGL_NO_SURFACE, EGL.EGL_NO_CONTEXT)
      if (surface != EGL.EGL_NO_SURFACE) EGL.eglDestroySurface(display, surface)
      if (context != EGL.EGL_NO_CONTEXT) EGL.eglDestroyContext(display, context)
      EGL.eglReleaseThread()
      // The default EGL display is shared with Android's UI renderer.
    }
  }
}
