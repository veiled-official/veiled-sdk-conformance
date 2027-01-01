import lol.veiled.kt.VeiledGatewayClient
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

fun gatewayContract() {
    val ready = CountDownLatch(1)
    val ack = CountDownLatch(1)
    val resumed = CountDownLatch(1)
    VeiledGatewayClient(System.getenv("BOT_TOKEN"), 1, System.getenv("GATEWAY_URL")).use { gateway ->
        gateway.onDispatch { event, _ ->
            when (event) {
                "READY" -> ready.countDown()
                "RESUMED" -> resumed.countDown()
            }
        }
        gateway.onHeartbeatAck { ack.countDown() }
        gateway.connect().get(10, TimeUnit.SECONDS)
        check(ready.await(10, TimeUnit.SECONDS)) { "Gateway READY timeout" }
        check(!gateway.sessionId.isNullOrBlank()) { "Missing session" }
        gateway.sendHeartbeat().get(10, TimeUnit.SECONDS)
        check(ack.await(10, TimeUnit.SECONDS)) { "Gateway heartbeat ACK timeout" }
        gateway.sendResume(gateway.sessionId!!, gateway.sequence).get(10, TimeUnit.SECONDS)
        check(resumed.await(10, TimeUnit.SECONDS)) { "Gateway RESUMED timeout" }
    }
}
