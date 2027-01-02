package com.lemo67.app

import android.os.Build
import android.util.Base64
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import kotlin.coroutines.resume

/** 只允许一次性模拟器与双库夹具。使用真实旧站 origin，但 WebView 始终禁止联网。 */
class ShelfHandoffTest {
    private val context get() = InstrumentationRegistry.getInstrumentation().targetContext

    @Test fun pairedUpgrade() = runBlocking {
        val args = InstrumentationRegistry.getArguments()
        assumeTrue(args.getString("handoff") == "fixture")
        check(canMigrate && Build.PRODUCT.startsWith("sdk_"))
        val api = object : NativeApi() { override val base = "http://127.0.0.1:13768" }
        val account = api.password("handoff_fixture", requireNotNull(args.getString("fixturePassword")))
        val site = requireNotNull(args.getString("fixtureSite"))
        val owner = account.owner
        check(site.matches(Regex("[a-z0-9]{15}")) && site != owner && owner == args.getString("fixtureOwner"))
        val db = Room.inMemoryDatabaseBuilder(context, ShelfDatabase::class.java).build()
        val repo = ShelfRepository(context, api, db)
        val dao = repo.dao
        val dir = File(context.noBackupFilesDir, "fixture-$owner")
        try {
            repo.pull(account)
            val web = requireNotNull(dao.remote(owner,"om_legacy01"))
            val base = JSONObject(web.detail).getString("updated")
            val replacement = requireNotNull(args.getString("fixtureKit"))
            check(replacement.matches(Regex("[a-z0-9]{15}")))
            seed(site, base, replacement)
            val manifest = LegacyProbe.archive(context, site, owner, dir)
            assertEquals(1,manifest.getJSONArray("tasks").length())
            assertEquals(1,manifest.getJSONArray("edits").length())
            try {
                repo.acceptLegacy(owner, site, manifest, dir) { error("切号") }
                fail("切号必须终止")
            } catch (e: IllegalStateException) { assertEquals("切号",e.message) }
            assertTrue(dao.changes(owner,"draft").isEmpty())
            assertTrue(dao.changes(owner,"legacy").isEmpty())
            assertEquals(HandoffResult(4,0,0),repo.acceptLegacy(owner,site,manifest,dir){})
            assertEquals(HandoffResult(0,4,0),repo.acceptLegacy(owner,site,LegacyProbe.archive(context,site,owner,dir),dir){})
            assertTrue(dao.changes(site,"draft").isEmpty())
            assertTrue(dao.changes(owner,"job").isEmpty())
            val drafts = dao.changes(owner,"draft")
            val set = drafts.single { it.state == "collection" }
            val data = JSONObject(set.payload)
            assertEquals("草稿正文",data.getJSONArray("blocks").getJSONObject(0).getString("text"))
            val revised = requireNotNull(collectionDraft(owner,set.itemId,data.put("title","修改标题")))
            assertTrue(dao.saveCollectionDraft(revised,set.version))
            assertFalse(dao.saveCollectionDraft(set,set.version))
            val saved = JSONObject(dao.change(owner,set.itemId,"draft").payload)
            assertEquals("修改标题",saved.getString("title"))
            assertEquals("om_legacy01",saved.getJSONArray("blocks").getJSONObject(1).getJSONArray("modelIds").getString(0))
            val preset = ShelfForm.resume(drafts.single { it.title.contains("封面草稿") })
            assertTrue(preset.original.needsLinkReview())
            assertNotNull(preset.validate())
            assertEquals("🌿",preset.fields().getJSONObject("cover").getString("emoji"))
            val edit = ShelfForm.resume(dao.change(owner,"om_legacy01","draft"))
            assertEquals(9,edit.frames.size)
            assertEquals(7,edit.cover)
            assertEquals("网页起稿",edit.note)
            assertEquals("甲 / 乙", edit.mod)
            val queued = ShelfForm.resume(dao.change(owner,"om_legacy02","draft"))
            assertEquals("旧版待办",queued.name)
            val writer = ShelfSync(context,repo,api,account) { true }
            for (form in listOf(edit,queued)) {
                val draft = dao.change(owner,form.id,"draft")
                assertTrue(dao.submit(form.change(false),draft.version,""))
                assertFalse(writer.drain())
                assertTrue(dao.changes(owner,"job").isEmpty())
            }
            val switched = ShelfForm.edit(dao.remote(owner,edit.id))
            val received = api.json("/api/collections/owned_models/records/" + switched.recordId, account.token)
            assertEquals(replacement,received.getString("kitId"))
            assertEquals("寿屋 · 女神装置",received.getString("productLine"))
            assertEquals("网页新增",received.getString("modelName"))
            val detached = switched.copy(detachKit = true)
            val draft = detached.change(true)
            dao.write(draft)
            assertTrue(dao.submit(detached.change(false),draft.version,""))
            assertFalse(writer.drain())
            assertTrue(dao.changes(owner,"job").isEmpty())
            val remote = JSONObject(dao.remote(owner,edit.id).detail)
            assertEquals(photoNames(remote)[7],remote.getJSONObject("cover").getString("photo"))
            assertEquals("",remote.getString("kitId"))
            assertEquals("",remote.getString("productLine"))
            assertEquals(2,remote.noteRows().size)
            assertEquals(HandoffResult(0,4,0),repo.acceptLegacy(owner,site,manifest,dir){})
            assertEquals(2,dao.changes(owner,"draft").size)

            // 旧队列只剩 SQLite 记录。缺件不得写入消费标记，补回后可重新核对。
            val blob = manifest.getJSONArray("edits").getJSONObject(0).getJSONArray("images").getJSONObject(0)
            val task = JSONObject().put("done",0).put("coverIndex",0)
                .put("types",org.json.JSONArray().put("image/png"))
                .put("blobs",org.json.JSONArray().put(JSONObject.NULL))
                .put("row",JSONObject().put("ownerId",owner).put("legacyId","om_legacy03")
                    .put("modelName","旧照片").put("isPublic",true))
            manifest.getJSONObject("native").put("om_legacy03",task)
            assertEquals(HandoffResult(0,4,1),repo.acceptLegacy(owner,site,manifest,dir){})
            task.getJSONArray("blobs").put(0,blob.getString("blob"))
            assertEquals(HandoffResult(1,4,0),repo.acceptLegacy(owner,site,manifest,dir){})
            val recovered = ShelfForm.resume(dao.change(owner,"om_legacy03","draft"))
            assertFalse(recovered.fields().getBoolean("isPublic"))
            assertEquals(1,recovered.frames.size)
            assertTrue(dao.changes(owner,"job").isEmpty())
        } finally { db.close() }
    }

    private suspend fun seed(site: String, base: String, replacement: String) = withContext(Dispatchers.Main) {
        val ready = CompletableDeferred<Unit>()
        val view = WebView(context)
        suspend fun js(code: String) = suspendCancellableCoroutine<String> { c ->
            view.evaluateJavascript(code) { c.resume(it) }
        }
        try {
            view.settings.blockNetworkLoads = true
            view.settings.domStorageEnabled = true
            view.settings.javaScriptEnabled = true
            view.webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView, url: String) { ready.complete(Unit) }
            }
            view.loadDataWithBaseURL("https://lemo67.net/","<!doctype html>","text/html","UTF-8",null)
            withTimeout(20000) { ready.await() }
            js("""(()=>{
                localStorage.setItem("lemo.cabinet.setEditorDraft:user:$site",JSON.stringify({
                  title:"待整理",subtitle:"旧收藏集",coverIndex:3,
                  blocks:[{id:"a",kind:"paragraph",text:"草稿正文"},{id:"b",kind:"models",modelIds:["om_legacy01"]}]}));
                localStorage.setItem("lemo.cabinet.addItemDraft:user:$site",JSON.stringify({
                  name:"封面草稿",coverIndex:3,modPartIds:["partfixture0001"]}));
                window.samples=[];
            })()""")
            for (i in 0..8) {
                val photo = Base64.encodeToString(LegacySeedTest.sample(i),Base64.NO_WRAP)
                js("samples.push(new Blob([Uint8Array.from(atob('$photo'), c=>c.charCodeAt(0))],{type:'image/png'}))")
            }
            js("""(()=>{
                const req=indexedDB.open('lemo.cabinet.offline',1);
                req.onupgradeneeded=()=>req.result.createObjectStore('records');
                req.onsuccess=()=>{
                  const tx=req.result.transaction('records','readwrite'), t=tx.objectStore('records');
                  t.add({values:{note:'网页起稿',brand:'寿屋',kitId:'$replacement',productLine:'寿屋 · 女神装置'},
                    tagsLoaded:true,changed:['note','brand','kitId','productLine'],base:${JSONObject.quote(base)},
                    album:{original:[],keep:[],files:samples,coverIndex:7}},
                    'edit:pocketbase:lemo.cabinet.addItemDraft:edit:$site:om_legacy01');
                  t.add({item:{ownerId:'$site',id:'om_legacy02',modelName:'旧版待办',status:'done',boxes:1,cover:{gradient:['#14532d','#4ade80'],emoji:'🌿'}},
                    files:[],parts:[],coverIndex:0},'queue:user:$site:om_legacy02');
                  tx.oncomplete=()=>{req.result.close();window.seeded=true};
                };
            })()""")
            withTimeout(15000) { while (js("window.seeded===true") != "true") delay(50) }
        } finally { view.destroy() }
    }
}
