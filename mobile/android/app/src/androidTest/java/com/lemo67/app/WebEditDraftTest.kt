package com.lemo67.app

import android.annotation.SuppressLint
import android.os.Build
import android.util.Base64
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.*
import org.junit.Assert.*
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** #372 f3bcfda5 的合成样本，只运行于断网的一次性模拟器。测试专用来源与应用网页完全隔离。 */
class WebEditDraftTest {
    private val runner get() = InstrumentationRegistry.getInstrumentation()
    private val args get() = InstrumentationRegistry.getArguments()

    @SuppressLint("SetJavaScriptEnabled")
    private fun runPage(step: String, block: (WebView) -> Unit) {
        Assume.assumeTrue(args.getString("phase2") == step)
        val context = runner.targetContext
        check(Build.PRODUCT.startsWith("sdk_") && context.packageName == "com.lemo67.app.debug" && !context.online())
        val sample = requireNotNull(args.getString("sample")).also { check(it.matches(Regex("[a-f0-9]{20}"))) }
        val origin = "https://$sample.invalid/"
        val ready = CountDownLatch(1)
        lateinit var view: WebView
        runner.runOnMainSync {
            view = WebView(context)
            view.settings.blockNetworkLoads = true
            view.settings.domStorageEnabled = true
            view.settings.javaScriptEnabled = true
            view.webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView, url: String) { ready.countDown() }
            }
            view.loadDataWithBaseURL(origin, "<!doctype html>", "text/html", "UTF-8", origin)
        }
        try {
            check(ready.await(20, TimeUnit.SECONDS))
            eval(view, """
                window.key = 'lemo.cabinet.addItemDraft:edit:owner0000000001:om_test';
                window.dbName = 'lemo.cabinet.offline';
                window.request = r => new Promise((ok,no) => {
                  r.onsuccess=()=>ok(r.result); r.onerror=()=>no(r.error)
                });
                window.order = Array.from({length:9},(_,i)=> 'cloud'+i+'.jpg');
            """)
            block(view)
        } finally { runner.runOnMainSync { view.destroy() } }
    }

    private fun eval(view: WebView, script: String): String {
        val answer = AtomicReference<String>()
        val latch = CountDownLatch(1)
        runner.runOnMainSync { view.evaluateJavascript(script) { answer.set(it); latch.countDown() } }
        check(latch.await(15, TimeUnit.SECONDS))
        return answer.get()
    }

    private fun result(view: WebView, script: String): JSONObject {
        eval(view, "(async()=>{ $script })().then(v=>window.out=v).catch(e=>window.out={error:e.message,stack:e.stack});void 0")
        repeat(250) {
            val answer = eval(view, "window.out || null")
            if (answer != "null") return JSONObject(answer).also { assertFalse(answer, it.has("error")) }
            Thread.sleep(40)
        }
        error("WebView 超时")
    }

    @Test fun seedSynthetic() = runPage("webseed") { view ->
        eval(view, "window.files=[]")
        repeat(9) { i ->
            val data = Base64.encodeToString(LegacySeedTest.sample(i), Base64.NO_WRAP)
            eval(view, "files.push(new File([Uint8Array.from(atob('$data'),c=>c.charCodeAt(0))],'$i.png',{type:'image/png'}))")
        }
        val answer = result(view, """
            if ((await indexedDB.databases()).length || localStorage.length) throw Error();
            const open=indexedDB.open(dbName,1);
            open.onupgradeneeded=()=>open.result.createObjectStore('records');
            const db=await request(open), original=['a.png','b.png'];
            const draft={id:'draft_test',base:'2026-01-01 00:00:00.000Z',
              values:{name:'编辑稿',note:'仅本机',isPublic:false},changed:['name','note'],tagsLoaded:false,labels:'模型'};
            const tx=db.transaction('records','readwrite'), store=tx.objectStore('records');
            store.add({...draft,album:{original:[],keep:[],files,coverIndex:6}},'edit:auto:'+key);
            store.add({...draft,album:{original,keep:original,files:files.slice(2),coverIndex:6,confirmed:order}},
              'edit:pocketbase:'+key);
            await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=no});
            db.close();
            localStorage.setItem(key+'old',JSON.stringify({values:{name:'旧文字稿'},changed:['name'],tagsLoaded:false}));
            return {done:true};
        """)
        assertTrue(answer.getBoolean("done"))
        // WebView 的 localStorage 在调用返回后才异步刷盘，测试驱动随后会终止整个进程。
        Thread.sleep(6000)
    }

    @Test fun readOnlyAfterRestart() = runPage("webread") { view ->
        val answer = result(view, """
            if (!(await indexedDB.databases()).some(d=>d.name===dbName && d.version===1)) throw Error();
            const open=indexedDB.open(dbName,1);
            open.onupgradeneeded=()=>open.transaction.abort();
            const db=await request(open);
            const get=k=>request(db.transaction('records','readonly').objectStore('records').get(k));
            const read=async (backend,k)=>await get('edit:'+backend+':'+k) || JSON.parse(localStorage.getItem(k));
            window.fileBytes=[];
            const readBytes=async file=>{
              const bytes=new Uint8Array(await file.arrayBuffer());
              let raw='';
              for(let i=0;i<bytes.length;i+=8192) raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
              return btoa(raw);
            };
            const inspect=async d=>{
              const a=d.album;
              if(!a.keep.every(n=>a.original.includes(n)) || !a.files.every(f=>f instanceof File && f.type==='image/png' && f.size))
                throw Error();
              const bytes=await Promise.all(a.files.map(readBytes));
              if(!fileBytes[a.keep.length]) fileBytes[a.keep.length]=bytes;
              else if(bytes.some((b,i)=>b!==fileBytes[a.keep.length][i])) throw Error('bytes changed');
              return {id:d.id,note:d.values.note,cover:a.coverIndex,changed:d.changed,
                names:[...a.keep,...a.files.map(f=>f.name)]};
            };
            const auto=await read('auto',key), pb=await read('pocketbase',key), old=await read('auto',key+'old');
            if(!auto || !pb || !old) throw Error('missing sample '+[!!auto,!!pb,!!old].join('/'));
            const same=names=>JSON.stringify(names)===JSON.stringify(pb.album.confirmed);
            const result={auto:await inspect(auto),pb:await inspect(pb),legacy:old.values.name,
              usable:same(order),reordered:same([...order].reverse()),short:same(order.slice(1)),
              isolated:!(await read('auto',key.replace('0001','0002'))) && !(await read('auto',key+'other')),
              queued:!!(await get('queue:user:owner0000000001'))};
            result.unchanged=JSON.stringify(result.auto)===JSON.stringify(await inspect(await read('auto',key))) &&
              JSON.stringify(result.pb)===JSON.stringify(await inspect(await read('pocketbase',key))) &&
              JSON.stringify((await read('pocketbase',key)).album.confirmed)===JSON.stringify(order) &&
              localStorage.getItem(key+'old')===JSON.stringify(old);
            db.close();
            return result;
        """)
        for (backend in listOf("auto", "pb")) {
            val data = answer.getJSONObject(backend)
            val first = if (backend == "pb") 2 else 0
            assertEquals("draft_test", data.getString("id"))
            assertEquals("仅本机", data.getString("note"))
            assertEquals(listOf("name", "note"), data.getJSONArray("changed").strings())
            assertEquals(6, data.getInt("cover"))
            val names = listOf("a.png", "b.png").take(first) + (first..8).map { "$it.png" }
            assertEquals(names, data.getJSONArray("names").strings())
            for (i in first..8) {
                val raw = eval(view, "fileBytes[$first][${i - first}]").removeSurrounding("\"")
                val bytes = Base64.decode(raw, Base64.DEFAULT)
                val digest = java.security.MessageDigest.getInstance("SHA-256")
                assertArrayEquals(digest.digest(LegacySeedTest.sample(i)), digest.digest(bytes))
            }
        }
        assertEquals("旧文字稿", answer.getString("legacy"))
        for (name in listOf("isolated", "unchanged", "usable")) assertTrue(name, answer.getBoolean(name))
        for (name in listOf("reordered", "short", "queued")) assertFalse(name, answer.getBoolean(name))
    }
}
