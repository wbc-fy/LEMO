package com.lemo67.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.runtime.*
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

// 独立于实体藏品提交队列。保留块顺序、封面、心愿与藏品引用，不猜测跨站关联。
internal fun collectionDraft(account: String, key: String, data: JSONObject): ShelfDatabase.Change? {
    val blocks = data.optJSONArray("blocks") ?: return null
    if ((0 until blocks.length()).any { blocks.optJSONObject(it) == null }) return null
    return ShelfDatabase.Change().apply {
        owner = account
        kind = "draft"
        state = "collection"
        itemId = key
        version = nonce()
        payload = data.toString()
        saved = System.currentTimeMillis()
        title = "收藏集 · " + data.optString("title").ifBlank { "未命名" }
    }
}

@Composable
internal fun SetDraftEditor(model: ShelfModel, draft: ShelfDatabase.Change, back: () -> Unit) {
    val scope = rememberCoroutineScope()
    var payload by remember(draft.version) { mutableStateOf(draft.payload) }
    val data = JSONObject(payload)
    val blocks = data.getJSONArray("blocks")
    var saving by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    BackHandler { if (!saving) back() }
    Link("‹ 返回草稿", !saving, back)
    Label("编辑收藏集", 22, bold = true)
    Label("仅保存在此设备。保留原封面、藏品和心愿单，不自动上传。", 14, muted)
    LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Field("标题",data.optString("title"),"收藏集名称",30,!saving) {
                payload = data.put("title",it).toString()
            }
            Field("副标题",data.optString("subtitle"),"选填",50,!saving) {
                payload = data.put("subtitle",it).toString()
            }
        }
        items(blocks.length()) { i ->
            val block = blocks.getJSONObject(i)
            when (block.optString("kind")) {
                "title", "paragraph" -> Field(if (block.optString("kind") == "title") "章节" else "段落",
                    block.optString("text"),"输入文字",2000,!saving) {
                    block.put("text",it)
                    payload = data.toString()
                }
                "models" -> Label("藏品组 · " + (block.optJSONArray("modelIds")?.length() ?: 0) + " 件",14,muted)
                "wishlist" -> Label("心愿单 · " + (block.optJSONArray("wishes")?.length() ?: 0) + " 件",14,muted)
                "banner" -> Label("横幅 " + block.optJSONObject("cover")?.optString("emoji").orEmpty(),14,muted)
                else -> Label("分隔线",14,muted)
            }
        }
        item {
            if (message.isNotEmpty()) Label(message,14,muted)
            Primary("保存本机草稿", !saving) {
                val next = collectionDraft(draft.owner,draft.itemId,JSONObject(payload))
                if (next != null && model.account?.owner == draft.owner) {
                    saving = true
                    scope.launch {
                        val ok = withContext(Dispatchers.IO) {
                            runCatching { model.repo.dao.saveCollectionDraft(next,draft.version) }.getOrDefault(false)
                        }
                        saving = false
                        if (ok) back() else message = "保存失败，请返回并重新打开草稿。"
                    }
                }
            }
        }
    }
}
