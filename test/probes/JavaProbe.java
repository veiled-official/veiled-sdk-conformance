import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import lol.veiled.sdk.VeiledGatewayClient;
import lol.veiled.sdk.VeiledApiException;
import lol.veiled.sdk.VeiledRestClient;

class JavaProbe {
    public static void main(String[] args) throws Exception {
        String base = System.getenv("SERVER_URL") + "/api/v10";
        try (var api = new VeiledRestClient(System.getenv("BOT_TOKEN"), base)) {
            if (!"100001".equals(api.getCurrentUser().get("id"))) throw new AssertionError("get me");
            if (!"200001".equals(api.getGuild("200001").get("id")) ||
                !"400001".equals(api.getChannel("400001").get("id"))) throw new AssertionError("guild or channel");
            var message = api.createMessage("400001", "contract");
            String id = (String) message.get("id");
            if (!"edited".equals(api.editMessage("400001", id, Map.of("content", "edited")).get("content")))
                throw new AssertionError("edit message");
            api.deleteMessage("400001", id);
            if (!Boolean.TRUE.equals(api.requestObject("GET", "/test/ratelimit", null, null).get("ok")))
                throw new AssertionError("rate limit retry");
        }
        try (var bad = new VeiledRestClient("bad-token", base)) {
            bad.getCurrentUser();
            throw new AssertionError("unauthorized request succeeded");
        } catch (VeiledApiException error) {
            if (error.getStatusCode() != 401) throw error;
        }
        var ready = new CompletableFuture<Void>();
        var ack = new CompletableFuture<Void>();
        var resumed = new CompletableFuture<Void>();
        String session;
        long sequence;
        try (var gateway = new VeiledGatewayClient(System.getenv("BOT_TOKEN"), System.getenv("GATEWAY_URL"), 1)) {
            gateway.onDispatch((name, data) -> {
                if ("READY".equals(name)) ready.complete(null);
            });
            gateway.onHeartbeatAck(() -> ack.complete(null));
            gateway.connect().get(10, TimeUnit.SECONDS);
            ready.get(10, TimeUnit.SECONDS);
            gateway.sendHeartbeat().get(10, TimeUnit.SECONDS);
            ack.get(10, TimeUnit.SECONDS);
            if (gateway.getSessionId() == null || gateway.getSequence() < 0)
                throw new AssertionError("missing gateway session");
            session = gateway.getSessionId();
            sequence = gateway.getSequence();
        }
        try (var gateway = new VeiledGatewayClient(System.getenv("BOT_TOKEN"), System.getenv("GATEWAY_URL"), 1)) {
            gateway.onDispatch((name, data) -> {
                if ("RESUMED".equals(name)) resumed.complete(null);
            });
            gateway.connectResuming(session, sequence).get(10, TimeUnit.SECONDS);
            resumed.get(10, TimeUnit.SECONDS);
        }
    }
}
