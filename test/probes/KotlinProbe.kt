import lol.veiled.kt.VeiledRestClient
import lol.veiled.kt.VeiledApiException

fun main() {
    gatewayContract()
    val base = System.getenv("SERVER_URL") + "/api/v10"
    VeiledRestClient(System.getenv("BOT_TOKEN"), base).use { api ->
        check(api.getCurrentUser()["id"] == "100001")
        check(api.getGuild("200001")["id"] == "200001")
        check(api.getChannel("400001")["id"] == "400001")
        val message = api.createMessage("400001", "contract")
        val id = message["id"] as String
        check(api.editMessage("400001", id, mapOf("content" to "edited"))["content"] == "edited")
        api.deleteMessage("400001", id)
        check((api.request("GET", "/test/ratelimit") as Map<*, *>)["ok"] == true)
    }
    try {
        VeiledRestClient("bad-token", base).use { it.getCurrentUser() }
        error("unauthorized request succeeded")
    } catch (error: VeiledApiException) {
        check(error.statusCode == 401)
    }
}
