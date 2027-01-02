package com.lemo67.app

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.core.content.FileProvider
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID

@Composable
internal fun Panel(title: String, close: () -> Unit, children: @Composable ColumnScope.() -> Unit) {
    Dialog(onDismissRequest = close) {
        Column(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(18.dp))
            .verticalScroll(rememberScrollState()).padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Label(title, 18, bold = true)
            children()
        }
    }
}

@Composable
internal fun Photo(key: String, modifier: Modifier, size: Int, fallback: String = "") {
    val context = LocalContext.current
    key(key, size) {
        val image by produceState<ImageBitmap?>(null) {
            value = withContext(Dispatchers.IO) { context.bitmap(key, size)?.asImageBitmap() }
        }
        val current = image
        if (current == null) {
            Box(modifier.background(Brush.linearGradient(listOf(Color(0xff373946), Color(0xff181922)))),
                contentAlignment = Alignment.Center) {
                if (fallback.isNotBlank()) Label(fallback.take(18), 15, Color.White, true)
            }
        } else Image(current, null, modifier, contentScale = if (fallback == "立绘") ContentScale.Fit else ContentScale.Crop,
            alignment = if (key == "comet") Alignment.CenterEnd else Alignment.Center)
    }
}

// 手势期间只改变临时变换，松手才保存一次，位置按组件宽高归一化。
@Composable
internal fun Modifier.pose(piece: Entry, enabled: Boolean, column: Int = -1, commit: (Entry) -> Unit): Modifier {
    var position by remember(piece, enabled) { mutableStateOf(piece) }
    val finish by rememberUpdatedState(commit)
    val layer = graphicsLayer {
        val x = when (column) {
            0 -> position.x.coerceAtLeast(-.06f)
            1 -> position.x.coerceAtMost(.06f)
            else -> position.x
        }
        translationX = x * size.width
        translationY = position.y * size.height
        rotationZ = position.angle + when (column) { 0 -> -4f; 1 -> 4f; else -> 0f }
        scaleX = position.scale
        scaleY = position.scale
    }
    if (!enabled) return layer
    return layer.pointerInput(piece) {
        val detector = this
        kotlinx.coroutines.coroutineScope {
            launch {
                detector.detectTransformGestures { _, pan, zoom, rotation ->
                    position = position.copy(
                        x = (position.x + pan.x / size.width).coerceIn(-.85f, .85f),
                        y = (position.y + pan.y / size.height).coerceIn(-.85f, .85f),
                        scale = (position.scale * zoom).coerceIn(.5f, 1.7f),
                        angle = (position.angle + rotation) % 360f
                    )
                }
            }
            detector.awaitPointerEventScope {
                while (true) {
                    val event = awaitPointerEvent(androidx.compose.ui.input.pointer.PointerEventPass.Final)
                    if (event.changes.none { it.pressed } && position != piece) finish(position)
                }
            }
        }
    }
}

@Composable
internal fun Hero(cabinet: CollectionState, rows: List<Entry>, demo: Boolean, edit: Boolean,
                  update: (Entry) -> Unit, open: (Entry) -> Unit) {
    var page by remember(rows.map { it.id }) { mutableIntStateOf(0) }
    val item = rows[page]
    Box(Modifier.fillMaxWidth().aspectRatio(1.17f)) {
        Action(Modifier.fillMaxSize(), { open(item) }) {
            Photo(item.image, Modifier.fillMaxSize(), 1024, item.title)
        }
        Box(Modifier.matchParentSize().background(Brush.verticalGradient(listOf(
            Color(0xc2050408), Color.Transparent, Color.Transparent, Color(0xea050408)))))
        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Photo("wink", Modifier.size(42.dp).background(soft, RoundedCornerShape(24.dp)), 128)
            Spacer(Modifier.width(10.dp))
            Column {
                Label(cabinet.name, 15, Color.White, true)
                Label(if (demo) "示例展柜" else "${rows.size} 件藏品", 12, Color.White)
            }
        }
        Row(Modifier.align(Alignment.BottomStart).padding(14.dp), verticalAlignment = Alignment.Bottom) {
            Column(Modifier.weight(1f)) {
                Label(if (demo) "展柜示例" else "镇柜之作", 13, Color.White)
                Label(item.title.take(25), 20, Color.White, true)
            }
            if (rows.size > 1) Row(verticalAlignment = Alignment.CenterVertically) {
                for (delta in listOf(-1, 1)) {
                    if (delta == 1) Label("${page + 1} / ${rows.size}", 13, Color.White)
                    Action(Modifier.size(44.dp), { page = (page + delta + rows.size) % rows.size }, Color.White) {
                        Label(if (delta == -1) "‹" else "›", 26, it)
                    }
                }
            }
        }
        cabinet.sticker?.let {
            Photo(it.image, Modifier.align(Alignment.Center).size(132.dp).pose(it, edit, commit = update), 420, "立绘")
        }
    }
}

/** 只导出用户确认的封面和名称，不读取价格、账号、原始照片元数据。 */
internal fun Context.poster(cabinet: CollectionState, items: List<Entry>): Intent {
    val photo = Bitmap.createBitmap(1080, 264 + (items.size + 2) / 3 * 410, Bitmap.Config.ARGB_8888)
    val file = File(cacheDir, "posters/${UUID.randomUUID()}.jpg")
    try {
        val canvas = Canvas(photo)
        canvas.drawColor(0xff16171d.toInt())
        val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
        fun text(value: String, x: Int, y: Int, size: Float, max: Int) {
            paint.textSize = size
            paint.color = android.graphics.Color.WHITE
            canvas.drawText(value.take(paint.breakText(value, true, max.toFloat(), null)), x.toFloat(), y.toFloat(), paint)
        }
        bitmap(cabinet.background, 1080)?.let {
            canvas.drawBitmap(it, null, Rect(0, 0, 1080, photo.height), paint)
            canvas.drawColor(0x99000000.toInt())
            it.recycle()
        }
        text(cabinet.name, 45, 100, 54f, 840)
        cabinet.sticker?.let { sticker ->
            bitmap(sticker.image, 192)?.let {
                canvas.drawBitmap(it, null, Rect(897, 8, 1037, 148), paint)
                it.recycle()
            }
        }
        items.forEachIndexed { i, piece ->
            val x = 45 + i % 3 * 336
            val y = 155 + i / 3 * 410
            val dest = Rect(x, y, x + 318, y + 318)
            paint.color = 0xff34353e.toInt()
            canvas.drawRect(dest, paint)
            val cover = bitmap(piece.image, 480)
            if (cover != null) {
                val d = minOf(cover.width, cover.height)
                val left = if (piece.image == "comet") cover.width - d else (cover.width - d) / 2
                val top = (cover.height - d) / 2
                canvas.drawBitmap(cover, Rect(left, top, left + d, top + d), dest, paint)
                cover.recycle()
            } else text(piece.brand.ifEmpty { "LEMO" }, x + 22, y + 169, 39f, 280)
            text(piece.title, x, y + 365, 31f, 318)
        }
        text("乐模随身   /   LEMO", 45, photo.height - 52, 34f, 990)
        file.parentFile?.mkdirs()
        file.outputStream().use { check(photo.compress(Bitmap.CompressFormat.JPEG, 94, it)) }
    } finally { photo.recycle() }
    val uri = FileProvider.getUriForFile(this, "$packageName.posters", file)
    return Intent(Intent.ACTION_SEND).setType("image/jpeg").putExtra(Intent.EXTRA_STREAM, uri)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
}
