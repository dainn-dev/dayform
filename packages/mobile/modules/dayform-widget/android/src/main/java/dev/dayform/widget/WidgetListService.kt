package dev.dayform.widget

import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import android.widget.RemoteViewsService

/** Feeds the widget's scrolling task list from the stored snapshot. */
class WidgetListService : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsFactory =
    Factory(applicationContext, intent.getBooleanExtra(EXTRA_TINTS, true))

  private class Factory(private val context: Context, private val tints: Boolean) : RemoteViewsFactory {
    @Volatile private var rows: List<RemoteViews> = emptyList()

    override fun onCreate() = Unit

    override fun onDataSetChanged() {
      rows = WidgetRenderer.renderItems(context, tints)
    }

    override fun onDestroy() {
      rows = emptyList()
    }

    override fun getCount(): Int = rows.size

    override fun getViewAt(position: Int): RemoteViews? = rows.getOrNull(position)

    override fun getLoadingView(): RemoteViews? = null

    override fun getViewTypeCount(): Int = 1

    override fun getItemId(position: Int): Long = position.toLong()

    override fun hasStableIds(): Boolean = true
  }

  companion object {
    const val EXTRA_TINTS = "tints"
  }
}
