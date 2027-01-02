package com.lemo67.app

import androidx.compose.foundation.*
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.colorResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

// 与站点 tokens.css 对齐，系统减少动态效果时仅改变前景。
internal val muted = Color(0xff666666)
internal val ink = Color(0xff333333)
internal val soft = Color(0xfffff0f2)
internal val divider = Color(0xffeeeeee)

@Composable
internal fun Label(value: String, size: Int, color: Color = ink, bold: Boolean = false) =
    BasicText(value, style = TextStyle(color = color, fontSize = size.sp, lineHeight = (size + 8).sp,
        fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal))

@Composable
internal fun Action(modifier: Modifier, click: () -> Unit, normal: Color = ink, solid: Boolean = false,
                   enabled: Boolean = true, content: @Composable (Color) -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val context = LocalContext.current
    val shrink = pressed && android.provider.Settings.Global.getFloat(
        context.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f
    Box(Modifier.scale(if (shrink) .98f else 1f).then(modifier)
        .clickable(interactionSource = interaction, indication = null, role = Role.Button,
            enabled = enabled, onClick = click), contentAlignment = Alignment.Center) {
        content(when {
            pressed -> if (solid) soft else colorResource(R.color.lemo_primary)
            solid -> Color.White
            else -> normal
        })
    }
}
