package com.between.reader

import android.content.Context
import android.net.Uri
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/** A bounded, sequential staging file for user-initiated document export. */
class BackupBridge(context: Context, private val choose: (String) -> Unit, private val reply: (String, Boolean, String) -> Unit) {
    private val dir = File(context.cacheDir,"between-export").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
    private val resolver = context.contentResolver
    private data class Staged(val token:String,val file:File,val name:String,val size:Long,var written:Long=0,var finishId:String?=null)
    private var staged:Staged?=null
    private val limit=96L*1024*1024
    @Synchronized fun handle(type:String,p:JSONObject) {
        val id=p.optString("id"); val token=p.optString("token")
        if(!NativePolicy.validToken(token)) { reply(id,false,"无效导出标识");return }
        if(type=="backup.abort") { if(staged?.token==token)clear();return }
        if(!NativePolicy.validToken(id))return
        try {
            when(type) {
                "backup.begin" -> {
                    check(staged==null){"另一项导出正在进行"};val size=p.optLong("size");val name=p.optString("name")
                    require(NativePolicy.validExportParams(size, name)){"导出文件参数无效"}
                    val file=File(dir,token);check(file.createNewFile());staged=Staged(token,file,name,size);reply(id,true,"")
                }
                "backup.chunk" -> {
                    val s=staged ?: error("导出未启动");require(s.token==token&&s.finishId==null&&p.optLong("offset")==s.written)
                    val data=Base64.decode(p.optString("base64"),Base64.NO_WRAP);require(data.size in 1..32768&&s.written+data.size<=s.size)
                    FileOutputStream(s.file,true).use { it.write(data) };s.written+=data.size;reply(id,true,"")
                }
                "backup.finish" -> {
                    val s=staged ?: error("导出未启动");require(s.token==token&&s.finishId==null&&s.written==s.size)
                    s.finishId=id;choose(s.name)
                }
            }
        } catch (_:Exception) { if(staged?.token==token)clear();reply(id,false,"导出失败或文件不完整") }
    }
    // Call on IO dispatcher. Success only after the provider stream closes.
    @Synchronized fun complete(uri:Uri?) {
        val s=staged ?: return;val id=s.finishId ?: return
        try {
            if(uri==null){reply(id,false,"已取消保存");return}
            resolver.openOutputStream(uri,"wt")?.use { out -> s.file.inputStream().use { input -> input.copyTo(out) } } ?: error("provider unavailable")
            reply(id,true,"")
        } catch (_:Exception) { reply(id,false,"保存失败，请检查目标存储空间") }
        finally { clear() }
    }
    @Synchronized fun clear(){staged?.file?.delete();staged=null}
}
