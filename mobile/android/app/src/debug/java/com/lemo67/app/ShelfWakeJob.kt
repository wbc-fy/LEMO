package com.lemo67.app

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.UserManager
import kotlinx.coroutines.*

/** 在待办写入时登记。即使开机广播没有送达，系统仍可在解锁联网后恢复调度。 */
class ShelfWakeJob : JobService() {
    private var running: Job? = null

    override fun onStartJob(params: JobParameters): Boolean {
        running = CoroutineScope(Dispatchers.Main).launch {
            val retry = try {
                withContext(Dispatchers.IO) {
                    if (Build.VERSION.SDK_INT >= 24 &&
                        getSystemService(UserManager::class.java)?.isUserUnlocked != true) return@withContext true
                    ShelfRecovery.trace(applicationContext, "persisted")
                    ShelfRecovery.reconcile(applicationContext, fromWakeJob = true)
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) { true }
            ensureActive()
            running = null
            jobFinished(params, retry)
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        running?.cancel()
        running = null
        return true
    }

    companion object {
        // 旧网站队列使用 67509，WorkManager 使用 100000..199999。
        internal const val ID = 67510

        internal fun registered(context: Context): Boolean =
            context.getSystemService(JobScheduler::class.java)?.allPendingJobs?.any {
                it.id == ID && it.isPersisted && it.service == ComponentName(context, ShelfWakeJob::class.java)
            } == true

        internal fun schedule(context: Context) {
            if (registered(context)) return
            val job = JobInfo.Builder(ID, ComponentName(context, ShelfWakeJob::class.java))
                .setPersisted(true)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setMinimumLatency(15_000)
                .setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                .build()
            check(context.getSystemService(JobScheduler::class.java)?.schedule(job) == JobScheduler.RESULT_SUCCESS)
        }
    }
}
