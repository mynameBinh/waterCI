package expo.modules.callforegroundservice

import android.content.Intent
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CallForegroundServiceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CallForegroundService")

    AsyncFunction("start") {
      val context = requireNotNull(appContext.reactContext)
      val intent = Intent(context, CallForegroundService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
    }

    Function("stop") {
      val context = requireNotNull(appContext.reactContext)
      context.stopService(Intent(context, CallForegroundService::class.java))
    }
  }
}
