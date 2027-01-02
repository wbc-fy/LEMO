package com.lemo67.app

import android.content.Context
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlin.math.roundToInt
import kotlin.random.Random

/** 只读包内表情。按原版桌宠的闲置规则，每段闲置只尝试一次小睡。 */
internal fun petMood(taps: Int) = when (taps % 4) {
    1 -> R.drawable.wink
    2 -> R.drawable.happy
    3 -> R.drawable.shy
    else -> R.drawable.wow
}

@Composable
internal fun Xiaole(touched: Long) {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("xiaole", Context.MODE_PRIVATE) }
    var x by remember { mutableFloatStateOf(prefs.getFloat("x", 0.98f)) }
    var y by remember { mutableFloatStateOf(prefs.getFloat("y", 0.84f)) }
    var taps by rememberSaveable { mutableIntStateOf(0) }
    var dragging by remember { mutableStateOf(false) }
    var mood by remember { mutableIntStateOf(R.drawable.greet) }
    LaunchedEffect(taps) {
        mood = if (taps == 0) R.drawable.greet else petMood(taps)
        delay(1600)
        mood = R.drawable.idle
    }
    LaunchedEffect(touched, taps) {
        if (mood == R.drawable.sleep) mood = R.drawable.idle
        delay(300_000)
        if (!dragging && mood == R.drawable.idle && Random.nextFloat() < .2f) {
            mood = R.drawable.sleep
            delay(20_000)
            mood = R.drawable.idle
        }
    }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val size = 68.dp
        val pixels = with(LocalDensity.current) { size.roundToPx() }
        val width = (constraints.maxWidth - pixels).coerceAtLeast(1)
        val height = (constraints.maxHeight - pixels).coerceAtLeast(1)
        Box(Modifier.offset { IntOffset((x * width).roundToInt(), (y * height).roundToInt()) }
            .pointerInput(width, height) {
                detectDragGestures(
                    onDragStart = { dragging = true },
                    onDragCancel = { dragging = false },
                    onDragEnd = {
                        dragging = false
                        prefs.edit().putFloat("x", x).putFloat("y", y).apply()
                    }
                ) { change, distance ->
                    change.consume()
                    x = (x + distance.x / width).coerceIn(0f, 1f)
                    y = (y + distance.y / height).coerceIn(0f, 1f)
                }
            }) {
            Action(Modifier.size(size), click = { taps++ }) {
                Image(painterResource(if (dragging) R.drawable.wow else mood),
                    "小乐桌宠，点按换表情，拖动换位置", Modifier.fillMaxSize())
            }
        }
    }
}
